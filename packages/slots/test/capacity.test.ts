// Capacity: slots that hold more than one booking, as a number or as places per ticket type.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { createSlotEngine, validateConfig } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = Date.parse('2027-03-01T00:00:00Z')
const problems = (config) => validateConfig(config).issues.map((i) => `${i.path}: ${i.message}`)
const times = (slots) => slots.map((s) => s.start)

// A yoga class: 12 places, Mon/Wed/Fri 07:00 and 18:00-20:00, Saturday 09:00. 17 March 2027 is a Wednesday.
const yoga = (extra = {}) => createSlotEngine({
  tz: 'Australia/Sydney',
  duration: 60,
  capacity: 12,
  hours: { 'mon,wed,fri': ['07:00-08:00', '18:00-20:00'], sat: ['09:00-10:00'] },
  ...extra,
})
const at = (start, end, more = {}) => ({ start, end, ...more })
const SEVEN = at('2027-03-17T07:00', '2027-03-17T08:00')
const SIX = at('2027-03-17T18:00', '2027-03-17T19:00')

test('places left per slot, and a full slot is booked', () => {
  const e = yoga()
  const bookings = [...Array(5).fill(SEVEN), ...Array(12).fill(SIX)]
  const slots = e.slots('2027-03-17', '2027-03-18', { now: NOW, bookings, as: 'local', includeTaken: true })
  assert.deepEqual(slots.map((s) => [s.start.slice(11, 16), s.capacity, s.remaining, s.taken ?? false]), [
    ['07:00', 12, 7, false],
    ['18:00', 12, 0, true],
    ['19:00', 12, 12, false],
  ])
  assert.deepEqual(times(e.slots('2027-03-17', '2027-03-18', { now: NOW, bookings, as: 'local' })).map((t) => t.slice(11, 16)), ['07:00', '19:00'])
  assert.equal(e.check('2027-03-17T18:00', { now: NOW, bookings }).reason, 'booked')
  const ok = e.check('2027-03-17T07:00', { now: NOW, bookings })
  assert.equal(ok.ok, true)
  assert.equal(ok.capacity, 12)
  assert.equal(ok.remaining, 7)
  assert.equal(e.count('2027-03-17', '2027-03-18', { now: NOW, bookings }), 2)
  assert.equal(e.next('2027-03-17T18:00', { now: NOW, bookings, as: 'local' }).start, '2027-03-17T19:00:00')
})

test('seats: a booking for several people, and asking for several places', () => {
  const e = yoga()
  const bookings = [{ ...SEVEN, seats: 10 }]
  assert.equal(e.check('2027-03-17T07:00', { now: NOW, bookings }).remaining, 2)
  assert.equal(e.check('2027-03-17T07:00', { now: NOW, bookings, seats: 2 }).ok, true)
  assert.equal(e.check('2027-03-17T07:00', { now: NOW, bookings, seats: 3 }).reason, 'booked')
  assert.equal(e.check('2027-03-17T19:00', { now: NOW, seats: 12 }).ok, true)
  assert.equal(e.check('2027-03-17T19:00', { now: NOW, seats: 13 }).reason, 'booked')
  assert.equal(e.count('2027-03-17', '2027-03-18', { now: NOW, bookings, seats: 3 }), 2) // 18:00 and 19:00
  // A bad seats on a booking skips that booking, like a bad range; a bad seats in a query is a bad setting.
  assert.equal(e.check('2027-03-17T07:00', { now: NOW, bookings: [{ ...SEVEN, seats: 0 }, { ...SEVEN, seats: 1.5 }] }).remaining, 12)
  assert.throws(() => e.check('2027-03-17T07:00', { now: NOW, seats: 0 }), RangeError)
  assert.throws(() => e.slots('2027-03-17', '2027-03-18', { now: NOW, seats: '2' }), RangeError)
})

test('the busiest moment of a slot counts, not the sum of every overlapping booking', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 60, capacity: 3, hours: { daily: ['09:00-10:00'] } })
  // Two bookings in each half of the hour: at most 2 at once.
  const halves = [at('2027-03-17T09:00', '2027-03-17T09:30'), at('2027-03-17T09:00', '2027-03-17T09:30'),
    at('2027-03-17T09:30', '2027-03-17T10:00'), at('2027-03-17T09:30', '2027-03-17T10:00')]
  assert.equal(e.check('2027-03-17T09:00', { now: NOW, bookings: halves }).remaining, 1)
  // Back to back is not overlapping: a booking that ends at 09:00 takes nothing from 09:00.
  assert.equal(e.check('2027-03-17T09:00', { now: NOW, bookings: [at('2027-03-17T08:00', '2027-03-17T09:00', { seats: 3 })] }).remaining, 3)
})

