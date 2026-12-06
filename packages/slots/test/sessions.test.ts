// Sessions: shows, classes and events at set times. One slot each, next to (or instead of) weekly hours.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, validateConfig } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = '2027-04-01T09:00'
const problems = (config) => validateConfig(config).issues.map((i) => `${i.path}: ${i.message}`)
const hhmm = (d) => d.format('HH:mm')
const brief = (slots) => slots.map((s) => [s.start, s.session ?? s.label, s.taken ?? false])

// A cinema with two screens. Screen 2 is smaller and has no recliners. 9 April 2027 is a Friday.
const SCREEN_1 = { standard: 150, recliner: 24 }
const cinema = (extra = {}) => createSlotEngine({
  tz: 'Asia/Kolkata',
  minNotice: 'PT30M',
  sessions: [
    { id: 's1-0930', start: '2027-04-09T09:30', duration: 195, label: 'Space Saga', capacity: SCREEN_1 },
    { id: 's2-1000', start: '2027-04-09T10:00', duration: 135, label: 'Comedy', capacity: { standard: 80 } },
    { id: 's1-1300', start: '2027-04-09T13:00', duration: 135, label: 'Comedy', capacity: SCREEN_1 },
    { id: 's2-1300', start: '2027-04-09T13:00', duration: 135, label: 'Comedy', capacity: { standard: 80 } },
  ],
  ...extra,
})

test('sessions alone: one slot each, in time order, with their id, label and capacity', () => {
  const e = cinema()
  const slots = e.slots('2027-04-09', '2027-04-10', { now: NOW, as: hhmm })
  assert.deepEqual(slots.map((s) => [s.start, s.end, s.label, s.session]), [
    ['09:30', '12:45', 'Space Saga', 's1-0930'],
    ['10:00', '12:15', 'Comedy', 's2-1000'],
    ['13:00', '15:15', 'Comedy', 's1-1300'],
    ['13:00', '15:15', 'Comedy', 's2-1300'],
  ])
  assert.deepEqual(slots[0].remaining, SCREEN_1)
  assert.equal(e.count('2027-04-01', '2027-05-01', { now: NOW }), 4)
  assert.equal(e.next('2027-04-09T10:30', { now: NOW, as: hhmm }).session, 's1-1300')
  assert.equal(e.check('2027-04-09T13:05', { now: NOW }).reason, 'off-grid')     // a session day, not a session start
  assert.equal(e.check('2027-04-10T13:00', { now: NOW }).reason, 'closed')
})

test('bookings that name a session count in that session only', () => {
  const e = cinema()
  const sold = [
    { session: 's1-1300', type: 'recliner', seats: 24 },
    { session: 's1-1300', type: 'standard', seats: 148 },
    { session: 's2-1300', seats: 80 },                     // no type: takes from every type
  ]
  const slots = e.slots('2027-04-09', '2027-04-10', { now: NOW, bookings: sold, as: hhmm, includeTaken: true })
  assert.deepEqual(slots.map((s) => [s.session, s.remaining, s.taken ?? false]), [
    ['s1-0930', SCREEN_1, false],
    ['s2-1000', { standard: 80 }, false],
    ['s1-1300', { standard: 2, recliner: 0 }, false],
    ['s2-1300', { standard: 0 }, true],
  ])
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, bookings: sold, type: 'recliner' }).reason, 'booked')
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, bookings: sold, type: 'standard', seats: 3 }).reason, 'booked')
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, bookings: sold, type: 'standard', seats: 2 }).session, 's1-1300')
})

