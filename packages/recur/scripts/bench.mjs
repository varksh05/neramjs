/**
 * Micro-benchmarks for repeat rules. Run: npm run bench (results vary by machine; compare relative numbers).
 * Uses src/ directly, so it needs Node 22.18+ or 24.
 */
import { rrule } from '../src/index.ts'

function bench(fn, ms = 300) {
  for (let i = 0; i < 2000; i++) fn() // warm up
  let n = 0
  const start = performance.now()
  let now = start
  while (now - start < ms) {
    for (let i = 0; i < 50; i++) fn()
    n += 50
    now = performance.now()
  }
  return (n / (now - start)) * 1000
}

const weekly = rrule({ freq: 'weekly', byDay: ['MO', 'WE', 'FR'], dtstart: '2026-01-05 09:00', tz: 'Asia/Kolkata' })
const daily = rrule({ freq: 'daily', dtstart: '2026-01-01 09:00', tz: 'America/New_York' })
const rows = [
  ['rrule: month view (13 events)', () => weekly.between('2030-03-01', '2030-04-01', { as: 'epoch' })],
  ['rrule: 1 year daily (365)', () => daily.between('2027-01-01', '2028-01-01', { as: 'epoch' })],
  ['rrule: parse and build', () => rrule('DTSTART;TZID=Asia/Kolkata:20260105T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR')],
]
for (const [name, fn] of rows) console.log(`${name.padEnd(34)}${Math.round(bench(fn)).toLocaleString('en').padStart(12)} ops/sec`)
