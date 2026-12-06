// Per-query duration: one engine per schedule, a different length per service.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, validateConfig } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = Date.parse('2027-03-01T00:00:00Z')
const hhmm = (slots) => slots.map((s) => s.start.slice(11, 16))

// A coach: start times every 30 minutes, no length in the config. 16 March 2027 is a Tuesday.
const coach = (extra = {}) => createSlotEngine({
  tz: 'Asia/Kolkata',
  step: 30,
  hours: { 'mon-fri': ['06:00-10:00', '17:00-20:00'] },
  breaks: { daily: ['08:00-08:30'] },
  ...extra,
})
const DAY = ['2027-03-16', '2027-03-17']

test('a config with only step: slots are one step long by default', () => {
  const e = coach()
  assert.equal(validateConfig({ tz: 'UTC', step: 30, hours: { mon: ['09:00-10:00'] } }).ok, true)
  assert.deepEqual(e.config.hours.tue.map((w) => [w.time, w.duration, w.step]), [['06:00-08:00', 30, 30], ['08:30-10:00', 30, 30], ['17:00-20:00', 30, 30]])
  assert.equal(e.count(...DAY, { now: NOW }), 4 + 3 + 6)
})

test('a longer duration starts on the same grid and never runs into a break or past closing', () => {
  const e = coach()
  const slots = e.slots(...DAY, { now: NOW, duration: 90, as: 'local' })
  assert.deepEqual(hhmm(slots), ['06:00', '06:30', '08:30', '17:00', '17:30', '18:00', '18:30'])
  assert.deepEqual(slots.map((s) => s.end.slice(11, 16)), ['07:30', '08:00', '10:00', '18:30', '19:00', '19:30', '20:00'])
  assert.equal(e.check('2027-03-16T07:00', { now: NOW, duration: 90 }).reason, 'outside-hours') // into the break
  assert.equal(e.check('2027-03-16T19:00', { now: NOW, duration: 90 }).reason, 'outside-hours') // past 20:00
  assert.equal(e.check('2027-03-16T06:15', { now: NOW, duration: 90 }).reason, 'off-grid')
  const ok = e.check('2027-03-16T18:30', { now: NOW, duration: 90 })
  assert.equal(ok.ok, true)
  assert.equal(ok.duration, 90)
  assert.equal(ok.end - ok.start, 90 * 60_000)
})

test('duration takes minutes, an ISO duration or a duration object; a bad one throws', () => {
  const e = coach()
  const want = e.slots(...DAY, { now: NOW, duration: 90 }).map((s) => s.start.valueOf())
  for (const duration of ['PT90M', 'PT1H30M', { minutes: 90 }, { hours: 1, minutes: 30 }]) {
    assert.deepEqual(e.slots(...DAY, { now: NOW, duration }).map((s) => s.start.valueOf()), want, JSON.stringify(duration))
  }
  for (const duration of [0, -30, 1.5, 'soon', null, 'PT30S']) {
    assert.throws(() => e.slots(...DAY, { now: NOW, duration }), RangeError, JSON.stringify(duration))
    assert.throws(() => e.check('2027-03-16T06:00', { now: NOW, duration }), RangeError, JSON.stringify(duration))
  }
})

test('a booking blocks every start whose slot it overlaps, whatever its length', () => {
  const e = coach()
  const bookings = [{ start: '2027-03-16T18:00', end: '2027-03-16T19:30' }] // a 90-minute assessment
  assert.deepEqual(hhmm(e.slots(...DAY, { now: NOW, bookings, duration: 60, as: 'local' })), ['06:00', '06:30', '07:00', '08:30', '09:00', '17:00'])
  assert.deepEqual(hhmm(e.slots(...DAY, { now: NOW, bookings, duration: 30, as: 'local' })).slice(-3), ['17:00', '17:30', '19:30'])
  assert.equal(e.check('2027-03-16T17:00', { now: NOW, bookings, duration: 60 }).ok, true) // ends at 18:00, as the booking starts
  assert.equal(e.check('2027-03-16T17:30', { now: NOW, bookings, duration: 60 }).reason, 'booked')
})

test('a shorter duration can use a piece of a window that is too short for the config length', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['09:00-10:30'] }, breaks: { mon: ['10:05-10:10'] } })
  assert.deepEqual(e.config.hours.mon.map((w) => w.time), ['09:00-10:05', '10:10-10:30'])
  assert.deepEqual(hhmm(e.slots('2027-03-15', '2027-03-16', { now: NOW, as: 'local' })), ['09:00', '09:30'])
  assert.deepEqual(hhmm(e.slots('2027-03-15', '2027-03-16', { now: NOW, as: 'local', duration: 20 })), ['09:00', '09:30', '10:10'])
  assert.equal(e.check('2027-03-15T10:10', { now: NOW }).reason, 'outside-hours')
  assert.equal(e.check('2027-03-15T10:10', { now: NOW, duration: 20 }).ok, true)
  assert.deepEqual(e.hoursOn('2027-03-15').breaks, [{ from: '10:05', to: '10:10' }])
})

