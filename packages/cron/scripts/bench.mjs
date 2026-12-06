/**
 * Micro-benchmarks for cron schedules. Run: npm run bench (results vary by machine; compare relative numbers).
 * Uses src/ directly, so it needs Node 22.18+ or 24.
 */
import { cron } from '../src/index.ts'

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

const job = cron('0 9 * * 1-5', { tz: 'America/New_York' })
const every5 = cron('*/5 * * * *', { tz: 'Europe/London' })
const rows = [
  ['cron: next 20 runs', () => job.take(20, { from: '2026-12-04', as: 'epoch' })],
  ['cron: a day of 5-minute runs (288)', () => every5.between('2027-03-28', '2027-03-29', { as: 'epoch' })],
  ['cron: parse', () => cron('0 9 * * MON-FRI', { tz: 'Asia/Kolkata' })],
]
for (const [name, fn] of rows) console.log(`${name.padEnd(34)}${Math.round(bench(fn)).toLocaleString('en').padStart(12)} ops/sec`)
