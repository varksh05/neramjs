// Ported from the slot playground: windows, breaks, per-day rules, periods, bookings, DST, sync, neramjs conventions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, validateConfig, SlotConfigError } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')
/** The problems validateConfig() finds, as "path: message" lines. */
const problems = (config) => validateConfig(config).issues.map((i) => `${i.path}: ${i.message}`)
import { rrule } from '@neramjs/recur'
import { neram } from 'neramjs'

const NOW = Date.parse('2026-12-01T00:00:00Z') // fixed "now" so tests don't depend on the clock

const clinic = () => createSlotEngine({
  tz: 'Asia/Kolkata',
  duration: 30,
  hours: { 'mon-fri': ['09:00-13:00', '14:00-17:00'], sat: ['10:00-12:00'] },
  dates: { '2026-12-25': [], '2026-12-24': ['09:00-11:00'] },
  blocked: [{ start: '2026-12-09T15:00', end: '2026-12-09T16:00' }],
})
const reason = (e, t, o = {}) => e.check(t, { now: NOW, ...o }).reason

test('weekly hours, lunch, grid and closed days', () => {
  const e = clinic()
  assert.equal(reason(e, '2026-12-08T09:00'), null) // Tuesday
  assert.equal(reason(e, '2026-12-08T16:30'), null) // last slot of the day
  assert.equal(reason(e, '2026-12-08T13:00'), 'outside-hours') // lunch
  assert.equal(reason(e, '2026-12-08T08:30'), 'outside-hours')
  assert.equal(reason(e, '2026-12-08T09:10'), 'off-grid')
  assert.equal(reason(e, '2026-12-06T10:00'), 'closed') // Sunday
  assert.equal(reason(e, '2026-12-12T10:00'), null) // Saturday
  assert.equal(reason(e, '2026-12-12T12:00'), 'outside-hours')
})

test('instants and wall times mean the same thing', () => {
  const e = clinic()
  assert.equal(e.isSlot('2026-12-08T03:30:00Z', { now: NOW }), true) // 09:00 IST
  assert.equal(e.isSlot(Date.parse('2026-12-08T03:30:00Z'), { now: NOW }), true)
  assert.equal(e.isSlot(new Date('2026-12-08T03:31:00Z'), { now: NOW }), false)
  assert.equal(reason(e, '2026-02-30T10:00'), 'invalid')
  assert.equal(reason(e, 'nope'), 'invalid')
})

test('special dates and blocked ranges', () => {
  const e = clinic()
  assert.equal(reason(e, '2026-12-25T10:00'), 'closed') // holiday
  assert.equal(reason(e, '2026-12-24T10:30'), null) // short day
  assert.equal(reason(e, '2026-12-24T11:00'), 'outside-hours')
  assert.equal(reason(e, '2026-12-09T15:00'), 'blocked')
  assert.equal(reason(e, '2026-12-09T15:30'), 'blocked')
  assert.equal(reason(e, '2026-12-09T14:30'), null) // ends exactly when the block starts
  assert.equal(reason(e, '2026-12-09T16:00'), null)
})

test('bookings knock out every slot they overlap', () => {
  const e = clinic()
  const bookings = e.prepare([{ start: '2026-12-08T10:15', end: '2026-12-08T11:00' }])
  assert.equal(reason(e, '2026-12-08T09:30', { bookings }), null)
  assert.equal(reason(e, '2026-12-08T10:00', { bookings }), 'booked')
  assert.equal(reason(e, '2026-12-08T10:30', { bookings }), 'booked')
  assert.equal(reason(e, '2026-12-08T11:00', { bookings }), null)
  const day = e.slots('2026-12-08', '2026-12-09', { now: NOW, bookings, as: 'local' }).map((s) => s.start.slice(11, 16))
  assert.deepEqual(day.slice(0, 4), ['09:00', '09:30', '11:00', '11:30'])
  const withTaken = e.slots('2026-12-08', '2026-12-09', { now: NOW, bookings, includeTaken: true })
  assert.equal(withTaken.filter((s) => s.taken).length, 2)
})

