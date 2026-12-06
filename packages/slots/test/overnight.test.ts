// Overnight windows: a window that ends before it starts runs into the next day, and belongs to the day it opens.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, validateConfig } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = Date.parse('2026-12-01T00:00:00Z')
const problems = (config) => validateConfig(config).issues.map((i) => `${i.path}: ${i.message}`)
const local = (slots) => slots.map((s) => `${s.start.slice(5, 16)}→${s.end.slice(11, 16)}`)

// A night clinic: 22:00 to 02:00, every night. 15 December 2026 is a Tuesday.
const night = (extra = {}) => createSlotEngine({ tz: 'UTC', duration: 60, hours: { daily: ['22:00-02:00'] }, ...extra })

test('slots after midnight belong to the night before, and come in time order', () => {
  const e = night()
  assert.deepEqual(local(e.slots('2026-12-15', '2026-12-16', { now: NOW, as: 'local' })), [
    '12-15T00:00→01:00', '12-15T01:00→02:00',   // from the window that opened on the 14th
    '12-15T22:00→23:00', '12-15T23:00→00:00',
  ])
  assert.equal(e.count('2026-12-15', '2026-12-22', { now: NOW }), 28)
  assert.equal(e.check('2026-12-16T01:00', { now: NOW }).ok, true)
  assert.equal(e.check('2026-12-16T01:30', { now: NOW }).reason, 'off-grid')
  assert.equal(e.check('2026-12-16T02:00', { now: NOW }).reason, 'outside-hours')
  assert.equal(e.next('2026-12-16T00:30', { now: NOW, as: 'local' }).start, '2026-12-16T01:00:00')
})

test('a slot may run across midnight', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 90, step: 30, hours: { fri: ['21:00-03:00'] } })
  const r = e.check('2026-12-18T23:30', { now: NOW })
  assert.equal(r.ok, true)
  assert.equal(new Date(r.end).toISOString(), '2026-12-19T01:00:00.000Z')
  assert.equal(e.slots('2026-12-18', '2026-12-20', { now: NOW }).length, 10) // 21:00 to 01:30, every 30 minutes
  // a booking across midnight takes every start it overlaps
  const bookings = [{ start: '2026-12-18T23:45', end: '2026-12-19T00:15' }]
  assert.deepEqual(local(e.slots('2026-12-18', '2026-12-20', { now: NOW, bookings, as: 'local' })).map((t) => t.slice(6, 11)),
    ['21:00', '21:30', '22:00', '00:30', '01:00', '01:30'])
})

test('holidays, dates and periods go by the day a window opens', () => {
  const e = night({ holidays: ['2026-12-25'], dates: { '2026-12-31': ['20:00-03:00'] } })
  // The night of the 24th still runs into the morning of the 25th; the night of the 25th is closed.
  assert.equal(e.check('2026-12-25T01:00', { now: NOW }).ok, true)
  assert.equal(e.check('2026-12-25T23:00', { now: NOW }).reason, 'closed')
  assert.equal(e.check('2026-12-26T01:00', { now: NOW }).reason, 'outside-hours')
  // New Year's Eve opens at 20:00 and runs to 03:00 on the 1st.
  assert.equal(e.check('2027-01-01T02:00', { now: NOW }).ok, true)
  assert.equal(e.count('2026-12-31', '2027-01-02', { now: NOW }), 7 + 4)
  const p = night({ periods: [{ from: '2027-01-04', until: '2027-01-10', hours: { daily: ['23:00-05:00'] } }] })
  assert.equal(p.check('2027-01-11T04:00', { now: NOW }).ok, true)   // opened on the 10th, the period's last day
  assert.equal(p.check('2027-01-12T04:00', { now: NOW }).reason, 'outside-hours')
})

