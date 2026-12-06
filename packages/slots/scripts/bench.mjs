/**
 * Speed of the main calls, and of the playground engine when it's there (PLAYGROUND=path), for comparison.
 *   node scripts/bench.mjs
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSlotEngine } from '../src/index.ts'

const file = resolve(process.env.PLAYGROUND ?? '../../../slot-playground/slot-engine.js')
const engines = { package: createSlotEngine }
if (existsSync(file)) engines.playground = (await import(pathToFileURL(file).href)).createSlotEngine

const config = {
  tz: 'America/New_York', duration: 30, gap: 10,
  hours: { 'mon-fri': [{ time: '09:00-13:00', label: 'Morning' }, { time: '17:00-21:00', duration: 15, gap: 5 }], sat: ['10:00-12:00'] },
  breaks: { daily: ['11:00-11:15'] },
  periods: [{ from: '2026-07-01', until: '2026-08-31', hours: { daily: ['08:00-12:00'] } }],
}
const now = Date.parse('2026-01-01T00:00:00Z')
const from = now, to = Date.parse('2027-01-01T00:00:00Z')
const times = Array.from({ length: 100_000 }, (_, i) => from + ((i * 2_654_435_761) % 525_600) * 60_000)

function time(fn, n = 1) {
  fn() // warm up
  const runs = []
  for (let r = 0; r < 7; r++) {
    const t = performance.now()
    fn()
    runs.push((performance.now() - t) / n)
  }
  return runs.sort((a, b) => a - b)[3] // median
}

const rows = []
for (const [name, create] of Object.entries(engines)) {
  const e = create(config)
  const bookings = e.prepare(Array.from({ length: 1500 }, (_, i) => { const s = from + i * 5 * 3_600_000; return { start: s, end: s + 30 * 60_000 } }))
  rows.push([name,
    `${(time(() => { for (const t of times) e.isSlot(t, { now, bookings }) }, times.length) * 1000).toFixed(3)} µs`,
    `${time(() => e.slots(from, to, { now, bookings, as: 'epoch' })).toFixed(3)} ms`,
    `${(time(() => { for (let i = 0; i < 1000; i++) e.next(times[i], { now, bookings, as: 'epoch' }) }, 1000) * 1000).toFixed(3)} µs`,
  ])
}
console.table(Object.fromEntries(rows.map(([n, a, b, c]) => [n, { 'isSlot()': a, 'slots() for a year': b, 'next()': c }])))