test('duration + gap, and slots must fit before closing', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 30, gap: 15, hours: { daily: ['09:00-10:50'] } })
  const day = e.slots('2026-12-08T00:00Z', '2026-12-09T00:00Z', { now: NOW, as: 'local' }).map((s) => s.start.slice(11, 16))
  assert.deepEqual(day, ['09:00', '09:45']) // 10:30 + 30 would pass 10:50
  assert.equal(reason(e, '2026-12-08T09:30:00Z'), 'off-grid')
  assert.equal(reason(e, '2026-12-08T10:30:00Z'), 'outside-hours')
})

test('minNotice and maxAdvance', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 60, hours: { daily: ['00:00-24:00'] }, minNotice: 120, maxAdvance: 60 * 24 * 7 })
  assert.equal(reason(e, '2026-12-01T01:00:00Z'), 'too-soon')
  assert.equal(reason(e, '2026-12-01T02:00:00Z'), null)
  assert.equal(reason(e, '2026-12-08T00:00:00Z'), null)
  assert.equal(reason(e, '2026-12-08T01:00:00Z'), 'too-far')
  assert.equal(e.next('2026-11-01T00:00:00Z', { now: NOW, as: 'iso' }).start, '2026-12-01T02:00:00.000Z')
})

test('next() skips nights, weekends and bookings', () => {
  const e = clinic()
  assert.equal(e.next('2026-12-11T17:00', { now: NOW, as: 'local' }).start, '2026-12-12T10:00:00') // Fri evening -> Sat
  assert.equal(e.next('2026-12-12T12:00', { now: NOW, as: 'local' }).start, '2026-12-14T09:00:00') // Sat noon -> Mon
  const bookings = e.prepare([['2026-12-14T09:00', '2026-12-14T10:00']])
  assert.equal(e.next('2026-12-14T09:00', { now: NOW, bookings, as: 'local' }).start, '2026-12-14T10:00:00')
})

test('DST: clocks go forward (New York, 2026-03-08)', () => {
  const e = createSlotEngine({ tz: 'America/New_York', duration: 30, hours: { daily: ['00:00-04:00'] } })
  const now = Date.parse('2026-03-01T00:00:00Z')
  const day = e.slots('2026-03-08T00:00', '2026-03-09T00:00', { now, as: 'local' }).map((s) => s.start.slice(11, 16))
  assert.deepEqual(day, ['00:00', '00:30', '01:00', '01:30', '03:00', '03:30']) // 02:00 and 02:30 never happen
  assert.equal(e.check('2026-03-08T02:30', { now }).reason, 'invalid')
  assert.equal(e.check('2026-03-08T03:00', { now }).reason, null)
})

test('DST: clocks go back (New York, 2026-11-01), the repeated hour counts once', () => {
  const e = createSlotEngine({ tz: 'America/New_York', duration: 30, hours: { daily: ['00:00-03:00'] } })
  const now = Date.parse('2026-10-01T00:00:00Z')
  const day = e.slots('2026-11-01T00:00', '2026-11-02T00:00', { now, as: 'iso' }).map((s) => s.start)
  assert.equal(day.length, 6)
  assert.equal(e.isSlot('2026-11-01T05:30:00Z', { now }), true) // 01:30 EDT, first pass
  assert.equal(e.isSlot('2026-11-01T06:30:00Z', { now }), false) // 01:30 EST, second pass
})

test('DST: Europe (positive offset) also picks the first pass', () => {
  const e = createSlotEngine({ tz: 'Europe/Berlin', duration: 60, hours: { daily: ['01:00-04:00'] } })
  const now = Date.parse('2026-10-01T00:00:00Z')
  assert.equal(e.toInstant('2026-10-25T02:00'), Date.parse('2026-10-25T00:00:00Z')) // 02:00 CEST
  assert.equal(e.slots('2026-10-25T00:00', '2026-10-26T00:00', { now }).length, 3)
})

