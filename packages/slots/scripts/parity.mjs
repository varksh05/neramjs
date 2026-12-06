/**
 * The package must give the same answers as the playground engine it was ported from: every slot, and check() for
 * every 5 minutes, in zones with unusual daylight-saving rules, over a year that includes every changeover.
 *
 *   PLAYGROUND=../../../slot-playground/slot-engine.js node scripts/parity.mjs
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSlotEngine } from '../src/index.ts'

const file = resolve(process.env.PLAYGROUND ?? '../../../slot-playground/slot-engine.js')
if (!existsSync(file)) {
  console.log(`parity skipped: no playground engine at ${file} (set PLAYGROUND)`)
  process.exit(0)
}
const playground = await import(pathToFileURL(file).href)

const ZONES = ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'America/Santiago', 'America/Havana', 'Asia/Beirut', 'America/Asuncion', 'Australia/Lord_Howe']
const config = (tz) => ({
  tz, duration: 30, gap: 10, minNotice: 'PT1H', maxAdvance: { days: 360 },
  hours: {
    'mon-fri': [{ time: '00:00-03:30', label: 'Night' }, { time: '09:00-13:00', label: 'Morning' }, { time: '17:00-21:00', duration: 15, gap: 5, label: 'Evening' }],
    sat: ['10:00-12:00'],
    sun: [{ time: '23:00-24:00', duration: 20 }],
  },
  breaks: { daily: ['11:00-11:15'], 'mon-fri': ['01:30-02:30'] },
  holidays: ['2026-12-25'],
  dates: { '2026-12-27': ['10:00-12:00'] },
  periods: [{ from: '2027-01-10', until: '2027-02-20', label: 'Winter', hours: { daily: ['01:00-04:00', '08:00-10:00'] } }, { from: '2027-06-01', duration: 45, hours: { 'mon-sat': ['00:30-04:00', '14:00-18:00'] } }],
  blocked: [{ start: '2027-03-10T09:00', end: '2027-03-10T12:00' }],
})
const now = Date.parse('2026-11-01T00:00:00Z')
const from = Date.parse('2026-11-01T00:00:00Z'), to = Date.parse('2027-11-01T00:00:00Z')
const times = (list) => list.map((s) => [s.start, s.end, s.label ?? null])

let slots = 0, checks = 0
for (const tz of ZONES) {
  const a = createSlotEngine(config(tz)), b = playground.createSlotEngine(config(tz))
  const bookings = Array.from({ length: 300 }, (_, i) => { const s = from + ((i * 7919) % 360) * 86_400_000 + ((i * 37) % 24) * 3_600_000; return { start: s, end: s + 45 * 60_000 } })
  const listA = a.slots(from, to, { now, bookings, as: 'epoch' }), listB = b.slots(from, to, { now, bookings, as: 'epoch' })
  assert.deepEqual(times(listA), times(listB), `${tz}: slots differ`)
  slots += listA.length
  const pa = a.prepare(bookings), pb = b.prepare(bookings)
  for (let t = from; t < to; t += 5 * 60_000) {
    const ra = a.check(t, { now, bookings: pa }).reason, rb = b.check(t, { now, bookings: pb }).reason
    if (ra !== rb) assert.fail(`${tz} ${new Date(t).toISOString()}: package says ${ra}, playground says ${rb}`)
    checks++
  }
  assert.deepEqual(a.slots('2027-03-01', { now, limit: 50, as: 'iso' }), b.slots('2027-03-01', { now, limit: 50, as: 'iso' }), `${tz}: slots(from, { limit }) differs`)
}
console.log(`parity ok: ${ZONES.length} zones, ${slots} slots and ${checks} checks identical to the playground`)
