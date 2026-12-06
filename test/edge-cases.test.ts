/**
 * Edge cases from the release checklist: calendar arithmetic, DST, invalid input and option validation.
 * Each block pins down a documented convention, so a change in behaviour is a deliberate decision.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

// NERAM_DIST=1 runs the same suite against the compiled package in dist/.
const core: typeof import('../src/index.ts') = await import(process.env.NERAM_DIST ? '../dist/index.js' : '../src/index.ts')
const { neram } = core

const NY = 'America/New_York'
const u = (s: string) => neram.utc(s)
const ymd = (d: { format(f: string): string }) => d.format('YYYY-MM-DD')
const invalid = (d: { isValid(): boolean }) => assert.equal(d.isValid(), false)

describe('leap years', () => {
  test('divisible by 4, except centuries, except every 400 years', () => {
    for (const [y, leap] of [[2024, true], [2028, true], [2100, false], [2000, true], [1900, false], [2026, false]] as const) {
      assert.equal(u(`${y}-06-01`).isLeapYear(), leap, String(y))
      assert.equal(u(`${y}-02-01`).daysInMonth(), leap ? 29 : 28, String(y))
    }
  })
  test('Feb 29 exists only in leap years', () => {
    assert.ok(u('2000-02-29').isValid())
    invalid(u('2100-02-29'))
    invalid(u('2026-02-29'))
  })
})

describe('month-end arithmetic (clamped to the last day of the month)', () => {
  test('Jan 31 + 1 month is the last day of February', () => {
    assert.equal(ymd(u('2026-01-31').add(1, 'month')), '2026-02-28')
    assert.equal(ymd(u('2024-01-31').add(1, 'month')), '2024-02-29')
    assert.equal(ymd(u('2026-03-31').subtract(1, 'month')), '2026-02-28')
  })
  test('adding months one at a time can differ from adding them at once', () => {
    assert.equal(ymd(u('2026-01-31').add(1, 'month').add(1, 'month')), '2026-03-28')
    assert.equal(ymd(u('2026-01-31').add(2, 'month')), '2026-03-31')
  })
  test('Feb 29 + 1 year is Feb 28; + 4 years is Feb 29', () => {
    assert.equal(ymd(u('2024-02-29').add(1, 'year')), '2025-02-28')
    assert.equal(ymd(u('2024-02-29').subtract(1, 'year')), '2023-02-28')
    assert.equal(ymd(u('2024-02-29').add(4, 'year')), '2028-02-29')
  })
  test('year boundaries', () => {
    assert.equal(u('2026-12-31 23:00').add(1, 'hour').format('YYYY-MM-DD HH:mm'), '2027-01-01 00:00')
    assert.equal(u('2026-01-01').subtract(1, 'ms').toISOString(), '2025-12-31T23:59:59.999Z')
    assert.equal(ymd(u('2026-11-15').add(3, 'month')), '2027-02-15')
    assert.equal(ymd(u('2026-02-15').subtract(14, 'month')), '2024-12-15')
  })
  test('fractional calendar amounts round half away from zero; exact units stay exact', () => {
    assert.equal(ymd(u('2026-03-01').add(1.5, 'month')), '2026-05-01')
    assert.equal(ymd(u('2026-03-01').subtract(1.5, 'month')), '2026-01-01')
    assert.equal(ymd(u('2026-03-01').add(1.4, 'day')), '2026-03-02')
    assert.equal(u('2026-03-01').add(1.5, 'hour').format('HH:mm'), '01:30')
  })
  test('setters roll over like Date', () => {
    assert.equal(ymd(u('2026-03-01').month(13)), '2027-02-01')
    assert.equal(ymd(u('2026-03-15').date(0)), '2026-02-28')
  })
})

describe('start and end of units', () => {
  const d = u('2026-05-14 13:45:30.500') // a Thursday
  const cases: [string, string, string][] = [
    ['day', '2026-05-14 00:00:00.000', '2026-05-14 23:59:59.999'],
    ['week', '2026-05-10 00:00:00.000', '2026-05-16 23:59:59.999'],
    ['isoWeek', '2026-05-11 00:00:00.000', '2026-05-17 23:59:59.999'],
    ['month', '2026-05-01 00:00:00.000', '2026-05-31 23:59:59.999'],
    ['quarter', '2026-04-01 00:00:00.000', '2026-06-30 23:59:59.999'],
    ['year', '2026-01-01 00:00:00.000', '2026-12-31 23:59:59.999'],
    ['hour', '2026-05-14 13:00:00.000', '2026-05-14 13:59:59.999'],
  ]
  for (const [unit, start, end] of cases) {
    test(unit, () => {
      const f = 'YYYY-MM-DD HH:mm:ss.SSS'
      assert.equal(d.startOf(unit as 'day').format(f), start)
      assert.equal(d.endOf(unit as 'day').format(f), end)
    })
  }
  test('week start follows the locale', () => {
    assert.deepEqual(
      ['en-US', 'en-GB', 'ar-EG'].map((l) => d.locale(l).startOf('week').format('YYYY-MM-DD')),
      ['2026-05-10', '2026-05-11', '2026-05-09'],
    )
  })
})

describe('daylight saving time', () => {
  test('skipped wall time moves forward; repeated wall time takes the earlier instant', () => {
    assert.equal(neram.tz('2026-03-08 02:30', NY).format('HH:mm Z'), '03:30 -04:00')
    assert.equal(neram.tz('2026-11-01 01:30', NY).format('HH:mm Z'), '01:30 -04:00')
  })

  test('disambiguation: compatible, earlier, later, reject (as in Temporal)', () => {
    const at = (wall: string, disambiguation: 'compatible' | 'earlier' | 'later' | 'reject') =>
      neram.tz(wall, NY, { disambiguation })
    // skipped: 02:30 does not exist on 8 Mar 2026 in New York
    assert.equal(at('2026-03-08 02:30', 'compatible').toISOString(), '2026-03-08T07:30:00.000Z') // 03:30 EDT
    assert.equal(at('2026-03-08 02:30', 'later').toISOString(), '2026-03-08T07:30:00.000Z')
    assert.equal(at('2026-03-08 02:30', 'earlier').toISOString(), '2026-03-08T06:30:00.000Z') // 01:30 EST
    invalid(at('2026-03-08 02:30', 'reject'))
    // repeated: 01:30 happens twice on 1 Nov 2026
    assert.equal(at('2026-11-01 01:30', 'compatible').toISOString(), '2026-11-01T05:30:00.000Z') // EDT
    assert.equal(at('2026-11-01 01:30', 'earlier').toISOString(), '2026-11-01T05:30:00.000Z')
    assert.equal(at('2026-11-01 01:30', 'later').toISOString(), '2026-11-01T06:30:00.000Z') // EST
    invalid(at('2026-11-01 01:30', 'reject'))
    // ordinary times are the same in every mode
    for (const d of ['compatible', 'earlier', 'later', 'reject'] as const) {
      assert.equal(at('2026-07-01 12:00', d).toISOString(), '2026-07-01T16:00:00.000Z', d)
    }
  })

  test('disambiguation works for every input that is a wall time, and in odd zones', () => {
    const reject = { zone: NY, disambiguation: 'reject' } as const
    invalid(neram('2026-03-08 02:30', reject))
    invalid(neram([2026, 2, 8, 2, 30], reject))
    invalid(neram({ year: 2026, month: 2, date: 8, hour: 2, minute: 30 }, reject))
    invalid(neram.tz('08/03/2026 02:30', NY, { format: 'DD/MM/YYYY HH:mm', disambiguation: 'reject' }))
    // an explicit offset is never ambiguous
    assert.ok(neram('2026-03-08T02:30:00-05:00', reject).isValid())
    // Lord Howe moves its clocks by 30 minutes: 02:15 is skipped on 4 Oct 2026
    const LH = 'Australia/Lord_Howe'
    assert.equal(neram.tz('2026-10-04 02:15', LH, { disambiguation: 'earlier' }).format('HH:mm Z'), '01:45 +10:30')
    assert.equal(neram.tz('2026-10-04 02:15', LH, { disambiguation: 'later' }).format('HH:mm Z'), '02:45 +11:00')
    invalid(neram.tz('2026-10-04 02:15', LH, { disambiguation: 'reject' }))
  })

  test('a disambiguation that is not one of the four throws', () => {
    assert.throws(() => neram.tz('2026-01-01', NY, { disambiguation: 'nearest' as never }), RangeError)
    assert.throws(() => neram('2026-01-01', { disambiguation: 'EARLIER' as never }), RangeError)
  })
  test('days keep the clock time; hours are elapsed time', () => {
    const d = neram.tz('2026-03-07 09:00', NY)
    assert.equal(d.add(1, 'day').format('MM-DD HH:mm'), '03-08 09:00')
    assert.equal(d.add(24, 'hour').format('MM-DD HH:mm'), '03-08 10:00')
    assert.equal(neram.tz('2026-11-01 01:30', NY).add(1, 'hour').format('HH:mm Z'), '01:30 -05:00')
  })
  test('the spring-forward day is 23 hours and still one day', () => {
    const day = neram.tz('2026-03-08 12:00', NY)
    assert.equal(day.startOf('day').format('HH:mm Z'), '00:00 -05:00')
    assert.equal(day.endOf('day').format('HH:mm Z'), '23:59 -04:00')
    assert.equal(day.add(1, 'day').startOf('day').diff(day.startOf('day'), 'hour'), 23)
    assert.equal(neram.tz('2026-03-09', NY).diff(neram.tz('2026-03-08', NY), 'day'), 1)
  })
  test('unusual zones: 30-minute DST, midnight DST, +14:00', () => {
    assert.equal(neram.tz('2026-10-04 02:15', 'Australia/Lord_Howe').format('HH:mm Z'), '02:45 +11:00')
    assert.equal(neram.tz('2026-09-06 00:00', 'America/Santiago').format('HH:mm Z'), '01:00 -03:00')
    assert.equal(neram('2026-12-04T00:00:00Z').tz('Pacific/Kiritimati').format('YYYY-MM-DD HH:mm Z'), '2026-12-04 14:00 +14:00')
  })
  test('comparisons use the instant, whatever the offsets', () => {
    assert.ok(neram('2026-12-04T10:00:00+05:30').isSame('2026-12-04T04:30:00Z'))
    assert.ok(neram('2026-12-04T10:00:00+05:30').isBefore('2026-12-04T04:31:00Z'))
    assert.ok(neram('2026-12-04T23:00:00Z').tz('Asia/Tokyo').isSame(neram('2026-12-05T01:00:00Z'), 'day'))
  })
})

describe('invalid input gives an invalid value', () => {
  test('strings', () => {
    for (const s of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-12-04T23:60', '2026-12-04T10:00:00+25:00', '', '   ', 'hello']) {
      invalid(neram.utc(s))
    }
    assert.equal(u('2026-12-04T24:00:00').toISOString(), '2026-12-05T00:00:00.000Z') // ISO 8601 end of day
    invalid(neram('2026-12-04 10:00 +25:00', 'YYYY-MM-DD HH:mm Z'))
  })
  test('numbers and other types', () => {
    for (const v of [NaN, Infinity, -Infinity, 8.64e15 + 1, true, () => 1, 10n]) invalid(neram(v as never))
    invalid(neram(null))
    invalid(neram.unix(NaN))
  })
  test('objects and arrays must hold real dates', () => {
    assert.equal(neram.utc({ year: 2026, month: 1, date: 28, hour: 9 }).toISOString(), '2026-02-28T09:00:00.000Z')
    assert.equal(neram.utc({ years: 2026, months: 1, days: 3 }).toISOString(), '2026-02-03T00:00:00.000Z')
    for (const o of [{}, { year: 2026, month: 12 }, { year: 2026, month: 1, date: 31 }, { yeer: 2026 }, { year: '2026' }, { year: 2026.5 }]) {
      invalid(neram.utc(o as never))
    }
    invalid(neram.utc([]))
    invalid(neram.utc([2026, 1, 31]))
    invalid(neram.utc([2026, 0, 1, 24]))
  })
  test('invalid values propagate', () => {
    const bad = neram('nope')
    invalid(bad.add(1, 'day'))
    invalid(bad.tz('Asia/Tokyo'))
    invalid(bad.startOf('day'))
    invalid(u('2026-01-01').add(NaN, 'day'))
    invalid(u('2026-01-01').add(Infinity, 'hour'))
    invalid(u('2026-01-01').month(NaN))
    assert.equal(bad.format(), 'Invalid Date')
    assert.equal(bad.toJSON(), null)
    assert.ok(Number.isNaN(bad.valueOf()))
    assert.ok(Number.isNaN(bad.diff('2026-01-01')))
    assert.equal(bad.isBefore('2026-01-01'), false)
    assert.equal(bad.fromNow(), 'Invalid Date')
    assert.equal(u('2026-01-01').from('nope'), 'Invalid Date')
    assert.equal(bad.durationTo('2026-01-01').isValid(), false)
    assert.throws(() => bad.toISOString(), RangeError)
    assert.equal(neram.min('nope', 'x'), null)
  })
})

describe('bad settings throw RangeError', () => {
  test('zones, units, locales', () => {
    assert.throws(() => u('2026-01-01').tz('Nope/Zone'), RangeError)
    assert.throws(() => u('2026-01-01').tz(''), RangeError)
    assert.throws(() => u('2026-01-01').tz('+25:00'), RangeError)
    assert.equal(u('2026-01-01').tz('+14:00').format('Z'), '+14:00')
    assert.throws(() => u('2026-01-01').add(1, 'fortnight' as never), RangeError)
    assert.throws(() => u('2026-01-01').startOf('fortnight' as never), RangeError)
    assert.throws(() => u('2026-01-01').locale('!!'), RangeError)
  })
})

describe('neram.range', () => {
  test('inclusive by default, exclusive on request, either direction', () => {
    assert.equal(neram.range('2026-01-01', '2026-01-05').length, 5)
    assert.equal(neram.range('2026-01-01', '2026-01-05', { exclusive: true }).length, 4)
    assert.deepEqual(neram.range('2026-01-05', '2026-01-01', { step: 2 }).map((d) => d.date()), [5, 3, 1])
    assert.deepEqual(
      neram.range('2026-01-01 00:00', '2026-01-01 01:00', { unit: 'hour', step: 0.5 }).map((d) => d.format('HH:mm')),
      ['00:00', '00:30', '01:00'],
    )
  })
  test('invalid ends give an empty list', () => {
    assert.deepEqual(neram.range('nope', '2026-01-05'), [])
  })
  test('rejects steps that cannot work and lists that are too long', () => {
    for (const step of [0, -1, NaN, Infinity]) assert.throws(() => neram.range('2026-01-01', '2026-01-05', { step }), RangeError)
    assert.throws(() => neram.range('2026-01-01', '2026-01-05', { step: 0.5 }), /whole number of days/)
    assert.throws(() => neram.range('1900-01-01', '2100-01-01', { unit: 'second' }), /more than 100000/)
    assert.throws(() => neram.range('2026-01-01', '2026-01-10', { limit: 3 }), /more than 3/)
    assert.equal(neram.range('2026-01-01', '2026-01-03', { limit: 3 }).length, 3)
  })
})

describe('business days', () => {
  const fri = u('2026-12-04')
  test('weekends, holidays, custom weekends, both directions', () => {
    assert.equal(fri.addBusinessDays(1).format('ddd D'), 'Mon 7')
    assert.equal(u('2026-12-07').addBusinessDays(-1).format('ddd D'), 'Fri 4')
    assert.equal(fri.addBusinessDays(1, { holidays: ['2026-12-07'] }).format('ddd D'), 'Tue 8')
    assert.equal(fri.addBusinessDays(1, { weekend: [0] }).format('ddd D'), 'Sat 5')
    assert.equal(u('2026-12-05').addBusinessDays(0).format('ddd D'), 'Sat 5')
    assert.equal(fri.businessDaysUntil('2026-12-31', { holidays: ['2026-12-25'] }), 18)
    assert.equal(u('2026-12-31').businessDaysUntil('2026-12-01'), -22)
    assert.equal(fri.businessDaysUntil('2026-12-04'), 0)
    assert.ok(Number.isNaN(fri.businessDaysUntil('nope')))
    assert.ok(fri.locale('ar-SA').isWeekend())
  })
  test('rejects counts and settings that cannot work', () => {
    for (const n of [NaN, Infinity, 1.5]) assert.throws(() => fri.addBusinessDays(n), RangeError)
    assert.throws(() => fri.addBusinessDays(1, { weekend: [7] }), RangeError)
    assert.throws(() => fri.addBusinessDays(1, { weekend: [0, 1, 2, 3, 4, 5, 6] }), /every day/)
    assert.throws(() => fri.addBusinessDays(1, { holidays: ['nope'] }), /invalid holiday/)
    assert.throws(() => fri.isWeekend([9]), RangeError)
  })
})

describe('durations', () => {
  test('negative and fractional values', () => {
    assert.equal(neram.duration('-PT1H30M').asMinutes(), -90)
    assert.equal(neram.duration(-90, 'minutes').normalize().toISOString(), '-PT1H30M')
    assert.equal(neram.duration(1.5, 'hours').toISOString(), 'PT1.5H')
    assert.equal(neram.duration(1.5, 'hours').normalize().toISOString(), 'PT1H30M')
    assert.equal(neram.duration(-5025000).format('H[h] mm[m]'), '-1h 23m')
    assert.equal(neram.duration(-1, 'hour').humanize(true), '1 hour ago')
    assert.equal(ymd(u('2026-01-31').add(neram.duration('-P1M'))), '2025-12-31')
  })
  test('NaN and Infinity make an invalid duration', () => {
    for (const d of [neram.duration(NaN), neram.duration(Infinity), neram.duration({ hours: NaN })]) {
      assert.equal(d.isValid(), false)
      assert.equal(d.toJSON(), null)
      assert.equal(d.format(), 'Invalid Duration')
      assert.equal(d.humanize(), 'Invalid Duration')
      assert.ok(Number.isNaN(d.asHours()))
      assert.throws(() => d.toISOString(), RangeError)
    }
    invalid(u('2026-01-01').add(neram.duration(NaN)))
    assert.throws(() => neram.duration('P1X'), RangeError)
  })
})

describe('relative time thresholds', () => {
  const now = u('2026-12-04 12:00')
  const cases: [number, 'second' | 'minute' | 'hour' | 'day' | 'month', string][] = [
    [44, 'second', '44 seconds ago'],
    [45, 'second', '1 minute ago'],
    [90, 'second', '2 minutes ago'],
    [45, 'minute', '1 hour ago'],
    [22, 'hour', 'yesterday'],
    [26, 'day', 'last month'],
    [11, 'month', 'last year'],
    [18, 'month', '2 years ago'],
  ]
  for (const [n, unit, text] of cases) {
    test(`${n} ${unit}s`, () => {
      assert.equal(now.subtract(n, unit).from(now), text)
      assert.equal(now.add(n, unit).from(now), text.replace(/ ago$/, '').replace(/^(\d)/, 'in $1').replace('yesterday', 'tomorrow').replace('last', 'next'))
    })
  }
})