test('isSlot() and slots() always agree (every minute for two weeks, with bookings)', () => {
  const e = clinic()
  const from = Date.parse('2026-12-06T00:00:00Z')
  const to = from + 14 * 86400000
  const bookings = e.prepare([
    ['2026-12-08T10:15', '2026-12-08T11:00'],
    ['2026-12-10T09:00', '2026-12-10T12:00'],
    ['2026-12-15T16:45', '2026-12-15T18:00'],
  ])
  const listed = new Set(e.slots(from, to, { now: NOW, bookings, as: 'epoch' }).map((s) => s.start))
  for (let t = from; t < to; t += 60000) {
    assert.equal(e.isSlot(t, { now: NOW, bookings }), listed.has(t), new Date(t).toISOString())
  }
  assert.equal(e.count(from, to, { now: NOW, bookings }), listed.size)
})

test('matches neramjs rrule for the same weekly pattern', () => {
  const e = createSlotEngine({ tz: 'Asia/Kolkata', duration: 30, hours: { 'mon-fri': ['09:00-13:00', '14:00-17:00'] } })
  const rule = rrule({
    freq: 'daily', dtstart: '2026-12-01T09:00', tz: 'Asia/Kolkata',
    byDay: ['MO', 'TU', 'WE', 'TH', 'FR'], byHour: [9, 10, 11, 12, 14, 15, 16], byMinute: [0, 30],
  })
  const ours = e.slots('2026-12-01T00:00', '2027-03-01T00:00', { now: NOW, as: 'epoch' }).map((s) => s.start)
  const theirs = rule.between('2026-12-01T00:00', '2027-03-01T00:00', { as: 'epoch' })
  assert.deepEqual(ours, theirs)
})

test('bad config is rejected with a clear message and its path', () => {
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['17:00-17:00'] } }), /hours\.mon\[0\]: .*starts and ends at the same time/)
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, hours: { funday: ['09:00-10:00'] } }), /hours\.funday: "funday" is not a day/)
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 0, hours: {} }), /duration: must be a whole number of minutes \(at least 1\)/)
  assert.throws(() => createSlotEngine({ tz: 'Mars/Base', duration: 30, hours: {} }), /tz: "Mars\/Base" is not a time zone/)
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['09:00-11:00', '10:00-12:00'] } }), /hours\.mon\[1\]: overlaps hours\.mon\[0\]/)
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['17:00-17:00'] } }), SlotConfigError)
})

test('neramjs extras: readable durations, format strings, Neram output', () => {
  const e = createSlotEngine({
    tz: 'Asia/Kolkata', duration: { minutes: 45 }, gap: 'PT15M',
    hours: { 'mon-fri': ['09:00-12:00'] }, minNotice: { hours: 2 }, maxAdvance: { days: 14 },
  })
  assert.deepEqual(e.config.hours.mon, [{ time: '09:00-12:00', duration: 45, step: 60 }])
  const day = e.slots('2026-12-08', '2026-12-09', { now: NOW, as: (d) => d.format('ddd D MMM, h:mm A') })
  assert.deepEqual(day.map((s) => s.start), ['Tue 8 Dec, 9:00 AM', 'Tue 8 Dec, 10:00 AM', 'Tue 8 Dec, 11:00 AM'])
  const [first] = e.slots('2026-12-08', '2026-12-09', { now: NOW, as: 'neram' })
  assert.equal(first.start.format('HH:mm'), '09:00')
  assert.equal(first.end.diff(first.start, 'minute'), 45)
  assert.equal(e.check('2026-12-16T09:00', { now: NOW }).reason, 'too-far') // 15 days ahead
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: { seconds: 90 }, hours: {} }), /whole number of minutes/)
})

// ---------------------------------------------------------------------------
// Different slots per time of day and per weekday, multiple breaks, sync
// ---------------------------------------------------------------------------

