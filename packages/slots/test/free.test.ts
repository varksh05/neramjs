// freeTime(): free time as ranges, ignoring the slot grid.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, freeTime } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = '2027-03-01T00:00'
const hhmm = (d) => d.format('HH:mm')
const spans = (list) => list.map((r) => `${r.start}-${r.end}`)

test('opening hours minus breaks, bookings and blocked ranges, merged where they touch', () => {
  const shop = createSlotEngine({
    tz: 'Asia/Kolkata', duration: 30,
    hours: { 'mon-fri': ['09:00-13:00', '13:00-14:00', '15:00-18:00'] },
    breaks: { daily: ['11:00-11:15'] },
    blocked: [{ start: '2027-03-15T16:00', end: '2027-03-15T16:20' }],
  })
  const bookings = [{ start: '2027-03-15T09:30', end: '2027-03-15T10:10' }, ['2027-03-15T17:50', '2027-03-15T19:00']]
  assert.deepEqual(spans(freeTime(shop, '2027-03-15', '2027-03-16', { now: NOW, bookings, as: hhmm })),
    ['09:00-09:30', '10:10-11:00', '11:15-14:00', '15:00-16:00', '16:20-17:50'])
  assert.deepEqual(freeTime(shop, '2027-03-13', '2027-03-15', { now: NOW }), [])        // a weekend
  assert.deepEqual(spans(freeTime(shop, '2027-03-15T10:00', '2027-03-15T12:00', { now: NOW, as: hhmm })), ['10:00-11:00', '11:15-12:00'])
  // free time ignores the grid and the slot length: a 10-minute gap is still free time
  assert.deepEqual(spans(freeTime(shop, '2027-03-15', '2027-03-16', { now: NOW, as: hhmm, bookings: [['2027-03-15T09:00', '2027-03-15T13:50']] }))[0], '13:50-14:00')
})

test('minNotice, maxAdvance and salesOpen', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 60, minNotice: 'PT2H', maxAdvance: 'P1D', hours: { daily: ['09:00-17:00'] } })
  assert.deepEqual(spans(freeTime(e, '2027-03-15', '2027-03-18', { now: '2027-03-15T10:30', as: 'iso' })), [
    '2027-03-15T12:30:00.000Z-2027-03-15T17:00:00.000Z', '2027-03-16T09:00:00.000Z-2027-03-16T10:30:00.000Z',
  ])
  const sale = createSlotEngine({ tz: 'UTC', duration: 60, hours: { daily: [{ time: '09:00-12:00', salesOpen: '2027-03-10T00:00' }, '14:00-15:00'] } })
  assert.deepEqual(spans(freeTime(sale, '2027-03-15', '2027-03-16', { now: NOW, as: hhmm })), ['14:00-15:00'])
  assert.deepEqual(spans(freeTime(sale, '2027-03-15', '2027-03-16', { now: '2027-03-10T00:00', as: hhmm })), ['09:00-12:00', '14:00-15:00'])
})

test('with capacity: free while seats places of the type are left', () => {
  const room = createSlotEngine({ tz: 'UTC', duration: 60, capacity: 3, hours: { daily: ['09:00-13:00'] } })
  const bookings = [
    { start: '2027-03-15T09:00', end: '2027-03-15T11:00', seats: 2 },
    { start: '2027-03-15T10:00', end: '2027-03-15T12:00' },
  ]
  assert.deepEqual(spans(freeTime(room, '2027-03-15', '2027-03-16', { now: NOW, bookings, as: hhmm })), ['09:00-10:00', '11:00-13:00'])
  assert.deepEqual(spans(freeTime(room, '2027-03-15', '2027-03-16', { now: NOW, bookings, seats: 2, as: hhmm })), ['11:00-13:00'])
  assert.deepEqual(spans(freeTime(room, '2027-03-15', '2027-03-16', { now: NOW, bookings, seats: 3, as: hhmm })), ['12:00-13:00'])
  const show = createSlotEngine({ tz: 'UTC', duration: 60, capacity: { standard: 2, vip: 1 }, hours: { daily: ['18:00-21:00'] } })
  const sold = [{ start: '2027-03-15T18:00', end: '2027-03-15T19:00', type: 'vip' }, { start: '2027-03-15T20:00', end: '2027-03-15T21:00', seats: 2 }]
  assert.deepEqual(spans(freeTime(show, '2027-03-15', '2027-03-16', { now: NOW, bookings: sold, type: 'vip', as: hhmm })), ['19:00-20:00'])   // the untyped booking at 20:00 takes the vip place too
  assert.deepEqual(spans(freeTime(show, '2027-03-15', '2027-03-16', { now: NOW, bookings: sold, type: 'standard', as: hhmm })), ['18:00-20:00'])
  assert.deepEqual(spans(freeTime(show, '2027-03-15', '2027-03-16', { now: NOW, bookings: sold, as: hhmm })), ['18:00-20:00'])
  assert.deepEqual(freeTime(show, '2027-03-15', '2027-03-16', { now: NOW, type: 'balcony' }), [])
})

