/**
 * createResourceEngine: 5 resources, 4 services, a month of slots with bookings, and check()/verify() per call.
 *   npm run build && npm run bench:resources
 */
import { createResourceEngine } from '../dist/index.js'

const engine = createResourceEngine({
  tz: 'Asia/Kolkata', step: 15, minNotice: 'PT1H',
  services: { haircut: { duration: 45, after: 15 }, colour: { duration: 120 }, beard: { duration: 30 }, massage: { duration: 60, after: 10 } },
  resources: [
    { id: 'asha', services: ['haircut', 'colour'], hours: { 'tue-sat': ['10:00-18:00'] }, breaks: { daily: ['13:00-14:00'] } },
    { id: 'ravi', services: ['haircut', 'beard'], hours: { 'wed-sun': ['12:00-20:00'] } },
    { id: 'meena', services: ['haircut', 'colour', 'beard'], hours: { 'mon-fri': ['09:00-17:00'] } },
    { id: 'room-1', services: ['massage'], hours: { 'tue-sun': ['10:00-20:00'] } },
    { id: 'room-2', services: ['massage'], hours: { 'fri-sun': ['10:00-20:00'] } },
  ],
})
const now = Date.parse('2027-03-01T00:00+05:30')
const DAY = 86_400_000
// Four bookings a day per resource for a month.
const bookings = []
for (let d = 0; d < 31; d++) for (const resource of engine.resources) for (const h of [10, 12, 15, 17]) {
  const start = now + d * DAY + (h - 5.5) * 3_600_000
  bookings.push({ resource, service: resource.startsWith('room') ? 'massage' : 'haircut', start, end: start + 45 * 60_000 })
}

const time = (label, runs, fn) => {
  for (let i = 0; i < Math.min(runs, 50); i++) fn()
  const t = performance.now()
  for (let i = 0; i < runs; i++) fn()
  const each = (performance.now() - t) / runs
  return [label, each >= 1 ? `${each.toFixed(2)} ms` : `${(each * 1000).toFixed(2)} µs`]
}
console.table(Object.fromEntries([
  time('slots(): haircut, a month', 200, () => engine.slots('haircut', '2027-03-01', '2027-04-01', { now, bookings, as: 'epoch' })),
  time('slots(): next 10 colour', 2_000, () => engine.slots('colour', '2027-03-01', { now, bookings, limit: 10, as: 'epoch' })),
  time('check(): haircut', 20_000, () => engine.check('haircut', '2027-03-16T12:00', { now, bookings })),
  time('verify(): haircut', 20_000, () => engine.verify({ service: 'haircut', start: '2027-03-16T12:00' }, { now, bookings })),
]))