const shop = () => createSlotEngine({
  tz: 'Asia/Kolkata',
  duration: 30, gap: 10, // defaults
  hours: {
    'mon-sat': [
      { time: '09:00-13:00', label: 'Morning' },
      { time: '17:00-21:00', duration: 15, gap: 5, label: 'Evening' },
    ],
    mon: [{ time: '10:00-16:00', duration: 45, label: 'Monday clinic', breaks: ['12:30-13:15'] }],
  },
  breaks: { daily: ['11:00-11:15'], 'mon-fri': ['13:00-14:00'] },
  dates: { '2026-12-24': ['09:00-12:00'], '2026-12-25': [] },
})
const times = (e, from, to) => e.slots(from, to, { now: NOW, as: (d) => d.format('HH:mm') })

test('morning and evening have their own slot length and gap', () => {
  const tue = times(shop(), '2026-12-08', '2026-12-09')
  const morning = tue.filter((s) => s.label === 'Morning').map((s) => s.start)
  const evening = tue.filter((s) => s.label === 'Evening')
  assert.deepEqual(morning, ['09:00', '09:40', '10:20', '11:15', '11:55']) // 30 + 10, restarts after the 11:00 break
  assert.equal(evening.length, 12) // 15 + 5 from 17:00 to 20:40
  assert.deepEqual([evening[0].start, evening[0].end, evening[11].start], ['17:00', '17:15', '20:40'])
})

test('Monday has its own hours, slot length and extra break', () => {
  const e = shop()
  const mon = times(e, '2026-12-07', '2026-12-08')
  assert.deepEqual(mon.map((s) => `${s.start}-${s.end}`), ['10:00-10:45', '11:15-12:00', '14:00-14:45', '14:45-15:30'])
  assert.ok(mon.every((s) => s.label === 'Monday clinic'))
  assert.equal(e.check('2026-12-07T12:00', { now: NOW }).reason, 'outside-hours') // would run into the 12:30 break
  assert.equal(e.check('2026-12-07T17:00', { now: NOW }).reason, 'outside-hours') // no evening on Mondays
})

test('day breaks add up; Saturday skips the weekday lunch break; Sunday is closed', () => {
  const e = shop()
  assert.equal(e.check('2026-12-08T11:05', { now: NOW }).reason, 'outside-hours') // daily break
  assert.equal(times(e, '2026-12-12', '2026-12-13').length, 17) // Saturday: same as Tuesday
  assert.equal(e.check('2026-12-13T10:00', { now: NOW }).reason, 'closed')
  assert.deepEqual(times(e, '2026-12-24', '2026-12-25').map((s) => s.start), ['09:00', '09:40', '10:20', '11:15']) // special day keeps the daily break
})

test('check() returns the slot length and label of its window', () => {
  const e = shop()
  const r = e.check('2026-12-08T17:20', { now: NOW })
  assert.equal(r.ok, true)
  assert.equal(r.duration, 15)
  assert.equal(r.label, 'Evening')
  assert.equal(r.end - r.start, 15 * 60000)
  assert.equal(e.check('2026-12-08T17:10', { now: NOW }).reason, 'off-grid')
})

test('hoursOn() gives open windows and breaks for a day timeline', () => {
  const mon = shop().hoursOn('2026-12-07')
  assert.deepEqual(mon.open.map((w) => `${w.from}-${w.to}`), ['10:00-11:00', '11:15-12:30', '14:00-16:00'])
  assert.deepEqual(mon.breaks, [{ from: '11:00', to: '11:15' }, { from: '12:30', to: '14:00' }])
  assert.equal(shop().hoursOn('2026-12-13').closed, true)
})

test('config round-trips through JSON with the same version and the same slots', () => {
  const a = shop()
  const b = createSlotEngine(JSON.parse(JSON.stringify(a.config)))
  assert.equal(b.version, a.version)
  assert.deepEqual(b.slots('2026-12-07', '2026-12-28', { now: NOW, as: 'zoned' }), a.slots('2026-12-07', '2026-12-28', { now: NOW, as: 'zoned' }))
})