test('breaks apply to the part after midnight too', () => {
  const e = night({ duration: 30, breaks: { daily: ['23:30-00:30', '01:00-01:15'] } })
  assert.deepEqual(local(e.slots('2026-12-15T12:00', '2026-12-16T12:00', { now: NOW, as: 'local' })).map((t) => t.slice(6, 11)),
    ['22:00', '22:30', '23:00', '00:30', '01:15'])
  const day = e.hoursOn('2026-12-15')
  assert.deepEqual(day.open.map((w) => [w.from, w.to, w.nextDay ?? false]), [
    ['22:00', '23:30', false], ['00:30', '01:00', true], ['01:15', '02:00', true],
  ])
  assert.deepEqual(day.breaks, [{ from: '23:30', to: '00:30' }, { from: '01:00', to: '01:15' }])
  assert.deepEqual(day.carriedOver.map((w) => [w.from, w.to]), [['00:30', '01:00'], ['01:15', '02:00']])
  assert.equal(createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['09:00-17:00'] } }).hoursOn('2026-12-15').carriedOver, undefined)
})

test('24:00, hours past 24, and the normalised config', () => {
  const a = createSlotEngine({ tz: 'UTC', duration: 60, hours: { mon: ['18:00-24:00', '00:00-02:00'] } })
  assert.deepEqual(a.config.hours.mon.map((w) => w.time), ['00:00-02:00', '18:00-24:00'])
  const b = night()
  assert.deepEqual(b.config.hours.mon.map((w) => w.time), ['22:00-26:00'])
  const c = createSlotEngine({ tz: 'UTC', duration: 60, hours: { daily: ['22:00-26:00'] } })
  assert.equal(c.version, b.version)                       // "22:00-02:00" and "22:00-26:00" are the same window
  assert.equal(createSlotEngine(b.config).version, b.version)
  const d = night({ breaks: { daily: ['23:30-00:00'] } })
  assert.deepEqual(d.config.hours.mon.map((w) => w.time), ['22:00-23:30', '24:00-26:00'])
  assert.equal(createSlotEngine(d.config).version, d.version)
  assert.equal(createSlotEngine({ tz: 'UTC', duration: 60, hours: { mon: ['00:00-24:00'] } }).count('2026-12-14', '2026-12-15', { now: NOW }), 24)
})

test('config problems: same start and end, longer than a day, and running into the next day', () => {
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { mon: ['22:00-22:00'] } }),
    ['hours.mon[0]: "22:00-22:00" starts and ends at the same time: for the whole day, write "00:00-24:00"'])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { mon: ['22:00-47:00'] } }), ['hours.mon[0]: "22:00-47:00" is longer than 24 hours'])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { mon: ['22:00-06:00'], tue: ['05:00-09:00'] } }),
    ["hours.mon: the window that opens at 22:00 runs until 06:00 the next day, past that day's 05:00 opening"])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { sat: ['22:00-06:00'], sun: ['05:00-09:00'] } }),
    ["hours.sat: the window that opens at 22:00 runs until 06:00 the next day, past that day's 05:00 opening"])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { daily: ['09:00-17:00'] }, dates: { '2027-01-01': ['20:00-10:00'] } }),
    ["dates.2027-01-01: the window on 2027-01-01 at 20:00 runs until 10:00 the next day, past that day's 09:00 opening"])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { daily: ['20:00-03:00'] }, dates: { '2027-01-01': ['02:00-05:00'] } }),
    ["dates.2027-01-01: the window the day before at 20:00 runs until 03:00 the next day, past that day's 02:00 opening"])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { daily: ['20:00-03:00'] }, periods: [{ from: '2027-01-04', hours: { daily: ['01:00-05:00'] } }] }),
    ["periods[0]: the window the day before 2027-01-04 at 20:00 runs until 03:00 the next day, past that day's 01:00 opening"])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: {}, periods: [{ from: '2027-01-04', hours: { mon: ['20:00-03:00'], tue: ['01:00-05:00'] } }] }),
    ["periods[0].hours.mon: the window that opens at 20:00 runs until 03:00 the next day, past that day's 01:00 opening"])
  assert.deepEqual(problems({ tz: 'UTC', duration: 60, hours: { daily: ['22:00-06:00'], sun: [] } }), [])
})

