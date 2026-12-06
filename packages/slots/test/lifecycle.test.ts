// Booking lifecycle: hold, confirm, cancel, reschedule, active. Plain functions on plain records.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, createResourceEngine, hold, confirm, cancel, reschedule, active } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const MIN = 60_000
const T0 = Date.parse('2027-04-01T09:00Z')
const at = (minutes) => T0 + minutes * MIN
const shop = createSlotEngine({ tz: 'UTC', duration: 30, capacity: 2, hours: { 'mon-fri': ['09:00-12:00'] } })
const SLOT = '2027-04-05T09:00'   // a Monday

test('hold → confirm: a hold takes its place until it lapses', () => {
  const h = hold(shop, { start: SLOT, version: shop.version }, { now: T0, id: 'b1' })
  assert.equal(h.ok, true)
  assert.deepEqual(h.booking, { id: 'b1', start: Date.parse('2027-04-05T09:00Z'), end: Date.parse('2027-04-05T09:30Z'), status: 'held', heldUntil: at(10) })

  const second = hold(shop, { start: SLOT }, { now: at(1), bookings: [h.booking] })
  assert.equal(second.ok, true)
  assert.equal(hold(shop, { start: SLOT }, { now: at(2), bookings: [h.booking, second.booking] }).reason, 'booked')
  assert.equal(hold(shop, { start: SLOT }, { now: at(11), bookings: [h.booking, second.booking] }).ok, true)   // the first hold lapsed

  const c = confirm(h.booking, { now: at(5) })
  assert.equal(c.booking.status, 'confirmed')
  assert.equal(c.booking.confirmedAt, at(5))
  assert.equal('heldUntil' in c.booking, false)
  assert.deepEqual(confirm(c.booking, { now: at(50) }), { ok: true, booking: c.booking })   // twice is fine
  assert.equal(confirm(h.booking, { now: at(10) }).reason, 'expired')
})

test('cancel frees the place; a cancelled booking can\'t be confirmed or moved', () => {
  const booked = confirm(hold(shop, { start: SLOT, seats: 2 }, { now: T0 }).booking, { now: T0 }).booking
  assert.equal(booked.seats, 2)
  assert.equal(hold(shop, { start: SLOT }, { now: T0, bookings: [booked] }).reason, 'booked')
  const x = cancel(booked, { now: at(3) }).booking
  assert.deepEqual([x.status, x.cancelledAt], ['cancelled', at(3)])
  assert.equal(hold(shop, { start: SLOT }, { now: T0, bookings: [x] }).ok, true)
  assert.equal(confirm(x, { now: T0 }).reason, 'cancelled')
  assert.equal(reschedule(shop, x, '2027-04-05T10:00', { now: T0 }).reason, 'cancelled')
  assert.equal(cancel(x).booking, x)
})

test('reschedule checks the new time against every other booking, not this one', () => {
  const mine = { id: 'm', start: Date.parse('2027-04-05T09:00Z'), end: Date.parse('2027-04-05T09:30Z'), status: 'confirmed', seats: 2, note: 'kept' }
  const other = { id: 'o', start: Date.parse('2027-04-05T10:00Z'), end: Date.parse('2027-04-05T10:30Z'), status: 'confirmed' }
  const all = [mine, other]
  assert.equal(reschedule(shop, mine, '2027-04-05T10:00', { now: T0, bookings: all }).reason, 'booked')   // needs 2 places, 1 left
  const moved = reschedule(shop, { ...mine }, '2027-04-05T09:30', { now: T0, bookings: all })   // a copy: matched by id
  assert.equal(moved.ok, true)
  assert.deepEqual([moved.booking.start, moved.booking.rescheduledFrom, moved.booking.note, moved.booking.status],
    [Date.parse('2027-04-05T09:30Z'), mine.start, 'kept', 'confirmed'])
  const again = reschedule(shop, moved.booking, '2027-04-05T11:00', { now: T0, bookings: [moved.booking, other] })
  assert.equal(again.booking.rescheduledFrom, mine.start)   // where it first was
  assert.equal(reschedule(shop, mine, '2027-04-05T09:10', { now: T0, bookings: all }).reason, 'off-grid')
})