test('version depends on the rules, not on how they are written', () => {
  const base = { tz: 'UTC', hours: { 'mon-fri': [{ time: '09:00-12:00', duration: 30 }] } }
  const same = { tz: 'UTC', duration: 'PT30M', hours: { mon: ['09:00-12:00'], 'tue-fri': [{ from: '09:00', to: '12:00' }] } }
  const changed = { tz: 'UTC', hours: { 'mon-fri': [{ time: '09:00-12:30', duration: 30 }] } }
  assert.equal(createSlotEngine(same).version, createSlotEngine(base).version)
  assert.notEqual(createSlotEngine(changed).version, createSlotEngine(base).version)
})

test('verify(): backend re-checks a request from the frontend', () => {
  const e = shop()
  const pick = e.slots('2026-12-08', '2026-12-09', { now: NOW, as: 'iso' }).find((s) => s.label === 'Evening')
  const request = { start: pick.start, end: pick.end, version: e.version }
  assert.equal(e.verify(request, { now: NOW }).ok, true)
  assert.equal(e.verify({ ...request, version: 'old' }, { now: NOW }).reason, 'stale-config')
  assert.equal(e.verify({ ...request, end: '2026-12-08T17:30' }, { now: NOW }).reason, 'mismatch')
  assert.equal(e.verify(request, { now: NOW, bookings: e.prepare([request]) }).reason, 'booked')
})

test('a window without a slot length, and no default, is rejected', () => {
  assert.throws(() => createSlotEngine({ tz: 'UTC', hours: { mon: ['09:00-10:00'] } }), /hours\.mon\[0\]\.duration: is required/)
  assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['09:00-12:00'] }, breaks: { mon: ['12:00-12:00'] } }), /starts and ends at the same time/)
})

test('isSlot() and slots() agree with mixed windows, breaks and bookings (every minute for two weeks)', () => {
  const e = shop()
  const from = Date.parse('2026-12-06T00:00:00Z')
  const to = from + 14 * 86400000
  const bookings = e.prepare([['2026-12-08T09:10', '2026-12-08T10:00'], ['2026-12-07T14:30', '2026-12-07T15:00'], ['2026-12-12T18:00', '2026-12-12T19:00']])
  const listed = new Set(e.slots(from, to, { now: NOW, bookings, as: 'epoch' }).map((s) => s.start))
  for (let t = from; t < to; t += 60000) assert.equal(e.isSlot(t, { now: NOW, bookings }), listed.has(t), new Date(t).toISOString())
  assert.equal(e.count(from, to, { now: NOW, bookings }), listed.size)
})

// ---------------------------------------------------------------------------
// neramjs conventions (https://neramjs-website.vercel.app/docs/rules/)
// ---------------------------------------------------------------------------

test('tz is required (rule 5: always name the zone)', () => {
  assert.throws(() => createSlotEngine({ duration: 30, hours: { mon: ['09:00-10:00'] } }), /tz: is required/)
})

test('bad settings throw RangeError; bad dates give a reason or null (rule 8)', () => {
  for (const bad of [{ hours: 'x' }, { hours: { mon: 'x' } }, { hours: { mon: [42] } }, { hours: {}, holidays: '2026-12-25' }, { hours: {}, holidays: ['2026-02-30'] }]) {
    assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, ...bad }), RangeError)
  }
  const e = shop()
  assert.equal(e.check('2026-02-30T10:00').reason, 'invalid')
  assert.equal(e.hoursOn('2026-02-30'), null)
  assert.throws(() => e.slots('2026-12-08', '2026-12-09', { as: 'HH:mm' }), RangeError) // format strings go in a function
})

test('holidays close the day, and give the same version as dates: []', () => {
  const base = { tz: 'Asia/Kolkata', duration: 30, hours: { daily: ['09:00-12:00'] } }
  const a = createSlotEngine({ ...base, holidays: ['2026-12-25'] })
  const b = createSlotEngine({ ...base, dates: { '2026-12-25': [] } })
  assert.deepEqual(problems({ ...base, holidays: ['2026-12-25'], dates: { '2026-12-25': ['09:00-10:00'] } }),
    ['dates.2026-12-25: is also a holiday (holidays[0]), so it stays closed: remove one of them'])
  assert.equal(a.check('2026-12-25T09:00', { now: NOW }).reason, 'closed')
  assert.equal(a.version, b.version)
})

