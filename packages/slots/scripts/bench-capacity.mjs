/**
 * Speed of a year of slots with capacity: none, a number, and places per type (with and without a query type).
 *   node scripts/bench-capacity.mjs
 */
import { createSlotEngine } from '../src/index.ts'

const base = {
  tz: 'America/New_York', duration: 30, gap: 10,
  hours: { 'mon-fri': ['09:00-13:00', { time: '17:00-21:00', duration: 15, gap: 5 }], sat: ['10:00-12:00'] },
  breaks: { daily: ['11:00-11:15'] },
}
const from = Date.parse('2026-01-01T00:00:00Z'), to = Date.parse('2027-01-01T00:00:00Z')
const raw = Array.from({ length: 1500 }, (_, i) => {
  const s = from + i * 5 * 3_600_000
  return { start: s, end: s + 30 * 60_000, seats: 1 + (i % 3), type: ['standard', 'vip', undefined][i % 3] }
})
const cases = {
  'no capacity': [{}, {}],
  'capacity: 4': [{ capacity: 4 }, {}],
  'per type': [{ capacity: { standard: 4, vip: 2 } }, {}],
  'per type, type: vip': [{ capacity: { standard: 4, vip: 2 } }, { type: 'vip' }],
}
const median = (fn) => {
  for (let i = 0; i < 50; i++) fn()
  const runs = []
  for (let r = 0; r < 15; r++) {
    const t = performance.now()
    for (let i = 0; i < 20; i++) fn()
    runs.push((performance.now() - t) / 20)
  }
  return runs.sort((a, b) => a - b)[7]
}
const rows = {}
for (const [name, [extra, opts]] of Object.entries(cases)) {
  const e = createSlotEngine({ ...base, ...extra })
  const bookings = e.prepare(raw)
  rows[name] = {
    'slots() for a year': `${median(() => e.slots(from, to, { now: from, bookings, as: 'epoch', ...opts })).toFixed(3)} ms`,
    'check() x1000': `${median(() => { for (let i = 0; i < 1000; i++) e.check(from + 86_400_000 + i * 600_000, { now: from, bookings, ...opts }) }).toFixed(3)} ms`,
  }
}
console.table(rows)
