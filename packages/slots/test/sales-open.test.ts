// salesOpen: a fixed time when booking opens, at the top of the config, on a window, in periods and on a session.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, validateConfig } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const problems = (config) => validateConfig(config).issues.map((i) => `${i.path}: ${i.message}`)
const hhmm = (d) => d.format('HH:mm')

// A concert, and a support act whose tickets go on sale later. 1 March 2027, 10:00 in Kolkata.
const gig = (extra = {}) => createSlotEngine({
  tz: 'Asia/Kolkata',
  salesOpen: '2027-03-01T10:00',
  capacity: 2000,
  sessions: [
    { id: 'main', start: '2027-05-12T20:00', duration: 180, label: 'Main show' },
    { id: 'late', start: '2027-05-12T23:30', duration: 60, label: 'Late set', salesOpen: '2027-04-01T10:00' },
  ],
  minNotice: 'PT1H',
  ...extra,
})

test('before salesOpen: not-on-sale, left out of slots, count and next; on sale from that minute', () => {
  const e = gig()
  assert.equal(e.check('2027-05-12T20:00', { now: '2027-02-28T09:00' }).reason, 'not-on-sale')
  assert.equal(e.check('2027-05-12T20:00', { now: '2027-03-01T09:59' }).reason, 'not-on-sale')
  assert.equal(e.check('2027-05-12T20:00', { now: '2027-03-01T10:00' }).ok, true)
  assert.equal(e.check('2027-05-12T23:30', { now: '2027-03-15T10:00' }).reason, 'not-on-sale')
  assert.equal(e.check('2027-05-12T23:30', { now: '2027-04-01T10:00' }).ok, true)
  const now = '2027-03-15T10:00'
  assert.deepEqual(e.slots('2027-05-12', '2027-05-14', { now, as: hhmm }).map((s) => s.session), ['main'])
  assert.equal(e.count('2027-05-12', '2027-05-14', { now }), 1)
  assert.equal(e.next('2027-05-12T21:00', { now, as: hhmm }), null)
  assert.equal(e.next('2027-05-12T21:00', { now: '2027-04-02T00:00', as: hhmm }).session, 'late')
  // with includeTaken, marked so a page can say when it goes on sale
  assert.deepEqual(e.slots('2027-05-12', '2027-05-14', { now, as: hhmm, includeTaken: true }).map((s) => [s.session, s.notOnSale ?? false, s.taken ?? false]),
    [['main', false, false], ['late', true, false]])
  const full = [{ session: 'late', seats: 2000 }]
  assert.deepEqual(e.slots('2027-05-12', '2027-05-14', { now, as: hhmm, includeTaken: true, bookings: full })[1], {
    start: '23:30', end: '00:30', label: 'Late set', capacity: 2000, remaining: 0, session: 'late', taken: true, notOnSale: true,
  })
})

test('the order of reasons: too-soon, then not-on-sale, then too-far', () => {
  const e = gig({ maxAdvance: 'P30D' })
  assert.equal(e.check('2027-05-12T20:00', { now: '2027-02-01T00:00' }).reason, 'not-on-sale')    // and too far
  assert.equal(e.check('2027-05-12T20:00', { now: '2027-03-02T00:00' }).reason, 'too-far')
  assert.equal(e.check('2027-05-12T20:00', { now: '2027-05-12T19:30' }).reason, 'too-soon')
  assert.equal(e.verify({ start: '2027-05-12T20:00', version: e.version }, { now: '2027-02-01T00:00' }).reason, 'not-on-sale')
})

test('on windows, at the top and in periods, with the more specific one winning', () => {
  const e = createSlotEngine({
    tz: 'Europe/London', duration: 60,
    salesOpen: '2027-01-01T09:00',
    hours: { 'mon-fri': [{ time: '09:00-11:00', salesOpen: '2027-02-01T09:00' }, '14:00-16:00'] },
    periods: [{ from: '2027-06-01', hours: { daily: ['10:00-12:00'] }, salesOpen: '2027-05-01T09:00' }],
    dates: { '2027-03-20': ['18:00-20:00'] },
  })
  const list = (date, now) => e.slots(date, `${date}T23:59`, { now, as: hhmm }).map((s) => s.start)
  assert.deepEqual(list('2027-03-15', '2026-12-31T00:00'), [])
  assert.deepEqual(list('2027-03-15', '2027-01-15T00:00'), ['14:00', '15:00'])
  assert.deepEqual(list('2027-03-15', '2027-02-01T09:00'), ['09:00', '10:00', '14:00', '15:00'])
  assert.deepEqual(list('2027-03-20', '2027-01-15T00:00'), ['18:00', '19:00'])                    // dates use the top one
  assert.deepEqual(list('2027-06-02', '2027-03-01T00:00'), [])
  assert.deepEqual(list('2027-06-02', '2027-05-01T09:00'), ['10:00', '11:00'])
  assert.equal(e.check('2027-03-15T09:00', { now: '2027-01-15T00:00' }).reason, 'not-on-sale')
  assert.equal(e.check('2027-03-15T14:00', { now: '2027-01-15T00:00' }).ok, true)
  assert.deepEqual(e.hoursOn('2027-03-15').open.map((w) => w.salesOpen), ['2027-02-01T09:00+00:00', '2027-01-01T09:00+00:00'])
})

test('the normalised config keeps salesOpen on each window and session, with its offset, and reads back the same', () => {
  const e = gig()
  assert.equal(e.config.sessions[0].salesOpen, '2027-03-01T10:00+05:30')
  assert.equal(e.config.sessions[1].salesOpen, '2027-04-01T10:00+05:30')
  assert.equal('salesOpen' in e.config, false)
  assert.equal(createSlotEngine(e.config).version, e.version)
  const shop = createSlotEngine({ tz: 'America/New_York', duration: 30, salesOpen: Date.UTC(2027, 0, 4, 14), hours: { mon: ['09:00-10:00'] } })
  assert.equal(shop.config.hours.mon[0].salesOpen, '2027-01-04T09:00-05:00')
  assert.equal(createSlotEngine(shop.config).version, shop.version)
  // configs without salesOpen keep their version
  const plain = { tz: 'UTC', duration: 30, hours: { mon: ['09:00-10:00'] } }
  assert.equal(JSON.stringify(createSlotEngine(plain).config).includes('salesOpen'), false)
})

test('config problems in salesOpen, with their paths', () => {
  assert.deepEqual(problems({
    tz: 'Europe/London', duration: 60,
    salesOpen: 'soon',
    hours: { mon: [{ time: '09:00-10:00', salesOpen: '2027-02-30T10:00' }] },
    periods: [{ from: '2027-06-01', hours: { mon: ['09:00-10:00'] }, salesOpen: '2027-03-28T01:30' }],
    sessions: [{ start: '2027-04-09T19:15', salesOpen: '2027-03-01T10:00:30' }],
  }), [
    'salesOpen: must be a time in Europe/London, such as "2027-04-09T19:15", got "soon"',
    'hours.mon[0].salesOpen: must be a time in Europe/London, such as "2027-04-09T19:15", got "2027-02-30T10:00"',
    'periods[0].salesOpen: must be a time in Europe/London, such as "2027-04-09T19:15", got "2027-03-28T01:30"',
    'sessions[0].salesOpen: must be a time in Europe/London, such as "2027-04-09T19:15", got "2027-03-01T10:00:30"',
  ])
})