test('several sessions at one time: check() takes the first that fits, or the one named', () => {
  const e = cinema()
  const full1 = [{ session: 's1-1300', seats: 174 }]
  assert.equal(e.check('2027-04-09T13:00', { now: NOW }).session, 's1-1300')
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, bookings: full1 }).session, 's2-1300')
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, bookings: full1, session: 's1-1300' }).reason, 'booked')
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, session: 's2-1300', type: 'recliner' }).reason, 'invalid')
  assert.equal(e.check('2027-04-09T13:00', { now: NOW, session: 'nope' }).reason, 'invalid')
  assert.equal(e.check('2027-04-09T14:00', { now: NOW, session: 's1-1300' }).reason, 'invalid')
  const r = e.check('2027-04-09T13:00', { now: NOW, type: 'recliner' })
  assert.deepEqual([r.ok, r.session, r.duration, r.label], [true, 's1-1300', 135, 'Comedy'])
  // verify() takes the session from the request
  const v = { start: '2027-04-09T13:00', session: 's2-1300', version: e.version }
  assert.equal(e.verify(v, { now: NOW }).session, 's2-1300')
  assert.equal(e.verify({ ...v, end: '2027-04-09T15:15' }, { now: NOW }).ok, true)
  assert.equal(e.verify({ ...v, end: '2027-04-09T15:00' }, { now: NOW }).reason, 'mismatch')
})

test('bookings with times block every session and slot they overlap', () => {
  const e = cinema()
  const closedForCleaning = [{ start: '2027-04-09T12:00', end: '2027-04-09T13:30', seats: 999 }]
  assert.deepEqual(brief(e.slots('2027-04-09', '2027-04-10', { now: NOW, bookings: closedForCleaning, as: hhmm })), [])
  const blocked = cinema({ blocked: [{ start: '2027-04-09T09:00', end: '2027-04-09T10:00' }] })
  assert.deepEqual(blocked.slots('2027-04-09', '2027-04-10', { now: NOW, as: hhmm }).map((s) => s.session), ['s2-1000', 's1-1300', 's2-1300']) // 10:00 starts as the block ends
  assert.equal(blocked.check('2027-04-09T09:30', { now: NOW }).reason, 'blocked')
})

test('sessions next to weekly hours: in time order, and breaks don\'t cut them', () => {
  const e = createSlotEngine({
    tz: 'Europe/London', duration: 60,
    hours: { 'mon-fri': ['09:00-12:00', '13:00-15:00'] },
    breaks: { daily: ['10:00-10:30'] },
    sessions: [
      { start: '2027-04-09T10:00', duration: 45, label: 'Talk' },             // in the break
      { start: '2027-04-09T12:00', duration: 60, label: 'Lunch workshop' },   // between windows
      { start: '2027-04-10T11:00', duration: 90, label: 'Saturday class' },   // a day without hours
    ],
  })
  assert.deepEqual(brief(e.slots('2027-04-09', '2027-04-11', { now: NOW, as: hhmm })), [
    ['09:00', null, false], ['10:00', 'Talk', false], ['10:30', null, false],                            // 11:30 would run into 12:00
    ['12:00', 'Lunch workshop', false], ['13:00', null, false], ['14:00', null, false],
    ['11:00', 'Saturday class', false],
  ])
  assert.equal(e.check('2027-04-09T10:00', { now: NOW }).label, 'Talk')
  assert.equal(e.check('2027-04-10T11:00', { now: NOW }).ok, true)
  // a booking by time takes a session and a slot alike
  const bookings = [{ start: '2027-04-09T11:30', end: '2027-04-09T12:15' }]
  assert.deepEqual(brief(e.slots('2027-04-09', '2027-04-10', { now: NOW, bookings, as: hhmm })).map(([t]) => t), ['09:00', '10:00', '10:30', '13:00', '14:00'])
  assert.deepEqual(e.hoursOn('2027-04-10'), {
    date: '2027-04-10', period: null, closed: false, open: [], breaks: [],
    sessions: [{ from: '11:00', to: '12:30', duration: 90, label: 'Saturday class' }],
  })
  assert.equal(e.hoursOn('2027-04-11').sessions, undefined)
})