test('as: the same output formats as @neramjs/recur', () => {
  const e = shop()
  const one = (as) => e.slots('2026-12-08T17:00', '2026-12-08T17:01', { now: NOW, as })[0].start
  assert.equal(one().format('HH:mm'), '17:00') // omitted -> neramjs value
  assert.equal(one('neram').timezone(), 'Asia/Kolkata')
  assert.equal(one('epoch'), Date.parse('2026-12-08T11:30:00Z'))
  assert.equal(one('unix'), Date.parse('2026-12-08T11:30:00Z') / 1000)
  assert.equal(one('iso'), '2026-12-08T11:30:00.000Z')
  assert.equal(one('zoned'), '2026-12-08T17:00:00+05:30[Asia/Kolkata]')
  assert.equal(one('local'), '2026-12-08T17:00:00')
  assert.ok(one('date') instanceof Date)
  assert.deepEqual(one('record'), { utc: '2026-12-08T11:30:00.000Z', local: '2026-12-08T17:00:00', tz: 'Asia/Kolkata', epoch: Date.parse('2026-12-08T11:30:00Z'), allDay: false })
  assert.equal(one((d) => d.format('ddd HH:mm')), 'Tue 17:00')
})

test('now takes any time input, and a bad one throws', () => {
  const e = createSlotEngine({ tz: 'Asia/Kolkata', duration: 30, hours: { 'mon-fri': ['09:00-13:00'] }, maxAdvance: 'P30D' })
  const ms = Date.parse('2026-12-07T08:00:00+05:30')
  for (const now of [ms, '2026-12-07T08:00', '2026-12-07T02:30:00Z', new Date(ms)]) {
    assert.equal(e.check('2027-02-01T10:00', { now }).reason, 'too-far')
    assert.equal(e.count('2026-12-08', '2026-12-09', { now }), e.count('2026-12-08', '2026-12-09', { now: ms }))
  }
  assert.throws(() => e.slots('2026-12-08', '2026-12-09', { now: 'soon' }), RangeError)
})

// ---------------------------------------------------------------------------
// Periods: other hours between dates (temporary) or from a date (permanent)
// ---------------------------------------------------------------------------

const seasons = (extra = {}) => createSlotEngine({
  tz: 'Asia/Kolkata',
  duration: 30,
  hours: { 'mon-fri': ['09:00-12:00'] },
  breaks: { daily: ['10:00-10:30'] },
  periods: [
    { from: '2027-01-01', label: 'New hours', hours: { 'mon-sat': ['10:00-14:00'] } },                      // permanent
    { from: '2027-02-01', until: '2027-02-14', label: 'Winter', duration: 20, hours: { daily: ['08:00-09:00'] } }, // temporary, inside it
  ],
  ...extra,
})
const hhmm = (e, date) => e.slots(date, neram.tz(date, 'Asia/Kolkata').add(1, 'day'), { now: NOW, as: (d) => d.format('HH:mm') }).map((s) => s.start)

test('periods: temporary and permanent hours, the later-starting one wins', () => {
  const e = seasons()
  assert.deepEqual(hhmm(e, '2026-12-31'), ['09:00', '09:30', '10:30', '11:00', '11:30'])   // before any period: the normal hours
  assert.deepEqual(hhmm(e, '2027-01-02'), ['10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30']) // Saturday, new permanent hours
  assert.deepEqual(hhmm(e, '2027-02-01'), ['08:00', '08:20', '08:40'])                     // first day of the temporary period
  assert.deepEqual(hhmm(e, '2027-02-14'), ['08:00', '08:20', '08:40'])                     // until is inclusive (a Sunday)
  assert.deepEqual(hhmm(e, '2027-02-15'), ['10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30']) // back to the permanent hours
  assert.deepEqual(hhmm(e, '2028-06-05'), ['10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30']) // permanent has no end
  assert.equal(reason(e, '2027-01-03T10:30'), 'closed') // Sunday is closed under the new hours
})

