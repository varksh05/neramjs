// Example booking API built on the slot engine. No dependencies: node:http + node:sqlite (Node 24).
//
//   GET    /api/config                 rules for the frontend: { config, version, now }
//   PUT    /api/config                 admin: replace the rules (422 with every problem and its path if invalid)
//   GET    /api/days/:date             one day: opening hours, breaks, slots with taken flags
//   GET    /api/slots?from&to&tz       free slots in a range, shown in the viewer's zone
//   GET    /api/check?start            is this time bookable, and why not
//   GET    /api/next?after             the next free slot
//   POST   /api/bookings               book: { start, end, version, name }
//   DELETE /api/bookings/:id           cancel
//   GET    /api/bookings/:id/ics       the booking as a calendar file
//   PUT    /api/busy/:source           external calendar busy times (e.g. Google freeBusy), replaces that source
//
// Run: npm run build, then SLOT_NOW=2026-12-07T08:00:00+05:30 node examples/api/server.js   (SLOT_NOW pins the clock)

import http from 'node:http'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { neram } from 'neramjs'
import { createSlotEngine, SlotConfigError } from '@neramjs/slots'

const clock = () => (process.env.SLOT_NOW ? Date.parse(process.env.SLOT_NOW) : Date.now())
const MAX_RANGE_DAYS = 62 // a slot list never covers more than this

