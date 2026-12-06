/**
 * Edge cases for repeat rules: options that can't work, DST, impossible schedules.
 * Moved from neramjs's test/edge-cases.test.ts when recur became its own package.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

// RECUR_DIST=1 runs the same suite against the compiled package in dist/.
const recur: typeof import('../src/index.ts') = await import(process.env.RECUR_DIST ? '../dist/index.js' : '../src/index.ts')
const { rrule } = recur

const NY = 'America/New_York'

describe('recurrence rule validation', () => {
  const base = { freq: 'daily' as const, dtstart: '2026-01-01', tz: 'UTC' }
  test('rejects options that cannot work', () => {
    assert.throws(() => rrule({ ...base, bogus: 1 } as never), /unknown rrule option "bogus"/)
    assert.throws(() => rrule({ ...base, bymonthday: 1 } as never), /did you mean "byMonthDay"/)
    assert.throws(() => rrule({ ...base, count: 3, until: '2026-02-01' }), /count or until/)
    assert.throws(() => rrule({ ...base, freq: 'weekly', byDay: '1MO' }), /monthly' or 'yearly/)
    assert.throws(() => rrule({ ...base, freq: 'yearly', byDay: '1MO', byWeekNo: 1 }), /byWeekNo/)
    for (const interval of [0, -1, 1.5, NaN]) assert.throws(() => rrule({ ...base, interval }), RangeError)
    for (const count of [0, -1, 2.5]) assert.throws(() => rrule({ ...base, count }), RangeError)
  })
  test('rejects rule text it cannot read', () => {
    assert.throws(() => rrule('nonsense', { dtstart: '2026-01-01' }), /invalid RRULE part/)
    assert.throws(() => rrule('RRULE:COUNT=2\nDTSTART:20260101T090000Z'), /no FREQ/)
    assert.throws(() => rrule('RRULE:FREQ=DAILY;FOO=1\nDTSTART:20260101T090000Z'), /unsupported RRULE part "FOO"/)
    assert.deepEqual(rrule('RRULE:FREQ=DAILY;COUNT=1;X-NAME=a\nDTSTART:20260101T090000Z').all({ as: 'local' }), ['2026-01-01T09:00:00'])
  })
  test('query counts must be whole numbers', () => {
    const r = rrule(base)
    for (const n of [NaN, 1.5, -1]) assert.throws(() => r.take(n), RangeError)
    assert.deepEqual(r.take(0), [])
    assert.throws(() => r.all({ limit: NaN }), RangeError)
    assert.throws(() => r.between('2026-01-01', '2026-02-01', { limit: -1 }), RangeError)
    assert.throws(() => r.instances('2026-01-01', '2026-01-02', { duration: { hours: -1 } }), RangeError)
  })
  test('with() swaps the ending', () => {
    const r = rrule({ ...base, count: 10 })
    assert.equal(r.with({ until: '2026-01-03' }).all().length, 3)
    assert.equal(r.with({ until: '2026-01-03' }).with({ count: 2 }).all().length, 2)
  })
})

describe('recurrence correctness', () => {
  const L = { as: 'local' as const }
  test('no skipped or duplicated occurrences across DST', () => {
    assert.deepEqual(rrule({ freq: 'hourly', dtstart: '2026-11-01 00:00', tz: NY }).all({ limit: 4, as: 'zoned' }), [
      '2026-11-01T00:00:00-04:00[America/New_York]',
      '2026-11-01T01:00:00-04:00[America/New_York]',
      '2026-11-01T02:00:00-05:00[America/New_York]',
      '2026-11-01T03:00:00-05:00[America/New_York]',
    ])
    assert.deepEqual(rrule({ freq: 'daily', dtstart: '2026-03-07 02:30', tz: NY }).all({ limit: 3, ...L }), [
      '2026-03-07T02:30:00',
      '2026-03-08T03:30:00',
      '2026-03-09T02:30:00',
    ])
  })
  test('impossible days are skipped, not moved', () => {
    assert.deepEqual(rrule({ freq: 'monthly', dtstart: '2026-01-31 09:00', tz: 'UTC' }).all({ limit: 3, ...L }), [
      '2026-01-31T09:00:00',
      '2026-03-31T09:00:00',
      '2026-05-31T09:00:00',
    ])
    assert.deepEqual(rrule({ freq: 'yearly', dtstart: '2024-02-29', allDay: true, tz: 'UTC' }).all({ limit: 3, ...L }), [
      '2024-02-29',
      '2028-02-29',
      '2032-02-29',
    ])
    assert.deepEqual(rrule({ freq: 'yearly', byMonth: 2, byMonthDay: 30, dtstart: '2026-01-01', tz: 'UTC' }).all({ limit: 2 }), [])
  })
  test('RDATE that equals an occurrence appears once', () => {
    assert.deepEqual(rrule({ freq: 'daily', count: 2, dtstart: '2026-01-01', tz: 'UTC', rdate: ['2026-01-02', '2026-01-05'] }).all(L), [
      '2026-01-01T00:00:00',
      '2026-01-02T00:00:00',
      '2026-01-05T00:00:00',
    ])
  })
})