test('periods: breaks, holidays, special dates and hoursOn', () => {
  const e = seasons({ holidays: ['2027-02-05'], dates: { '2027-01-10': ['09:00-12:00'] } })
  assert.equal(reason(e, '2027-02-05T08:00'), 'closed')       // a holiday wins over a period
  assert.deepEqual(hhmm(e, '2027-01-10'), ['09:00', '09:30', '10:30', '11:00', '11:30']) // special date keeps the day's breaks
  const noBreaks = seasons({ periods: [{ from: '2027-01-01', hours: { daily: ['09:00-11:00'] }, breaks: {} }] })
  assert.deepEqual(hhmm(noBreaks, '2027-01-04'), ['09:00', '09:30', '10:00', '10:30']) // breaks: {} removes the config's breaks
  assert.deepEqual(e.hoursOn('2027-02-03'), { date: '2027-02-03', period: 'Winter', closed: false, open: [{ from: '08:00', to: '09:00', duration: 20, step: 20 }], breaks: [] })
  assert.equal(e.hoursOn('2026-12-31').period, null)
  assert.equal(e.hoursOn('2027-03-01').period, 'New hours')
})

test('periods: isSlot agrees with slots() every minute across period edges', () => {
  const e = seasons()
  const from = Date.parse('2027-01-30T00:00:00+05:30'), to = Date.parse('2027-02-17T00:00:00+05:30')
  const listed = new Set(e.slots(from, to, { now: NOW, as: 'epoch' }).map((s) => s.start))
  let n = 0
  for (let t = from; t < to; t += 60_000) {
    assert.equal(e.isSlot(t, { now: NOW }), listed.has(t), new Date(t).toISOString())
    n += listed.has(t)
  }
  assert.equal(n, listed.size)
  assert.ok(n > 50)
})

test('periods: round-trip, version, and a period starting on a DST day', () => {
  const e = seasons()
  assert.equal(createSlotEngine(JSON.parse(JSON.stringify(e.config))).version, e.version)
  assert.deepEqual(e.config.periods.map((p) => [p.from, p.until, p.label]), [
    ['2027-01-01', '2027-01-31', 'New hours'], ['2027-02-01', '2027-02-14', 'Winter'], ['2027-02-15', null, 'New hours'],
  ])
  assert.equal('periods' in clinic().config, false) // no periods: config and version unchanged
  const ny = createSlotEngine({ tz: 'America/New_York', duration: 60, hours: { daily: ['09:00-11:00'] },
    periods: [{ from: '2027-03-14', hours: { daily: ['01:00-04:00'] } }] }) // clocks skip 02:00-03:00 that day
  assert.deepEqual(ny.slots('2027-03-13', '2027-03-15', { now: NOW, as: 'local' }).map((s) => s.start),
    ['2027-03-13T09:00:00', '2027-03-13T10:00:00', '2027-03-14T01:00:00', '2027-03-14T03:00:00'])
})

test('periods: bad settings throw RangeError', () => {
  const bad = (periods) => assert.throws(() => createSlotEngine({ tz: 'UTC', duration: 30, hours: {}, periods }), RangeError)
  bad({})
  bad([{ hours: {} }])                                            // no from
  bad([{ from: '2027-02-30', hours: {} }])                        // not a date
  bad([{ from: '2027-02-10', until: '2027-02-01', hours: {} }])   // ends before it starts
  bad([{ from: '2027-02-01' }])                                   // no hours
  bad([{ from: '2027-02-01', hours: { mon: ['10:00-10:00'] } }])  // bad window
})

// ---------------------------------------------------------------------------
// slots(): a range, a range with a limit, or the next `limit` slots
// ---------------------------------------------------------------------------