test('places per ticket type', () => {
  const e = createSlotEngine({
    tz: 'Asia/Kolkata',
    hours: {},
    dates: { '2027-04-09': [{ time: '19:00-22:00', duration: 180, label: 'Evening show', capacity: { standard: 150, recliner: 24 } }] },
  })
  const show = '2027-04-09T19:00'
  const b = (type, seats) => ({ start: show, end: '2027-04-09T22:00', type, seats })
  const full = [b('recliner', 24), b('standard', 100)]
  const [slot] = e.slots('2027-04-09', '2027-04-10', { now: NOW, bookings: full })
  assert.deepEqual(slot.capacity, { standard: 150, recliner: 24 })
  assert.deepEqual(slot.remaining, { standard: 50, recliner: 0 })
  assert.equal(e.check(show, { now: NOW, bookings: full, type: 'recliner' }).reason, 'booked')
  assert.equal(e.check(show, { now: NOW, bookings: full, type: 'standard', seats: 50 }).ok, true)
  assert.equal(e.check(show, { now: NOW, bookings: full, type: 'standard', seats: 51 }).reason, 'booked')
  assert.equal(e.check(show, { now: NOW, bookings: full }).ok, true) // no type: any type with room
  assert.equal(e.check(show, { now: NOW, bookings: full, type: 'balcony' }).reason, 'invalid') // a type the show doesn't have
  assert.equal(e.slots('2027-04-09', '2027-04-10', { now: NOW, bookings: full, type: 'recliner' }).length, 0)
  // A booking with no type takes places from every type; one of a type the slot doesn't have takes none.
  const mixed = [{ start: show, end: '2027-04-09T22:00', seats: 4 }, b('balcony', 9)]
  assert.deepEqual(e.check(show, { now: NOW, bookings: mixed }).remaining, { standard: 146, recliner: 20 })
  // A type with 0 places is listed but never fits.
  const zero = createSlotEngine({ tz: 'UTC', duration: 60, capacity: { adult: 2, child: 0 }, hours: { daily: ['09:00-10:00'] } })
  assert.equal(zero.check('2027-03-17T09:00', { now: NOW, type: 'child' }).reason, 'booked')
  assert.equal(zero.check('2027-03-17T09:00', { now: NOW, type: 'adult' }).ok, true)
})

test('capacity per window, per period and on special dates', () => {
  const e = createSlotEngine({
    tz: 'Europe/London',
    duration: 60,
    capacity: 10,
    hours: { sat: ['09:00-11:00', { time: '14:00-17:00', duration: 180, capacity: 30, label: 'Workshop' }] },
    periods: [{ from: '2027-07-01', until: '2027-08-31', capacity: 20, hours: { sat: ['09:00-11:00'] } }],
    dates: { '2027-03-27': ['10:00-11:00'] },
  })
  const cap = (t) => e.check(t, { now: NOW }).capacity
  assert.equal(cap('2027-03-20T09:00'), 10)
  assert.equal(cap('2027-03-20T14:00'), 30)
  assert.equal(cap('2027-07-03T09:00'), 20)
  assert.equal(cap('2027-03-27T10:00'), 10) // a special date takes the config's capacity
  assert.deepEqual(e.hoursOn('2027-03-20').open.map((w) => w.capacity), [10, 30])
})

