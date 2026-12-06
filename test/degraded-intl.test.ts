/**
 * Simulates an older / slimmer runtime (some browsers, React Native, small-ICU Node builds) by
 * removing Intl features before neram loads, and by making Intl emit U+202F before AM/PM the way
 * ICU 72+ does. Week rules, dates and stored formats must come out exactly as on a full runtime.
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

const base = process.env.NERAM_DIST ? '../dist' : '../src'
const { neram }: typeof import('../src/index.ts') = await import(`${base}/index${process.env.NERAM_DIST ? '.js' : '.ts'}`)

describe('degraded Intl: same answers as a full runtime', () => {
  const d = neram.utc('2026-12-04T14:30')

  test('the simulation is active', () => {
    const env = neram.environment()
    assert.equal(env.features.relativeTimeFormat, false)
    assert.equal(env.features.listFormat, false)
    assert.equal(typeof (new Intl.Locale('en-GB') as unknown as Record<string, unknown>).getWeekInfo, 'undefined')
  })

  test('week rules come from the built-in table', () => {
    assert.equal(d.locale('en-GB').startOf('week').format('ddd DD'), 'Mon 30')
    assert.equal(d.locale('en').startOf('week').format('ddd DD'), 'Sun 29')
    assert.equal(d.locale('fa').startOf('week').format('d DD'), '6 28') // Saturday
    assert.equal(d.locale('ar-SA').isWeekend(), true) // Friday
    assert.equal(d.locale('de').week(), 49)
    assert.equal(neram.utc('2027-01-01').week(), 1)
    assert.equal(d.locale('en-US-u-fw-mon').startOf('week').format('ddd DD'), 'Mon 30')
  })

  test('U+202F is normalized to a plain space', () => {
    assert.equal(d.format('LT'), '2:30 PM')
    neram.config({ normalizeSpaces: false })
    try {
      assert.equal(d.format('LT'), '2:30\u202fPM')
    } finally {
      neram.config({ normalizeSpaces: true })
    }
  })

  test('relative time and durations fall back to English instead of throwing', () => {
    assert.equal(d.subtract(3, 'hour').from(d), '3 hours ago')
    assert.equal(d.subtract(1, 'day').from(d), 'yesterday')
    assert.equal(d.add(2, 'minute').from(d), 'in 2 minutes')
    assert.equal(neram.duration({ hours: 1, minutes: 30 }).toLocaleString('en'), '1 hour, 30 minutes')
    assert.equal(neram.duration(2, 'hours').humanize(true), 'in 2 hours')
    assert.equal(d.add(1, 'day').hour(15).minute(0).calendar(d), 'Tomorrow at 3:00 PM')
  })

  test('stored formats are unaffected', () => {
    assert.equal(neram('2026-12-04T09:00Z').tz('Asia/Kolkata').toZonedISOString(), '2026-12-04T14:30:00+05:30[Asia/Kolkata]')
    assert.deepEqual(neram.zones(), [])
  })
})