test('a holiday or a closed date closes its sessions; other dates don\'t', () => {
  const e = cinema({ holidays: ['2027-04-09'] })
  assert.equal(e.count('2027-04-01', '2027-05-01', { now: NOW }), 0)
  assert.equal(e.check('2027-04-09T13:00', { now: NOW }).reason, 'closed')
  assert.equal(e.config.sessions.length, 4)                                       // still in the config
  assert.equal(cinema({ dates: { '2027-04-09': [] } }).count('2027-04-01', '2027-05-01', { now: NOW }), 0)
  assert.equal(cinema({ hours: {}, duration: 30, dates: { '2027-04-09': ['20:00-22:00'] } }).count('2027-04-09', '2027-04-10', { now: NOW }), 8)
})

test('minNotice, maxAdvance, seats and limit apply as to any slot', () => {
  const e = cinema({ maxAdvance: 'P7D' })
  assert.equal(e.check('2027-04-09T09:30', { now: '2027-04-09T09:10' }).reason, 'too-soon')
  assert.equal(e.check('2027-04-09T09:30', { now: '2027-04-01T09:00' }).reason, 'too-far')
  assert.equal(e.slots('2027-04-09', '2027-04-10', { now: '2027-04-09T09:10' }).length, 3)
  assert.equal(e.slots('2027-04-09', { now: '2027-04-05T00:00', limit: 2, as: hhmm }).map((s) => s.session).join(), 's1-0930,s2-1000')
  assert.equal(e.count('2027-04-09', '2027-04-10', { now: '2027-04-05T00:00', seats: 100 }), 2) // screen 2 has only 80
})

test('one place per session without capacity, and a booking by id or by time takes it', () => {
  const e = createSlotEngine({ tz: 'UTC', sessions: [{ id: 'a', start: '2027-04-09T10:00', duration: 60 }, { id: 'b', start: '2027-04-09T10:00', duration: 60 }] })
  assert.equal(e.slots('2027-04-09', '2027-04-10', { now: NOW })[0].remaining, undefined)
  assert.equal(e.check('2027-04-09T10:00', { now: NOW, bookings: [{ session: 'a' }] }).session, 'b')
  assert.equal(e.check('2027-04-09T10:00', { now: NOW, bookings: [{ session: 'a' }, { session: 'b' }] }).reason, 'booked')
  assert.equal(e.check('2027-04-09T10:00', { now: NOW, bookings: [['2027-04-09T10:30', '2027-04-09T11:00']] }).reason, 'booked')
  assert.equal(e.check('2027-04-09T10:00', { now: NOW, seats: 2 }).reason, 'booked')
})

test('the normalised config: local times with their offset, and the same version when read back', () => {
  const e = cinema()
  assert.deepEqual(e.config.sessions[2], { start: '2027-04-09T13:00+05:30', duration: 135, label: 'Comedy', id: 's1-1300', capacity: SCREEN_1 })
  assert.equal(createSlotEngine(e.config).version, e.version)
  // the second 01:30 of a night the clocks go back keeps its offset
  const ny = createSlotEngine({ tz: 'America/New_York', sessions: [{ start: '2027-11-07T01:30-05:00', duration: 30 }] })
  assert.equal(ny.config.sessions[0].start, '2027-11-07T01:30-05:00')
  assert.equal(new Date(ny.slots('2027-11-07', '2027-11-08', { now: NOW })[0].start.valueOf()).toISOString(), '2027-11-07T06:30:00.000Z')
  assert.equal(createSlotEngine(ny.config).version, ny.version)
  // a config without sessions has no sessions key, so its version doesn't change
  assert.equal('sessions' in createSlotEngine({ tz: 'UTC', duration: 30, hours: {} }).config, false)
})