test('count, next and verify take duration; verify takes it from the request too', () => {
  const e = coach()
  assert.equal(e.count(...DAY, { now: NOW, duration: 90 }), 7)
  assert.equal(e.next('2027-03-16T07:00', { now: NOW, duration: 90, as: 'local' }).start, '2027-03-16T08:30:00')
  const version = e.version
  assert.equal(e.verify({ start: '2027-03-16T09:00', version }, { now: NOW }).ok, true)
  assert.equal(e.verify({ start: '2027-03-16T09:00', duration: 90, version }, { now: NOW }).reason, 'outside-hours')
  assert.equal(e.verify({ start: '2027-03-16T09:00', version }, { now: NOW, duration: 90 }).reason, 'outside-hours')
  assert.equal(e.verify({ start: '2027-03-16T08:30', end: '2027-03-16T10:00', duration: 90, version }, { now: NOW }).ok, true)
  assert.equal(e.verify({ start: '2027-03-16T08:30', end: '2027-03-16T09:00', duration: 90, version }, { now: NOW }).reason, 'mismatch')
})

test('duration with capacity: places are counted over the longer slot', () => {
  const e = coach({ capacity: 3 })
  const bookings = [
    { start: '2027-03-16T17:00', end: '2027-03-16T17:30', seats: 2 },
    { start: '2027-03-16T18:00', end: '2027-03-16T18:30', seats: 3 },
  ]
  const slots = e.slots(...DAY, { now: NOW, bookings, duration: 60, includeTaken: true, as: 'local' }).filter((s) => s.start >= '2027-03-16T17')
  assert.deepEqual(slots.map((s) => [s.start.slice(11, 16), s.remaining, s.taken ?? false]), [
    ['17:00', 1, false], ['17:30', 0, true], ['18:00', 0, true], ['18:30', 3, false], ['19:00', 3, false],
  ])
})

test('a duration across a daylight-saving change is that many real minutes', () => {
  // New York springs forward at 02:00 on 14 March 2027: 01:30 + 60 minutes is 03:30 on the clock.
  const e = createSlotEngine({ tz: 'America/New_York', step: 30, hours: { daily: ['00:00-06:00'] } })
  const r = e.check('2027-03-14T01:30', { now: NOW, duration: 60 })
  assert.equal(r.ok, true)
  assert.equal(r.end - r.start, 60 * 60_000)
  // slots() and check() agree on every start that month, for several lengths
  for (const duration of [30, 60, 90, 150]) {
    const slots = e.slots('2027-03-01', '2027-04-01', { now: NOW, duration })
    for (const s of slots) assert.equal(e.check(s.start, { now: NOW, duration }).ok, true)
    assert.equal(e.count('2027-03-01', '2027-04-01', { now: NOW, duration }), slots.length)
  }
})

test('random schedules, lengths and bookings match a minute-by-minute reference', () => {
  let seed = 7
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n)
  const T0 = Date.parse('2027-03-15T00:00:00Z') // a Monday
  for (let round = 0; round < 60; round++) {
    const step = [5, 10, 15, 20, 30][rand(5)]
    const open = 6 * 60 + rand(4) * 30, close = open + 120 + rand(8) * 30
    const bs = open + 30 + rand(60), be = bs + 5 + rand(40)
    const capacity = 1 + rand(3)
    const e = createSlotEngine({ tz: 'UTC', step, capacity, hours: { mon: [`${clock(open)}-${clock(close)}`] }, breaks: { mon: [`${clock(bs)}-${clock(Math.min(be, close))}`] } })
    const bookings = Array.from({ length: rand(8) }, () => {
      const s = open + rand(close - open)
      return { start: T0 + s * 60_000, end: T0 + (s + 5 + rand(90)) * 60_000, seats: 1 + rand(2) }
    })
    const duration = 5 + rand(24) * 5
    // The reference: the open pieces, every grid start inside one, places counted minute by minute.
    const pieces = [[open, Math.min(bs, close)], [Math.min(be, close), close]].filter(([s, e2]) => e2 > s)
    const want = []
    for (const [ps, pe] of pieces) {
      for (let m = ps; m + duration <= pe; m += step) {
        let most = 0
        for (let t = m; t < m + duration; t++) {
          const at = T0 + t * 60_000
          most = Math.max(most, bookings.reduce((n, b) => n + (b.start <= at && at < b.end ? b.seats : 0), 0))
        }
        if (most < capacity) want.push(T0 + m * 60_000)
      }
    }
    const got = e.slots('2027-03-15', '2027-03-16', { now: NOW, bookings, duration, as: 'epoch' }).map((s) => s.start)
    assert.deepEqual(got, want, `round ${round}: step ${step}, duration ${duration}`)
  }
})

const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
