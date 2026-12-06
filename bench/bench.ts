/**
 * Micro-benchmarks for common operations.
 * Run: npm run bench   (results vary by machine; compare relative numbers)
 *
 * Day.js is not a dependency. To add a Day.js column for comparison:
 *   npm i --no-save dayjs && npm run bench
 */
import { neram } from '../src/index.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
let dayjs: Any
try {
  const load = async (name: string) => ((await import(name)) as { default: Any }).default
  dayjs = await load('dayjs')
  dayjs.extend(await load('dayjs/plugin/utc.js'))
  dayjs.extend(await load('dayjs/plugin/timezone.js'))
} catch {
  console.log('Day.js is not installed, so there is no comparison column (npm i --no-save dayjs to add it).\n')
}

function bench(name: string, fn: () => unknown, ms = 300): number {
  for (let i = 0; i < 2000; i++) fn() // warm up
  let n = 0
  const start = performance.now()
  let now = start
  while (now - start < ms) {
    for (let i = 0; i < 200; i++) fn()
    n += 200
    now = performance.now()
  }
  return (n / (now - start)) * 1000
}

const rows: [string, number, number | undefined][] = []
const run = (name: string, nf: () => unknown, df?: () => unknown) =>
  rows.push([name, bench(name, nf), df && dayjs ? bench(name, df) : undefined])

const iso = '2026-12-04T09:00:00Z'
const n0 = neram(iso)
const d0 = dayjs?.(iso)
const nz = n0.tz('America/New_York')
const dz = d0?.tz('America/New_York')

run('parse ISO string', () => neram(iso), () => dayjs(iso))
run('format YYYY-MM-DD HH:mm:ss', () => n0.format('YYYY-MM-DD HH:mm:ss'), () => d0.format('YYYY-MM-DD HH:mm:ss'))
run('add 1 day', () => n0.add(1, 'day'), () => d0.add(1, 'day'))
run('startOf month', () => n0.startOf('month'), () => d0.startOf('month'))
run('diff in days', () => n0.diff('2026-01-01', 'day'), () => d0.diff('2026-01-01', 'day'))
run('isBefore', () => n0.isBefore(n0), () => d0.isBefore(d0))
run('convert to zone (tz)', () => n0.tz('America/New_York').hour(), () => d0.tz('America/New_York').hour())
run('parse wall time in zone', () => neram.tz('2026-12-04 09:00', 'America/New_York'), () => dayjs.tz('2026-12-04 09:00', 'America/New_York'))
run('zoned: add 1 day + format', () => nz.add(1, 'day').format('YYYY-MM-DD HH:mm'), () => dz.add(1, 'day').format('YYYY-MM-DD HH:mm'))
run('zoned: startOf day', () => nz.startOf('day'), () => dz.startOf('day'))
run('format LLLL (Intl)', () => n0.format('LLLL'))
run('fromNow', () => n0.fromNow())

// Repeat rules and cron are benchmarked in packages/recur and packages/cron (npm run bench there).

const fmt = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}k` : x.toFixed(0)).padStart(9)
console.log(`${'operation'.padEnd(34)}${'neramjs'.padStart(9)}${dayjs ? 'dayjs'.padStart(9) : ''}   ops/sec`)
for (const [name, a, b] of rows) {
  const ratio = b ? `${(a / b).toFixed(2)}x` : ''
  console.log(`${name.padEnd(34)}${fmt(a)}${dayjs ? (b ? fmt(b) : '        -') : ''}   ${ratio}`)
}