test('daylight saving: skipped times are dropped, repeated times give their first pass', () => {
  // New York: 14 March 2027 skips 02:00-03:00; 7 November 2027 repeats 01:00-02:00.
  const e = createSlotEngine({ tz: 'America/New_York', duration: 30, hours: { daily: ['22:00-04:00'] } })
  const spring = e.slots('2027-03-13T12:00', '2027-03-14T12:00', { now: NOW, as: 'local' })
  assert.deepEqual(spring.map((s) => s.start.slice(11, 16)), ['22:00', '22:30', '23:00', '23:30', '00:00', '00:30', '01:00', '01:30', '03:00', '03:30'])
  assert.equal(e.check('2027-03-14T02:30', { now: NOW }).reason, 'invalid')
  const fall = e.slots('2027-11-06T12:00', '2027-11-07T12:00', { now: NOW })
  assert.equal(fall.length, 12)                              // 22:00 to 03:30, every 30 minutes, 01:00 and 01:30 once
  for (const s of fall) assert.equal(e.check(s.start, { now: NOW }).ok, true)
  assert.equal(fall[fall.length - 1].end.valueOf() - fall[0].start.valueOf(), 7 * 3_600_000) // 6 wall hours + the repeated one
})

test('slots() and check() agree on every minute of a year, in four zones', () => {
  for (const tz of ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Kolkata']) {
    const e = createSlotEngine({
      tz, duration: 45, step: 30,
      hours: { 'mon-thu': ['18:00-02:00'], 'fri-sat': ['20:00-04:30'], sun: ['10:00-14:00'] },
      breaks: { daily: ['00:30-01:00'] },
      holidays: ['2027-12-24'],
    })
    const from = Date.parse('2027-01-01T00:00:00Z'), to = Date.parse('2028-01-01T00:00:00Z')
    const listed = new Set(e.slots(from, to, { now: NOW, as: 'epoch' }).map((s) => s.start))
    let agreed = 0
    for (let t = from; t < to; t += 60_000) {
      if (listed.has(t) !== e.isSlot(t, { now: NOW })) assert.fail(`${tz}: ${new Date(t).toISOString()} listed ${listed.has(t)}`)
      agreed++
    }
    assert.equal(agreed, 525_600)
    assert.ok(listed.size > 4000, `${tz}: ${listed.size}`)
  }
})

test('random overnight schedules and bookings match a minute-by-minute reference', () => {
  let seed = 11
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n)
  const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const T0 = Date.parse('2027-03-01T00:00:00Z') // a Monday
  for (let round = 0; round < 40; round++) {
    const step = [10, 15, 30][rand(3)], duration = step * (1 + rand(4))
    const open = 18 * 60 + rand(10) * 30, close = open + 120 + rand(16) * 30   // ends up to 06:30 the next day
    const bs = open + 30 + rand(90), be = bs + 10 + rand(50)
    const e = createSlotEngine({ tz: 'UTC', duration, step, capacity: 2,
      hours: { daily: [`${clock(open)}-${clock(close)}`] }, breaks: { daily: [`${clock(bs)}-${clock(be)}`] } })
    const bookings = Array.from({ length: rand(10) }, () => {
      const s = rand(7 * 1440)
      return { start: T0 + s * 60_000, end: T0 + (s + 5 + rand(120)) * 60_000 }
    })
    const want = []
    for (let day = -1; day < 7; day++) {
      const pieces = [[open, Math.min(bs, close)], [Math.min(be, close), close]].filter(([s, e2]) => e2 > s)
      for (const [ps, pe] of pieces) {
        for (let m = ps; m + duration <= pe; m += step) {
          const start = T0 + (day * 1440 + m) * 60_000
          if (start < T0 || start >= T0 + 7 * 86_400_000) continue
          let most = 0
          for (let t = start; t < start + duration * 60_000; t += 60_000) {
            most = Math.max(most, bookings.filter((b) => b.start <= t && t < b.end).length)
          }
          if (most < 2) want.push(start)
        }
      }
    }
    want.sort((a, b) => a - b)
    const got = e.slots(T0, T0 + 7 * 86_400_000, { now: NOW, bookings, as: 'epoch' }).map((s) => s.start)
    assert.deepEqual(got, want, `round ${round}: ${clock(open)}-${clock(close)}, break ${clock(bs)}-${clock(be)}, ${duration}/${step}`)
  }
})