test('configs without capacity keep their 0.1 version, and capacity round-trips through config', () => {
  const clinic = JSON.parse(readFileSync(new URL('../examples/clinic.config.json', import.meta.url), 'utf8'))
  const simple = {
    tz: 'Asia/Kolkata', duration: 30,
    hours: { 'mon-fri': ['09:00-13:00', '14:00-17:00'], sat: ['10:00-12:00'] },
    dates: { '2026-12-25': [], '2026-12-24': ['09:00-11:00'] },
    blocked: [{ start: '2026-12-09T15:00', end: '2026-12-09T16:00' }],
  }
  // Versions from @neramjs/slots 0.1.0.
  assert.equal(createSlotEngine(clinic).version, 'thjke3')
  assert.equal(createSlotEngine(simple).version, '7x9pel')
  assert.equal(createSlotEngine({ ...simple, capacity: 1 }).version, '7x9pel')
  assert.equal('capacity' in createSlotEngine(simple).config.hours.mon[0], false)
  assert.equal(createSlotEngine(simple).slots('2026-12-08', '2026-12-09', { now: Date.parse('2026-12-01') })[0].remaining, undefined)

  const withCap = createSlotEngine({ ...simple, capacity: { adult: 8, child: 4 } })
  assert.notEqual(withCap.version, '7x9pel')
  assert.deepEqual(withCap.config.hours.mon[0].capacity, { adult: 8, child: 4 })
  const again = createSlotEngine(withCap.config)
  assert.equal(again.version, withCap.version)
})

test('without capacity, asking for more than one place is booked, and slots look as in 0.1', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 30, hours: { daily: ['09:00-10:00'] } })
  assert.equal(e.check('2027-03-17T09:00', { now: NOW }).ok, true)
  assert.equal(e.check('2027-03-17T09:00', { now: NOW }).remaining, undefined)
  assert.equal(e.check('2027-03-17T09:00', { now: NOW, seats: 2 }).reason, 'booked')
  assert.deepEqual(Object.keys(e.slots('2027-03-17', '2027-03-18', { now: NOW })[0]), ['start', 'end', 'label'])
})

test('verify takes seats and type from the request', () => {
  const e = createSlotEngine({ tz: 'UTC', duration: 60, capacity: { standard: 3, vip: 1 }, hours: { daily: ['09:00-10:00'] } })
  const bookings = [{ start: '2027-03-17T09:00', end: '2027-03-17T10:00', type: 'vip' }]
  const req = { start: '2027-03-17T09:00', version: e.version }
  assert.equal(e.verify({ ...req, type: 'vip' }, { now: NOW, bookings }).reason, 'booked')
  assert.equal(e.verify({ ...req, type: 'standard', seats: 3 }, { now: NOW, bookings }).ok, true)
  assert.equal(e.verify({ ...req, type: 'standard', seats: 4 }, { now: NOW, bookings }).reason, 'booked')
})

test('capacity across a daylight-saving change', () => {
  // New York springs forward on 14 March 2027: 02:00 becomes 03:00.
  const e = createSlotEngine({ tz: 'America/New_York', duration: 60, capacity: 2, hours: { daily: ['00:00-05:00'] } })
  const day = e.slots('2027-03-14', '2027-03-15', { now: NOW, as: 'local' })
  assert.deepEqual(times(day).map((t) => t.slice(11, 16)), ['00:00', '01:00', '03:00', '04:00'])
  const bookings = [{ start: '2027-03-14T01:00', end: '2027-03-14T03:00', seats: 2 }] // 01:00 to 03:00 is one real hour
  assert.deepEqual(times(e.slots('2027-03-14', '2027-03-15', { now: NOW, bookings, as: 'local' })).map((t) => t.slice(11, 16)), ['00:00', '03:00', '04:00'])
})

test('capacity problems are reported with their paths', () => {
  const base = { tz: 'UTC', duration: 30, hours: { daily: ['09:00-10:00'] } }
  assert.deepEqual(problems({ ...base, capacity: 0 }), ['capacity: must be a whole number from 1, or places per type like { standard: 150, vip: 20 }; got 0'])
  assert.deepEqual(problems({ ...base, capacity: 2.5 }), ['capacity: must be a whole number from 1, or places per type like { standard: 150, vip: 20 }; got 2.5'])
  assert.deepEqual(problems({ ...base, capacity: {} }), ['capacity: needs at least one type with places, such as { standard: 150 }'])
  assert.deepEqual(problems({ ...base, capacity: { a: 0, b: 0 } }), ['capacity: needs at least one type with places, such as { standard: 150 }'])
  assert.deepEqual(problems({ ...base, capacity: { a: -1 } }), ['capacity.a: must be a whole number from 0, got -1'])
  assert.deepEqual(problems({ ...base, hours: { daily: [{ time: '09:00-10:00', capacity: 'ten' }] } }),
    ['hours.daily[0].capacity: must be a whole number from 1, or places per type like { standard: 150, vip: 20 }; got "ten"'])
  assert.deepEqual(problems({ ...base, periods: [{ from: '2027-01-01', capacity: -2, hours: { daily: ['09:00-10:00'] } }] }),
    ['periods[0].capacity: must be a whole number from 1, or places per type like { standard: 150, vip: 20 }; got -2'])
  assert.deepEqual(problems({ ...base, capcity: 5 }), ['capcity: unknown key: did you mean "capacity"?'])
})

