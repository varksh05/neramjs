// Example booking API for several resources (staff, rooms, ...). No dependencies: node:http + node:sqlite (Node 24).
//
//   GET    /api/team                          for a browser that calculates itself: { config, version }
//   GET    /api/busy?from&to                  busy times per resource, no customer details: [{ resource, service, start, end }]
//   GET    /api/slots?service&date[&resource] free start times, calculated on the server
//   POST   /api/bookings                      hold for 10 minutes: { service, start, resource?, version, name }  (resource: an id or "any")
//   POST   /api/bookings/:id/confirm          confirm a hold, once paid; a lapsed hold gives 410
//   DELETE /api/bookings/:id                  cancel: the time is free again on the next query
//
// Run: npm run build, then SLOT_NOW=2027-03-15T09:00:00+05:30 node examples/resources/server.js

import http from 'node:http'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { neram } from 'neramjs'
import { createResourceEngine, hold, confirm, cancel } from '@neramjs/slots'

const clock = () => (process.env.SLOT_NOW ? Date.parse(process.env.SLOT_NOW) : Date.now())
const DAY = 86_400_000
const MESSAGES = {
  closed: 'Not open that day.',
  'outside-hours': 'The service would run past closing or into a break.',
  'off-grid': 'Please pick one of the listed times.',
  'too-soon': 'Too soon to book.',
  'too-far': 'Too far ahead to book.',
  blocked: 'That time is unavailable.',
  booked: 'Someone has just booked that time.',
  invalid: 'That is not a valid time or service.',
  'stale-config': 'The hours have changed. Please reload.',
  mismatch: 'The end time doesn\'t match the service.',
  expired: 'The hold ran out. Please book again.',
  cancelled: 'That booking was cancelled.',
}

// Storage: the database is the only record of bookings. The team (hours, services) comes from a config file here;
// a real app would keep it in a table and rebuild the engine when an admin changes it.
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE bookings (id INTEGER PRIMARY KEY, resource TEXT NOT NULL, service TEXT NOT NULL,
                         start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, name TEXT NOT NULL,
                         status TEXT NOT NULL, held_until INTEGER);
  CREATE INDEX bookings_time ON bookings (start_ms, end_ms);
`)
const COLUMNS = 'id, resource, service, start_ms AS start, end_ms AS end, status, held_until AS heldUntil'
const sql = {
  // Only the rows that overlap [from, to) and still take their place (confirmed, or held and not lapsed), and only
  // what the slot calculation needs. With the service, its clean-up time blocks the resource too.
  busyIn: db.prepare(`SELECT resource, service, start_ms AS start, end_ms AS end FROM bookings
                      WHERE start_ms < :to AND end_ms > :from AND (status = 'confirmed' OR (status = 'held' AND held_until > :now))`),
  one: db.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`),
  insert: db.prepare('INSERT INTO bookings (resource, service, start_ms, end_ms, name, status, held_until) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  update: db.prepare('UPDATE bookings SET status = ?, held_until = ? WHERE id = ?'),
}
const team = createResourceEngine(JSON.parse(readFileSync(new URL('./salon.config.json', import.meta.url), 'utf8')))
const busy = (from, to, now = clock()) => sql.busyIn.all({ from, to, now })
const record = (id) => {
  const row = sql.one.get(Number(id))
  if (!row) throw new HttpError(404, 'no such booking')
  return { ...row, heldUntil: row.heldUntil ?? undefined }
}
const save = (b) => sql.update.run(b.status, b.heldUntil ?? null, b.id)
const iso = (ms) => new Date(ms).toISOString()

const routes = [
  ['GET', /^\/api\/team$/, () => ({ config: team.config, version: team.version, now: clock() })],

  ['GET', /^\/api\/busy$/, (q) => {
    const from = Date.parse(q.get('from')), to = Date.parse(q.get('to'))
    if (!(from < to) || to - from > 62 * DAY) throw new HttpError(400, 'from and to must be ISO times, at most 62 days apart')
    return busy(from, to)
  }],

  ['GET', /^\/api\/slots$/, (q) => {
    const day = neram.tz(q.get('date') ?? '', team.tz)
    if (!day.isValid()) throw new HttpError(400, 'date must be like 2027-03-16')
    const [from, to] = [day.valueOf(), day.add(1, 'day').valueOf()]
    const slots = team.slots(q.get('service'), from, to, { bookings: busy(from - DAY, to + DAY), now: clock(), resource: q.get('resource') ?? 'any', as: 'epoch' })
    const local = (ms) => neram(ms, { zone: team.tz }).format('HH:mm')
    return slots.map((s) => ({ start: iso(s.start), time: local(s.start), resources: s.resources }))
  }],

  ['POST', /^\/api\/bookings$/, async (_, req) => {
    const request = await body(req)
    if (typeof request.name !== 'string' || !request.name.trim()) throw new HttpError(400, 'name is required')
    const now = clock()
    db.exec('BEGIN IMMEDIATE') // one booking at a time: the check and the insert can't interleave with another request
    try {
      const start = Date.parse(request.start)
      const bookings = Number.isFinite(start) ? busy(start - DAY, start + DAY, now) : []
      const { service, resource, version } = request
      const held = hold(team, { service, start: request.start, resource, version }, { now, bookings, ttl: 'PT10M' })
      if (!held.ok) throw new HttpError(409, MESSAGES[held.reason], { reason: held.reason })
      // Save the server's start, end and resource, never the client's.
      const b = held.booking
      const { lastInsertRowid } = sql.insert.run(b.resource, b.service, b.start, b.end, request.name.trim(), b.status, b.heldUntil)
      db.exec('COMMIT')
      return [201, { id: Number(lastInsertRowid), resource: b.resource, start: iso(b.start), end: iso(b.end), status: b.status, heldUntil: iso(b.heldUntil) }]
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }],

  ['POST', /^\/api\/bookings\/(\d+)\/confirm$/, (_, __, [id]) => {
    const done = confirm(record(id), { now: clock() })
    if (!done.ok) throw new HttpError(410, MESSAGES[done.reason], { reason: done.reason })
    save(done.booking)
    return { id: Number(id), status: done.booking.status }
  }],

  ['DELETE', /^\/api\/bookings\/(\d+)$/, (_, __, [id]) => {
    save(cancel(record(id), { now: clock() }).booking)
    return [204, null]
  }],
]

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra }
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
  const send = (status, data) => {
    res.writeHead(status, data === null ? {} : { 'content-type': 'application/json' })
    res.end(data === null ? undefined : JSON.stringify(data))
  }
  try {
    const route = routes.find(([method, path]) => method === req.method && path.test(url.pathname))
    if (!route) return send(404, { error: 'not found' })
    const out = await route[2](url.searchParams, req, url.pathname.match(route[1]).slice(1))
    return Array.isArray(out) && typeof out[0] === 'number' ? send(...out) : send(200, out)
  } catch (error) {
    if (error instanceof HttpError) return send(error.status, { error: error.message, ...error.extra })
    if (error instanceof RangeError) return send(400, { error: error.message })
    console.error(error)
    return send(500, { error: 'internal error' })
  }
})

server.listen(Number(process.env.PORT ?? 0), () => console.log(`listening on ${server.address().port}`))