test('overnight windows and sessions', () => {
  const bar = createSlotEngine({ tz: 'Europe/London', duration: 60, hours: { 'fri-sat': ['18:00-02:00'], sun: ['02:00-04:00'] } })
  // Saturday night meets Sunday's own hours at 02:00: one range
  assert.deepEqual(spans(freeTime(bar, '2027-03-12', '2027-03-15', { now: NOW, as: 'local' })), [
    '2027-03-12T18:00:00-2027-03-13T02:00:00', '2027-03-13T18:00:00-2027-03-14T04:00:00',
  ])
  // a range that starts after midnight still sees the window that opened the day before
  assert.deepEqual(spans(freeTime(bar, '2027-03-13T01:00', '2027-03-13T12:00', { now: NOW, as: 'local' })), ['2027-03-13T01:00:00-2027-03-13T02:00:00'])
  const cinema = createSlotEngine({
    tz: 'UTC',
    sessions: [{ id: 'a', start: '2027-03-15T19:00', duration: 120 }, { id: 'b', start: '2027-03-15T20:00', duration: 120 }],
  })
  assert.deepEqual(spans(freeTime(cinema, '2027-03-15', '2027-03-16', { now: NOW, as: hhmm })), ['19:00-22:00'])
  assert.deepEqual(spans(freeTime(cinema, '2027-03-15', '2027-03-16', { now: NOW, bookings: [{ session: 'a' }], as: hhmm })), ['20:00-22:00'])
})

test('daylight saving: a window is as long as the clocks make it', () => {
  const e = createSlotEngine({ tz: 'America/New_York', duration: 60, hours: { sun: ['01:00-04:00'] } })
  const hours = (r) => (r.end - r.start) / 3_600_000
  assert.deepEqual(freeTime(e, '2027-03-14', '2027-03-15', { now: NOW, as: 'epoch' }).map(hours), [2])   // clocks go forward
  assert.deepEqual(freeTime(e, '2027-11-07', '2027-11-08', { now: NOW, as: 'epoch' }).map(hours), [4])   // clocks go back
  assert.deepEqual(freeTime(e, '2027-11-14', '2027-11-15', { now: NOW, as: 'epoch' }).map(hours), [3])
})

test('bad arguments', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 60, hours: { daily: ['09:00-10:00'] } })
  assert.throws(() => freeTime({}, '2027-03-15', '2027-03-16'), TypeError)
  assert.throws(() => freeTime(e, '2027-03-15', '2027-03-16', { seats: 0 }), RangeError)
  assert.throws(() => freeTime(e, '2027-03-15', '2027-03-16', { as: 'HH:mm' }), RangeError)
  assert.deepEqual(freeTime(e, 'nope', '2027-03-16', { now: NOW }), [])
  assert.deepEqual(freeTime(e, '2027-03-16', '2027-03-15', { now: NOW }), [])
})