test('active(): confirmed, no status, or a hold that hasn\'t lapsed', () => {
  const records = [
    { id: 1, status: 'confirmed' }, { id: 2 }, { id: 3, status: 'held', heldUntil: at(5) },
    { id: 4, status: 'held', heldUntil: at(-1) }, { id: 5, status: 'cancelled' }, { id: 6, status: 'held' },
  ]
  assert.deepEqual(active(records, { now: T0 }).map((r) => r.id), [1, 2, 3])
  assert.deepEqual(active(records, { now: new Date(at(5)) }).map((r) => r.id), [1, 2])
  assert.deepEqual(active(records, { now: '2027-04-01T09:00:00Z' }).map((r) => r.id), [1, 2, 3])
  assert.deepEqual(active(null), [])
  assert.throws(() => active(records, { now: 'soon' }), RangeError)
  assert.throws(() => active(records, { now: '2027-04-01T09:00' }), RangeError)   // no offset: whose 09:00?
})

test('ttl, and the reasons verify() gives', () => {
  assert.equal(hold(shop, { start: SLOT }, { now: T0, ttl: 'PT2M' }).booking.heldUntil, at(2))
  assert.equal(hold(shop, { start: SLOT }, { now: T0, ttl: 30 }).booking.heldUntil, at(30))
  assert.throws(() => hold(shop, { start: SLOT }, { now: T0, ttl: 'later' }), RangeError)
  assert.equal(hold(shop, { start: SLOT, version: 'old' }, { now: T0 }).reason, 'stale-config')
  assert.equal(hold(shop, { start: '2027-04-03T09:00' }, { now: T0 }).reason, 'closed')
})

test('with a resource engine: the booking keeps its service and resource', () => {
  const salon = createResourceEngine({
    tz: 'UTC', step: 15,
    services: { haircut: { duration: 45, after: 15 } },
    resources: [
      { id: 'asha', services: ['haircut'], hours: { mon: ['09:00-12:00'] } },
      { id: 'ravi', services: ['haircut'], hours: { mon: ['09:00-12:00'] } },
    ],
  })
  const a = hold(salon, { service: 'haircut', start: SLOT }, { now: T0 })
  assert.deepEqual([a.booking.service, a.booking.resource, a.booking.end - a.booking.start], ['haircut', 'asha', 45 * MIN])
  const b = hold(salon, { service: 'haircut', start: SLOT }, { now: T0, bookings: [a.booking] })
  assert.equal(b.booking.resource, 'ravi')
  assert.equal(hold(salon, { service: 'haircut', start: '2027-04-05T09:45' }, { now: T0, bookings: [a.booking, b.booking] }).reason, 'booked')   // clean-up
  const moved = reschedule(salon, a.booking, '2027-04-05T10:00', { now: T0, bookings: [a.booking, b.booking], resource: 'ravi' })
  assert.deepEqual([moved.ok, moved.booking.resource], [true, 'ravi'])
})

test('hold() and reschedule() read now in the engine\'s zone, as the engine does', () => {
  const kolkata = createSlotEngine({ tz: 'Asia/Kolkata', duration: 30, hours: { mon: ['09:00-10:00'] } })
  const h = hold(kolkata, { start: '2027-04-05T09:00' }, { now: '2027-04-01T09:00' })
  assert.equal(h.booking.heldUntil, Date.parse('2027-04-01T09:10+05:30'))
  assert.equal(confirm(h.booking, { now: '2027-04-01T09:09+05:30' }).ok, true)
  assert.equal(confirm(h.booking, { now: '2027-04-01T09:10+05:30' }).reason, 'expired')
})

test('sessions: the hold names its session', () => {
  const shows = createSlotEngine({ tz: 'UTC', sessions: [{ id: 'eve', start: '2027-04-09T19:00', duration: 120 }], capacity: 1 })
  const h = hold(shows, { start: '2027-04-09T19:00' }, { now: T0 })
  assert.equal(h.booking.session, 'eve')
  assert.equal(hold(shows, { start: '2027-04-09T19:00' }, { now: T0, bookings: [h.booking] }).reason, 'booked')
})