const MESSAGES = {
  invalid: 'That is not a valid time.',
  closed: 'Closed that day.',
  'outside-hours': 'Outside opening hours.',
  'off-grid': 'Please pick one of the listed times.',
  'too-soon': 'Too soon to book. Please pick a later time.',
  'too-far': 'Too far ahead to book.',
  blocked: 'That time is unavailable.',
  booked: 'Someone has just booked that time.',
  'stale-config': 'Opening hours have changed. Please reload.',
  mismatch: 'That booking request is not valid.',
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const db = new DatabaseSync(process.env.SLOT_DB ?? ':memory:')
db.exec(`
  CREATE TABLE IF NOT EXISTS config   (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, version TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
                                       name TEXT NOT NULL, label TEXT, created_ms INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS busy     (source TEXT NOT NULL, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS bookings_time ON bookings (start_ms, end_ms);
  CREATE INDEX IF NOT EXISTS busy_time     ON busy (start_ms, end_ms);
`)
const sql = {
  saveConfig: db.prepare('INSERT INTO config (id, json, version) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json, version = excluded.version'),
  loadConfig: db.prepare('SELECT json FROM config WHERE id = 1'),
  // Only rows that overlap [from, to): the index keeps this cheap however many bookings there are.
  busyIn: db.prepare(`SELECT start_ms AS start, end_ms AS end FROM bookings WHERE start_ms < :to AND end_ms > :from
                      UNION ALL SELECT start_ms, end_ms FROM busy WHERE start_ms < :to AND end_ms > :from`),
  insertBooking: db.prepare('INSERT INTO bookings (start_ms, end_ms, name, label, created_ms) VALUES (?, ?, ?, ?, ?)'),
  getBooking: db.prepare('SELECT id, start_ms, end_ms, name, label FROM bookings WHERE id = ?'),
  deleteBooking: db.prepare('DELETE FROM bookings WHERE id = ?'),
  clearBusy: db.prepare('DELETE FROM busy WHERE source = ?'),
  insertBusy: db.prepare('INSERT INTO busy (source, start_ms, end_ms) VALUES (?, ?, ?)'),
}

// The engine is rebuilt only when the rules change; every request reuses it.
let engine
function useConfig(raw) {
  const next = createSlotEngine(raw) // throws SlotConfigError listing every problem: the old rules stay in place
  sql.saveConfig.run(JSON.stringify(next.config), next.version)
  engine = next
}
const stored = sql.loadConfig.get()
useConfig(stored ? JSON.parse(stored.json) : JSON.parse(readFileSync(new URL('../clinic.config.json', import.meta.url), 'utf8')))

/** Bookings + external busy times overlapping [from, to), ready for the engine. */
const busyBetween = (from, to) => engine.prepare(sql.busyIn.all({ from, to }))

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

const routes = [
  ['GET', /^\/api\/config$/, () => ({ config: engine.config, version: engine.version, now: clock() })],

  ['PUT', /^\/api\/config$/, async (req) => {
    useConfig(await body(req))
    return { version: engine.version }
  }],

  ['GET', /^\/api\/days\/(\d{4}-\d{2}-\d{2})$/, (req, [date]) => {
    const hours = engine.hoursOn(date)
    if (!hours) throw new HttpError(400, `bad date "${date}"`)
    const from = engine.toInstant(date)
    const to = neram(from, { zone: engine.tz }).add(1, 'day').valueOf()
    const slots = engine.slots(from, to, { now: clock(), bookings: busyBetween(from, to), includeTaken: true, as: 'iso' })
    return { ...hours, slots }
  }],

  ['GET', /^\/api\/slots$/, (req, _, query) => {
    const { from, to } = range(query.get('from'), query.get('to'))
    const viewerTz = query.get('tz') ?? engine.tz
    neram(0, { zone: viewerTz }) // 400 for an unknown zone (RangeError below)
    const slots = engine.slots(from, to, {
      now: clock(), bookings: busyBetween(from, to),
      as: (d) => ({ utc: d.toISOString(), local: d.tz(viewerTz).format('ddd D MMM, h:mm A') }),
    })
    return { tz: viewerTz, count: slots.length, slots }
  }],

  ['GET', /^\/api\/check$/, (req, _, query) => {
    const start = query.get('start')
    const shape = engine.check(start, { now: clock() })
    const result = shape.ok ? engine.check(start, { now: clock(), bookings: busyBetween(shape.start, shape.end) }) : shape
    return { ...result, message: result.ok ? null : MESSAGES[result.reason] }
  }],

  ['GET', /^\/api\/next$/, (req, _, query) => {
    const after = query.get('after') ?? clock()
    const from = engine.toInstant(after)
    const slot = engine.next(from, { now: clock(), bookings: busyBetween(from, from + MAX_RANGE_DAYS * 86_400_000), as: 'iso' })
    return { slot }
  }],

  ['POST', /^\/api\/bookings$/, async (req) => {
    const request = await body(req)
    if (typeof request.name !== 'string' || !request.name.trim()) throw new HttpError(400, 'name is required')
    const now = clock()
    // One writer at a time: check and insert can't interleave with another booking (no double booking).
    db.exec('BEGIN IMMEDIATE')
    try {
      const shape = engine.check(request.start, { now })
      const result = engine.verify(request, { now, bookings: shape.ok ? busyBetween(shape.start, shape.end) : null })
      if (!result.ok) {
        db.exec('ROLLBACK')
        throw new HttpError(409, MESSAGES[result.reason], { reason: result.reason })
      }
      // Store the server's own start and end, never the client's.
      const { lastInsertRowid: id } = sql.insertBooking.run(result.start, result.end, request.name.trim(), result.label, now)
      db.exec('COMMIT')
      return [201, { id: Number(id), start: new Date(result.start).toISOString(), end: new Date(result.end).toISOString(), label: result.label }]
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }],

  ['DELETE', /^\/api\/bookings\/(\d+)$/, (req, [id]) => {
    const { changes } = sql.deleteBooking.run(Number(id))
    if (!changes) throw new HttpError(404, 'no such booking')
    return [204, null]
  }],

  ['GET', /^\/api\/bookings\/(\d+)\/ics$/, (req, [id]) => {
    const b = sql.getBooking.get(Number(id))
    if (!b) throw new HttpError(404, 'no such booking')
    const utc = (ms) => neram.utc(ms).format('YYYYMMDDTHHmmss[Z]') // UTC: every calendar app reads it, no VTIMEZONE needed
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//slot-playground//EN', 'BEGIN:VEVENT',
      `UID:booking-${b.id}@clinic.example`, `DTSTAMP:${utc(clock())}`, `DTSTART:${utc(b.start_ms)}`, `DTEND:${utc(b.end_ms)}`,
      `SUMMARY:${b.label ?? 'Appointment'} – ${b.name}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
    return [200, ics, 'text/calendar; charset=utf-8']
  }],

  ['PUT', /^\/api\/busy\/([\w-]+)$/, async (req, [source]) => {
    const { busy } = await body(req) // e.g. Google freeBusy: calendars.primary.busy
    if (!Array.isArray(busy)) throw new HttpError(400, 'busy must be a list of { start, end }')
    const rows = busy.map((b) => [Date.parse(b.start), Date.parse(b.end)]).filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    if (rows.length !== busy.length) throw new HttpError(400, 'every busy range needs an ISO start before its end')
    db.exec('BEGIN')
    sql.clearBusy.run(source)
    for (const [s, e] of rows) sql.insertBusy.run(source, s, e)
    db.exec('COMMIT')
    return { source, count: rows.length }
  }],
]

// ---------------------------------------------------------------------------
// Plumbing
// ---------------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra }
}

function range(fromText, toText) {
  const from = engine.toInstant(fromText ?? '')
  if (!Number.isFinite(from)) throw new HttpError(400, 'from must be a date or time, e.g. 2026-12-08')
  const to = toText ? engine.toInstant(toText) : neram(from, { zone: engine.tz }).add(1, 'day').valueOf()
  if (!Number.isFinite(to) || to <= from) throw new HttpError(400, 'to must be after from')
  if (to - from > MAX_RANGE_DAYS * 86_400_000) throw new HttpError(400, `ask for at most ${MAX_RANGE_DAYS} days at a time`)
  return { from, to }
}

async function body(req) {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 100_000) throw new HttpError(413, 'body too large')
  }
  try { return JSON.parse(text) } catch { throw new HttpError(400, 'body must be JSON') }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const send = (status, data, type = 'application/json') => {
    res.writeHead(status, data === null ? {} : { 'content-type': type })
    res.end(data === null ? undefined : typeof data === 'string' ? data : JSON.stringify(data))
  }
  try {
    const route = routes.find(([method, path]) => method === req.method && path.test(url.pathname))
    if (!route) return send(404, { error: 'not found' })
    const out = await route[2](req, url.pathname.match(route[1]).slice(1), url.searchParams)
    return Array.isArray(out) ? send(...out) : send(200, out)
  } catch (error) {
    if (error instanceof HttpError) return send(error.status, { error: error.message, ...error.extra })
    if (error instanceof SlotConfigError) return send(422, { error: 'invalid config', issues: error.issues }) // each with its path
    if (error instanceof RangeError) return send(400, { error: error.message }) // a bad zone, limit or `as`
    console.error(error)
    return send(500, { error: 'internal error' })
  }
})

server.listen(Number(process.env.PORT ?? 0), () => console.log(`listening on ${server.address().port}`))