test('config problems in sessions, with their paths', () => {
  assert.deepEqual(problems({ tz: 'UTC', sessions: [
    { start: '2027-02-30T10:00', duration: 60 },
    { start: '2027-04-09T10:00' },
    { start: '2027-04-09T10:00', duration: 60, id: 'a', label: 5 },
    { start: '2027-04-09T11:00', duration: 'soon', id: 'a', colour: 'red' },
    { duration: 60, capacity: 0 },
    'tonight',
  ] }), [
    'sessions[1].duration: is required: set it on the session, or as duration at the top of the config',
    'sessions[2].label: must be a string, got 5',
    'sessions[3].colour: unknown key. Allowed: id, start, duration, label, capacity, salesOpen',
    'sessions[3].duration: must be a whole number of minutes (at least 1), an ISO duration like "PT30M", or { minutes: 30 }; got "soon"',
    'sessions[3].id: "a" is also the id of sessions[2]',
    'sessions[4].start: is required, such as "2027-04-09T19:15"',
    'sessions[4].capacity: must be a whole number from 1, or places per type like { standard: 150, vip: 20 }; got 0',
    'sessions[5]: must be { start, duration, label?, id?, capacity? }, got "tonight"',
    'sessions[0].start: must be a time in UTC, such as "2027-04-09T19:15", got "2027-02-30T10:00"',
  ])
  assert.deepEqual(problems({ tz: 'UTC', sessions: {} }), ['hours: is required, such as { "mon-fri": ["09:00-17:00"] }', 'sessions: must be a list like [{ start: "2027-04-09T19:15", duration: 165 }]'])
  assert.deepEqual(problems({ tz: 'UTC' }), ['hours: is required, such as { "mon-fri": ["09:00-17:00"] }'])
  assert.deepEqual(problems({ tz: 'UTC', duration: 30, sessions: [{ start: '2027-04-09T10:00' }] }), [])   // the config's duration
})

test('random sessions, hours and bookings match a reference', () => {
  let seed = 5
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n)
  const T0 = Date.parse('2027-03-01T00:00:00Z') // a Monday
  const M = 60_000
  for (let round = 0; round < 40; round++) {
    const capacity = 1 + rand(3)
    const sessions = Array.from({ length: 1 + rand(8) }, (_, i) => {
      const s = rand(7 * 96) * 15                                    // any quarter hour of the week
      return { id: `x${i}`, startMs: T0 + s * M, duration: 15 * (1 + rand(12)) }
    })
    const e = createSlotEngine({
      tz: 'UTC', duration: 30, capacity,
      hours: { 'mon-fri': ['09:00-12:00'] },
      sessions: sessions.map((x) => ({ id: x.id, start: x.startMs, duration: x.duration })),
    })
    const bookings = Array.from({ length: rand(12) }, () => {
      if (rand(3) === 0) return { session: `x${rand(sessions.length)}`, seats: 1 + rand(2) }
      const s = rand(7 * 1440)
      return { start: T0 + s * M, end: T0 + (s + 5 + rand(120)) * M }
    })
    const timed = bookings.filter((b) => b.session === undefined)
    const busiest = (s, e2) => {
      let most = 0
      for (let t = s; t < e2; t += M) most = Math.max(most, timed.filter((b) => b.start <= t && t < b.end).length)
      return most
    }
    const want = []
    for (let day = 0; day < 5; day++) {
      for (let m = 540; m + 30 <= 720; m += 30) {
        const s = T0 + (day * 1440 + m) * M
        if (busiest(s, s + 30 * M) < capacity) want.push([s, null])
      }
    }
    for (const x of sessions) {
      const held = bookings.filter((b) => b.session === x.id).reduce((n, b) => n + b.seats, 0)
      if (busiest(x.startMs, x.startMs + x.duration * M) + held < capacity) want.push([x.startMs, x.id])
    }
    // in time order; at the same time, sessions before window slots, then in config order
    want.sort((a, b) => a[0] - b[0] || (a[1] === null) - (b[1] === null) || (a[1] ?? '').localeCompare(b[1] ?? '', 'en', { numeric: true }))
    const got = e.slots(T0, T0 + 7 * 86_400_000, { now: 0, bookings, as: 'epoch' }).map((s) => [s.start, s.session ?? null])
    assert.deepEqual(got, want, `round ${round}`)
    for (const [s, id] of got) assert.equal(e.check(s, { now: 0, bookings, ...(id ? { session: id } : {}) }).ok, true, `round ${round}: check ${s} ${id}`)
  }
})
