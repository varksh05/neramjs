/**
 * Simulates an older / slimmer runtime (some browsers, React Native, small-ICU Node builds) by
 * removing Intl features before neram loads, and by making Intl emit U+202F before AM/PM the way
 * ICU 72+ does. Repeat rules and their text must come out exactly as on a full runtime.
 *
 * Node runs each test file in its own process, so this cannot leak into the other suites.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

const I = Intl as unknown as Record<string, unknown>
const proto = Intl.Locale.prototype as unknown as Record<string, unknown>
delete proto.getWeekInfo
delete proto.weekInfo
delete I.RelativeTimeFormat
delete I.ListFormat
delete I.DurationFormat
delete I.supportedValuesOf

// Make Intl output the narrow no-break space before AM/PM, as newer ICU does.
const formatGetter = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!.get!
Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
  configurable: true,
  get(this: Intl.DateTimeFormat) {
    const fmt = formatGetter.call(this) as (d?: number | Date) => string
    return (d?: number | Date) => fmt(d).replace(/ (AM|PM)/g, '\u202f$1')
  },
})

const { rrule }: typeof import('../src/index.ts') = await import(process.env.RECUR_DIST ? '../dist/index.js' : '../src/index.ts')
const { neram } = await import('neramjs')

describe('degraded Intl: same answers as a full runtime', () => {
  test('the simulation is active', () => {
    assert.equal(neram.environment().features.listFormat, false)
  })

  test('recurrence is unaffected', () => {
    const r = rrule({ freq: 'monthly', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPos: -1, dtstart: '2026-12-01 18:00', tz: 'Asia/Kolkata', count: 3 })
    assert.deepEqual(r.all({ as: 'iso' }), ['2026-12-31T12:30:00.000Z', '2027-01-29T12:30:00.000Z', '2027-02-26T12:30:00.000Z'])
    assert.equal(r.toText(), 'every month on the last weekday at 6:00 PM, 3 times')
  })
})