test('places left match a minute-by-minute count, for random bookings', () => {
  // A fixed pseudo-random sequence, so a failure can be repeated.
  let seed = 42
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n }
  const types = ['a', 'b', 'c']
  for (let round = 0; round < 40; round++) {
    const typed = round % 2 === 1
    const capacity = typed ? { a: 1 + rand(5), b: rand(4), c: 1 + rand(3) } : 2 + rand(7) // 1 would be the 0.1 behaviour, with no `remaining`
    const step = [15, 20, 30][rand(3)]
    const e = createSlotEngine({ tz: 'Europe/London', duration: step, capacity, hours: { daily: ['08:00-12:00'] } })
    const dayStart = Date.parse('2027-03-17T08:00:00Z') // London is on GMT in mid-March
    const bookings = Array.from({ length: 30 }, () => {
      const s = dayStart + rand(240) * 60_000
      return { start: s, end: s + (1 + rand(90)) * 60_000, seats: 1 + rand(3), ...(typed && rand(4) ? { type: types[rand(3)] } : {}) }
    })
    const used = (type, minute) => bookings
      .filter((b) => b.start <= minute && minute < b.end && (type === null || b.type === undefined || b.type === type))
      .reduce((n, b) => n + b.seats, 0)
    const peakOf = (type, s, e2) => {
      let most = 0
      for (let m = s; m < e2; m += 60_000) most = Math.max(most, used(type, m))
      return most
    }
    for (const slot of e.slots('2027-03-17', '2027-03-18', { now: NOW, bookings, includeTaken: true, as: 'epoch' })) {
      if (typed) {
        const want = Object.fromEntries(Object.entries(capacity).map(([t, n]) => [t, Math.max(0, n - peakOf(t, slot.start, slot.end))]))
        assert.deepEqual(slot.remaining, want, `round ${round}, slot ${new Date(slot.start).toISOString()}`)
        assert.equal(!!slot.taken, !Object.values(want).some((n) => n >= 1))
      } else {
        const want = Math.max(0, capacity - peakOf(null, slot.start, slot.end))
        assert.equal(slot.remaining, want, `round ${round}, slot ${new Date(slot.start).toISOString()}`)
        assert.equal(!!slot.taken, want < 1)
      }
    }
  }
})

test('prepared bookings give the same answers in any query order', () => {
  let seed = 3
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n)
  const T0 = Date.parse('2027-03-01T00:00:00Z'), M = 60_000
  const e = createSlotEngine({ tz: 'UTC', duration: 30, step: 10, capacity: { a: 3, b: 2 }, hours: { daily: ['08:00-20:00'] } })
  const raw = Array.from({ length: 400 }, () => {
    const s = T0 + rand(30 * 1440) * M
    return { start: s, end: s + (5 + rand(120)) * M, seats: 1 + rand(2), type: ['a', 'b', undefined][rand(3)] }
  })
  const prepared = e.prepare(raw)
  for (let i = 0; i < 2000; i++) {
    const t = T0 + (rand(30) * 1440 + 480 + rand(72) * 10) * M
    const opts = { now: NOW, seats: 1 + rand(2), type: ['a', 'b', undefined][rand(3)] }
    assert.deepEqual(e.check(t, { ...opts, bookings: prepared }), e.check(t, { ...opts, bookings: raw }), `query ${i}`)
  }
  const day = (d) => [T0 + d * 86_400_000, T0 + (d + 1) * 86_400_000]
  for (const d of [20, 3, 29, 0, 15, 14]) {
    assert.deepEqual(e.slots(...day(d), { now: NOW, bookings: prepared, includeTaken: true, as: 'epoch' }),
      e.slots(...day(d), { now: NOW, bookings: raw, includeTaken: true, as: 'epoch' }), `day ${d}`)
  }
})