test('slots(from, { limit }) gives the next n slots, across closed days', () => {
  const e = clinic()
  const ten = e.slots('2026-12-11T15:00', { now: NOW, limit: 10, as: 'local' }).map((s) => s.start)
  assert.equal(ten.length, 10)
  assert.deepEqual(ten.slice(0, 5), ['2026-12-11T15:00:00', '2026-12-11T15:30:00', '2026-12-11T16:00:00', '2026-12-11T16:30:00', '2026-12-12T10:00:00'])
  assert.equal(ten[8], '2026-12-14T09:00:00') // after Saturday's four slots, Sunday is skipped
  const all = e.slots('2026-12-11T15:00', '2027-01-01', { now: NOW, as: 'local' }).map((s) => s.start)
  assert.deepEqual(ten, all.slice(0, 10))
  assert.deepEqual(e.slots('2026-12-11T15:00', '2027-01-01', { now: NOW, limit: 3, as: 'local' }).map((s) => s.start), all.slice(0, 3))
  assert.deepEqual(e.slots('2026-12-11T15:00', { now: NOW, limit: 1, as: 'iso' })[0], e.next('2026-12-11T15:00', { now: NOW, as: 'iso' }))
})

test('slots() limit: bookings, includeTaken, maxAdvance, neramjs `to`, and bad input', () => {
  const e = clinic()
  const bookings = [{ start: '2026-12-08T09:00', end: '2026-12-08T10:00' }]
  assert.deepEqual(e.slots('2026-12-08', { now: NOW, bookings, limit: 2, as: 'local' }).map((s) => s.start), ['2026-12-08T10:00:00', '2026-12-08T10:30:00'])
  assert.deepEqual(e.slots('2026-12-08', { now: NOW, bookings, limit: 2, includeTaken: true, as: 'local' }).map((s) => [s.start, !!s.taken]),
    [['2026-12-08T09:00:00', true], ['2026-12-08T09:30:00', true]]) // taken slots count towards the limit
  const short = createSlotEngine({ tz: 'UTC', duration: 60, hours: { daily: ['09:00-10:00'] }, maxAdvance: 'P3D' })
  assert.equal(short.slots('2026-12-01', { now: NOW, limit: 50 }).length, 3) // stops at maxAdvance
  const to = neram.tz('2026-12-09', 'Asia/Kolkata')
  assert.equal(e.slots('2026-12-08', to, { now: NOW }).length, e.count('2026-12-08', '2026-12-09', { now: NOW })) // a neramjs value is a time, not options
  for (const call of [() => e.slots('2026-12-08'), () => e.slots('2026-12-08', {}), () => e.slots('2026-12-08', { limit: 0 }), () => e.slots('2026-12-08', '2026-12-09', { limit: 1.5 })]) {
    assert.throws(call, RangeError)
  }
})

test('configs written for 0.1 keep the version 0.1.0 gave them', () => {
  // Versions computed with 0.1.0. A change here invalidates versions apps have stored: call it out in the changelog.
  const configs = {
    clinic: {
      tz: 'Asia/Kolkata', duration: 30, gap: 10,
      hours: { 'tue-sat': [{ time: '09:00-13:00', label: 'Morning' }, { time: '17:00-21:00', duration: 15, gap: 5, label: 'Evening' }], mon: ['10:00-16:00'] },
      breaks: { daily: ['11:00-11:15'] }, holidays: ['2026-12-25'],
      periods: [{ from: '2027-04-01', until: '2027-06-30', label: 'Summer', hours: { 'mon-sat': ['07:00-12:00'] } }],
      minNotice: 'PT2H', maxAdvance: 'P30D',
    },
    shop: { tz: 'America/New_York', duration: 45, gap: 15, hours: { daily: ['08:00-20:00'] }, dates: { '2027-01-01': [] }, blocked: [['2027-02-01T10:00', '2027-02-01T12:00']] },
    bar: { tz: 'Europe/London', duration: 60, hours: { 'fri-sat': ['18:00-24:00'] }, periods: [{ from: '2027-06-01', hours: { daily: ['12:00-23:00'] }, breaks: {} }] },
    tiny: { tz: 'UTC', duration: 30, hours: {} },
  }
  const versions = Object.fromEntries(Object.entries(configs).map(([k, c]) => [k, createSlotEngine(c).version]))
  assert.deepEqual(versions, { clinic: 'qqhnwz', shop: '12ewz4e', bar: '1xt1c1f', tiny: 'dhiq0a' })
})