test('random hours, breaks, capacity and bookings match a minute-by-minute reference', () => {
  let seed = 11
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n)
  const T0 = Date.parse('2027-03-01T00:00:00Z') // a Monday
  const M = 60_000
  const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  for (let round = 0; round < 40; round++) {
    const capacity = 1 + rand(3)
    const windows = []
    for (let m = rand(6) * 60; m < 1440 + 300 && windows.length < 3;) {
      const len = 30 + rand(10) * 30
      if (m + len > 1440 + 360 || m >= 1440) break
      windows.push([m, m + len])
      m += len + rand(4) * 60
    }
    if (!windows.length) continue
    const brk = rand(2) ? [windows[0][0] + 15, windows[0][0] + 30] : null
    const e = createSlotEngine({
      tz: 'UTC', duration: 15, capacity,
      hours: { 'mon,wed,thu': windows.map(([s, t]) => `${clock(s % 1440)}-${clock(t % 1440)}`) },
      ...(brk ? { breaks: { mon: [`${clock(brk[0])}-${clock(brk[1])}`] } } : {}),
    })
    const bookings = Array.from({ length: rand(10) }, () => {
      const s = rand(5 * 1440)
      return { start: T0 + s * M, end: T0 + (s + 5 + rand(180)) * M, seats: 1 + rand(2) }
    })
    const seats = 1 + rand(2)
    const open = (t) => {
      const day = Math.floor(t / 1440), m = t % 1440
      return [day, day - 1].some((d) => [0, 2, 3].includes(((d % 7) + 7) % 7) && windows.some(([s, w]) => {
        const mm = m + (day - d) * 1440
        return mm >= s && mm < w && !(d % 7 === 0 && brk && mm >= brk[0] && mm < brk[1])
      }))
    }
    const used = (t) => bookings.filter((b) => b.start <= T0 + t * M && T0 + t * M < b.end).reduce((n, b) => n + (capacity > 1 ? b.seats : 1), 0)
    const free = (t) => open(t) && (capacity > 1 ? capacity - used(t) >= seats : seats === 1 && used(t) === 0)
    const want = []
    for (let t = 0; t < 7 * 1440; t++) {
      if (!free(t)) continue
      const last = want[want.length - 1]
      if (last && last[1] === T0 + t * M) last[1] += M
      else want.push([T0 + t * M, T0 + (t + 1) * M])
    }
    const got = freeTime(e, T0, T0 + 7 * 86_400_000, { now: 0, bookings, seats, as: 'epoch' }).map((r) => [r.start, r.end])
    assert.deepEqual(got, want, `round ${round}`)
  }
})

test('every slot of a year lies inside free time, in four zones', () => {
  for (const tz of ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Kolkata']) {
    const e = createSlotEngine({
      tz, duration: 45, gap: 15,
      hours: { 'mon-fri': ['02:00-05:30', '09:00-13:00', '22:00-02:00'], sat: ['02:30-04:00'] },
      breaks: { daily: ['11:00-11:30'] },
    })
    const bookings = Array.from({ length: 200 }, (_, i) => { const s = Date.UTC(2027, 0, 1) + i * 43 * 3_600_000; return [s, s + 90 * 60_000] })
    const opts = { now: 0, bookings, as: 'epoch' }
    const free = freeTime(e, '2027-01-01', '2028-01-01', opts)
    const slots = e.slots('2027-01-01', '2028-01-01', opts)
    let i = 0
    for (const s of slots) {
      while (i < free.length && free[i].end <= s.start) i++
      assert.ok(i < free.length && free[i].start <= s.start && s.end <= free[i].end, `${tz}: slot ${new Date(s.start).toISOString()} outside free time`)
    }
    for (let k = 1; k < free.length; k++) assert.ok(free[k - 1].end < free[k].start, `${tz}: ranges ${k - 1} and ${k} touch or overlap`)
  }
})

// neramjs 0.5 intervals: an Interval has start and end, so it is a booking as it is, and free ranges become
// intervals with neram.interval(start, end).
test('neramjs intervals work as bookings and as free time', async () => {
  const { neram } = await import('neramjs')
  if (typeof neram.interval !== 'function') return // neramjs before 0.5
  const shop = createSlotEngine({ tz: 'Asia/Kolkata', duration: 30, hours: { 'mon-fri': ['09:00-12:00'] } })
  const booking = neram.interval(neram.tz('2027-03-15 10:00', 'Asia/Kolkata'), 'PT1H')
  const now = Date.parse('2027-03-01T00:00:00Z')
  assert.deepEqual(
    shop.slots('2027-03-15', '2027-03-16', { bookings: [booking], as: 'local', now }).map((s) => s.start.slice(11, 16)),
    ['09:00', '09:30', '11:00', '11:30'],
  )
  const free = freeTime(shop, '2027-03-15', '2027-03-16', { bookings: [booking], now }).map((r) => neram.interval(r.start, r.end))
  assert.deepEqual(free.map((i) => i.format('HH:mm')), ['09:00 – 10:00', '11:00 – 12:00'])
  assert.ok(free[0].abutsEnd(booking))
})
