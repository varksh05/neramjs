// createResourceEngine(): several resources, each with its own hours, and services of different lengths.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rrule } from '@neramjs/recur'
const { createResourceEngine, validateResourceConfig, SlotConfigError, freeTime } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = '2027-03-15T06:00Z'
const hhmm = (d) => d.format('HH:mm')
const problems = (config, options) => validateResourceConfig(config, options).issues.map((i) => `${i.path}: ${i.message}`)

// 16 March 2027 is a Tuesday.
const SALON = {
  tz: 'Asia/Kolkata',
  step: 15,
  minNotice: 'PT1H',
  holidays: ['2027-01-14'],
  services: {
    haircut: { duration: 45, after: 15, label: 'Haircut' },
    colour: { duration: 120, label: 'Hair colour' },
    beard: { duration: 30 },
  },
  resources: [
    { id: 'asha', label: 'Asha', services: ['haircut', 'colour'], hours: { 'tue-sat': ['10:00-13:00'] }, breaks: { daily: ['11:00-11:30'] }, holidays: ['2027-03-19'] },
    { id: 'ravi', services: ['haircut', 'beard'], hours: { 'tue-sun': ['12:00-14:00'] } },
  ],
}
const salon = (extra = {}) => createResourceEngine({ ...SALON, ...extra })

test('a service fits where a resource that offers it is free for all of it, clean-up included', () => {
  const e = salon()
  const slots = e.slots('haircut', '2027-03-16', '2027-03-17', { now: NOW, as: hhmm })
  // Asha: 45 + 15 min fits 10:00 (to 11:00), not 10:15 (runs into the break); 11:30 to 12:00. Ravi: 12:00-13:00.
  assert.deepEqual(slots.map((s) => [s.start, s.end, s.resources]), [
    ['10:00', '10:45', ['asha']],
    ['11:30', '12:15', ['asha']],
    ['11:45', '12:30', ['asha']],
    ['12:00', '12:45', ['asha', 'ravi']],
    ['12:15', '13:00', ['ravi']],
    ['12:30', '13:15', ['ravi']],
    ['12:45', '13:30', ['ravi']],
    ['13:00', '13:45', ['ravi']],
  ])
  assert.equal(slots[0].label, 'Haircut')
  assert.equal(slots[0].service, 'haircut')
  assert.deepEqual(e.slots('colour', '2027-03-16', '2027-03-17', { now: NOW, as: hhmm }).map((s) => s.start), [])   // 2 hours never fit around Asha's break
  assert.deepEqual(e.slots('beard', '2027-03-16', '2027-03-17', { now: NOW, as: hhmm, resource: 'ravi', limit: 2 }).map((s) => s.start), ['12:00', '12:15'])
  assert.deepEqual(e.slots('haircut', '2027-03-19', '2027-03-20', { now: NOW, as: hhmm }).map((s) => s.resources.join()), Array(5).fill('ravi'))  // Asha's day off
})

test('a booking blocks only its own resource, with its service\'s clean-up time', () => {
  const e = salon()
  const bookings = [{ resource: 'ravi', service: 'haircut', start: '2027-03-16T12:00', end: '2027-03-16T12:45' }]
  const starts = e.slots('haircut', '2027-03-16', '2027-03-17', { now: NOW, bookings, as: hhmm }).map((s) => [s.start, s.resources.join('+')])
  assert.deepEqual(starts, [['10:00', 'asha'], ['11:30', 'asha'], ['11:45', 'asha'], ['12:00', 'asha'], ['13:00', 'ravi']])
  assert.deepEqual(e.check('beard', '2027-03-16T12:45', { now: NOW, bookings }).reason, 'booked')   // clean-up until 13:00
  assert.equal(e.check('beard', '2027-03-16T13:00', { now: NOW, bookings }).ok, true)
})

test('check(), next() and verify()', () => {
  const e = salon()
  const ok = e.check('haircut', '2027-03-16T12:00', { now: NOW })
  assert.deepEqual([ok.ok, ok.duration, ok.end - ok.start, ok.resources], [true, 45, 45 * 60_000, ['asha', 'ravi']])
  assert.equal(e.check('haircut', '2027-03-16T10:15', { now: NOW }).reason, 'outside-hours')
  assert.equal(e.check('massage', '2027-03-16T12:00', { now: NOW }).reason, 'invalid')
  assert.equal(e.check('colour', '2027-03-16T12:00', { now: NOW, resource: 'ravi' }).reason, 'invalid')   // Ravi doesn't colour
  assert.equal(e.next('haircut', '2027-03-16T12:20', { now: NOW, as: hhmm }).start, '12:30')

  const v = e.verify({ service: 'haircut', start: '2027-03-16T12:00', version: e.version }, { now: NOW })
  assert.deepEqual([v.ok, v.resource], [true, 'asha'])
  assert.equal(e.verify({ service: 'haircut', start: '2027-03-16T12:00', resource: 'ravi' }, { now: NOW }).resource, 'ravi')
  assert.equal(e.verify({ service: 'haircut', start: '2027-03-16T12:00', version: 'old' }, { now: NOW }).reason, 'stale-config')
  assert.equal(e.verify({ service: 'haircut', start: '2027-03-16T12:00', end: '2027-03-16T13:00' }, { now: NOW }).reason, 'mismatch')
})

test("assign: 'least-busy' gives the booking to whoever has the fewest booked minutes that day", () => {
  const e = salon({ assign: 'least-busy' })
  const bookings = [{ resource: 'asha', start: '2027-03-16T10:00', end: '2027-03-16T10:45' }]
  assert.equal(e.verify({ service: 'haircut', start: '2027-03-16T12:00' }, { now: NOW, bookings }).resource, 'ravi')
  assert.equal(e.verify({ service: 'haircut', start: '2027-03-16T12:00' }, { now: NOW }).resource, 'asha')   // a tie: config order
  assert.equal(salon().verify({ service: 'haircut', start: '2027-03-16T12:00' }, { now: NOW, bookings }).resource, 'asha')
})

test('the config reads back to the same version; every resource has its own slot engine', () => {
  const e = salon()
  const again = createResourceEngine(JSON.parse(JSON.stringify(e.config)))
  assert.equal(again.version, e.version)
  assert.deepEqual(again.slots('haircut', '2027-03-16', '2027-03-17', { now: NOW, as: 'epoch' }), e.slots('haircut', '2027-03-16', '2027-03-17', { now: NOW, as: 'epoch' }))
  assert.deepEqual(e.resources, ['asha', 'ravi'])
  assert.deepEqual(e.services, ['haircut', 'colour', 'beard'])
  assert.notEqual(salon({ services: { ...SALON.services, beard: { duration: 20 } } }).version, e.version)
  assert.deepEqual(e.hoursOn('asha', '2027-03-16').breaks, [{ from: '11:00', to: '11:30' }])
  assert.equal(e.hoursOn('nobody', '2027-03-16'), null)
  assert.equal(e.hoursOn('asha', '2027-01-14').closed, true)   // the shared holiday
  assert.deepEqual(freeTime(e.engineFor('ravi'), '2027-03-16', '2027-03-17', { now: NOW, as: hhmm }), [{ start: '12:00', end: '14:00' }])
})

test('a resource can use capacity, sessions and recurring rules', () => {
  const e = createResourceEngine({
    tz: 'UTC', step: 30,
    services: { class: { duration: 60 }, private: { duration: 30 } },
    resources: [
      { id: 'studio', services: ['class'], capacity: 10, sessions: [{ id: 'yoga', start: '2027-03-16T09:00', duration: 60 }] },
      { id: 'coach', services: ['private'], hours: { tue: ['09:00-10:00'] }, recurring: [{ rule: 'FREQ=MONTHLY;BYDAY=3TU', from: '2027-01-01', closed: true }] },
    ],
  }, { rrule })
  const bookings = [{ resource: 'studio', start: '2027-03-16T09:00', end: '2027-03-16T10:00', seats: 9 }]
  assert.equal(e.check('class', '2027-03-16T09:00', { now: NOW, bookings }).ok, true)
  assert.equal(e.check('class', '2027-03-16T09:00', { now: NOW, bookings, seats: 2 }).reason, 'booked')
  assert.equal(e.slots('private', '2027-03-16', '2027-03-17', { now: NOW }).length, 0)    // third Tuesday: closed
  assert.equal(e.slots('private', '2027-03-23', '2027-03-24', { now: NOW }).length, 2)
})

test('problems come with paths, under the resource they belong to', () => {
  assert.throws(() => createResourceEngine({ tz: 'UTC' }), SlotConfigError)
  const found = problems({
    tz: 'UTC', assign: 'random', holidays: ['2027-01-01'],
    services: { cut: { duration: 0 }, wash: { duration: 15, extra: 1 } },
    resources: [
      { id: 'a', services: ['cut', 'dye'], hours: { mon: ['nine to ten'] }, holidays: ['nope'] },
      { id: 'a', services: [] , hours: { mon: ['09:00-10:00'] } },
    ],
  })
  assert.ok(!found.some((p) => p.startsWith('resources[0].services[0]')), 'cut is a service, with a bad duration')
  for (const path of ['assign', 'services.cut.duration', 'services.wash.extra', 'resources[0].services[1]', 'resources[0].hours.mon[0]', 'resources[0].holidays[0]', 'resources[1].id', 'resources[1].services']) {
    assert.ok(found.some((p) => p.startsWith(`${path}:`)), `${path} in\n${found.join('\n')}`)
  }
  assert.deepEqual(problems(SALON), [])
  assert.ok(problems({ tz: 'Mars/Base', services: { a: { duration: 15 } }, resources: [{ id: 'x', services: ['a'], hours: {} }, { id: 'y', services: ['a'], hours: {} }] })
    .filter((p) => p.startsWith('tz:')).length === 1)
})
