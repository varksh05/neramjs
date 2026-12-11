import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

// NERAM_DIST=1 runs the same suite against the compiled package in dist/.
const mod: typeof import('../src/index.ts') = await import(process.env.NERAM_DIST ? '../dist/index.js' : '../src/index.ts')
const { neram } = mod

const F = 'YYYY-MM-DD HH:mm:ss.SSS Z'
const utc = (input: string, opts = {}) => neram(input, { zone: 'UTC', ...opts })
const out = (d: ReturnType<typeof neram>) => (d.isValid() ? d.format(F) : 'invalid')

describe('ISO week and ordinal dates', () => {
  test('week dates in extended and basic form', () => {
    assert.equal(out(utc('2026-W50-3')), '2026-12-09 00:00:00.000 +00:00')
    assert.equal(out(utc('2026W503')), '2026-12-09 00:00:00.000 +00:00')
    assert.equal(out(utc('2026-W50')), '2026-12-07 00:00:00.000 +00:00')
    assert.equal(out(utc('2026-W50-3T10:30+05:30')), '2026-12-09 05:00:00.000 +00:00')
  })

  test('week dates that cross a year', () => {
    assert.equal(out(utc('2020-W53-7')), '2021-01-03 00:00:00.000 +00:00')
    assert.equal(out(utc('2026-W01-1')), '2025-12-29 00:00:00.000 +00:00')
  })

  test('ordinal dates', () => {
    assert.equal(out(utc('2026-344')), '2026-12-10 00:00:00.000 +00:00')
    assert.equal(out(utc('2026344T08:00Z')), '2026-12-10 08:00:00.000 +00:00')
    assert.equal(out(utc('2024-366')), '2024-12-31 00:00:00.000 +00:00')
  })

  test('out-of-range weeks, weekdays and days are invalid', () => {
    for (const s of ['2026-W54', '2025-W53', '2026-W00', '2026-W50-8', '2026-W50-0', '2026-366', '2026-000']) {
      assert.equal(utc(s).isValid(), false, s)
    }
  })

  test('calendar dates still take the fast path', () => {
    assert.equal(out(utc('20261210')), '2026-12-10 00:00:00.000 +00:00')
    assert.equal(out(utc('2026-12-10T10:00Z')), '2026-12-10 10:00:00.000 +00:00')
  })
})

describe('email and HTTP dates', () => {
  test('RFC 5322 with a numeric offset', () => {
    assert.equal(out(utc('Thu, 10 Dec 2026 10:00:00 +0530')), '2026-12-10 04:30:00.000 +00:00')
    assert.equal(out(utc('10 Dec 2026 10:00 -0800')), '2026-12-10 18:00:00.000 +00:00')
  })

  test('the three forms RFC 9110 accepts', () => {
    const want = '2026-12-10 10:00:00.000 +00:00'
    assert.equal(out(utc('Thu, 10 Dec 2026 10:00:00 GMT')), want)
    assert.equal(out(utc('Thursday, 10-Dec-26 10:00:00 GMT')), want)
    assert.equal(out(utc('Thu Dec 10 10:00:00 2026')), want)
  })

  test('US zone names and two-digit years', () => {
    assert.equal(out(utc('10 Dec 2026 10:00 EST')), '2026-12-10 15:00:00.000 +00:00')
    assert.equal(out(utc('10 Dec 99 10:00 UT')), '1999-12-10 10:00:00.000 +00:00')
  })

  test('the same on every engine: no Date.parse involved', () => {
    assert.equal(out(utc('Thu, 10 Dec 2026 10:00:00 GMT', { fallback: false })), '2026-12-10 10:00:00.000 +00:00')
  })

  test('a weekday that does not match the date is invalid', () => {
    assert.equal(utc('Fri, 10 Dec 2026 10:00:00 GMT').isValid(), false)
  })
})

describe('fallback', () => {
  test('by default, text neram does not recognise is invalid instead of going to Date.parse', () => {
    assert.equal(utc('Dec 10 2026').isValid(), false)
    assert.equal(utc('12/10/2026').isValid(), false) // 10 December or 12 October? neram won't guess
    assert.equal(neram.tz('Dec 10 2026', 'UTC').isValid(), false)
    assert.equal(utc('2026-12-10').isValid(), true)
    assert.equal(utc('Thu, 10 Dec 2026 10:00:00 GMT').isValid(), true)
  })

  test('fallback: true sends it to Date.parse', () => {
    assert.equal(utc('Dec 10 2026', { fallback: true }).isValid(), true)
    assert.equal(neram.tz('Dec 10 2026', 'UTC', { fallback: true }).isValid(), true)
  })

  test('neram.config({ fallback: true }) sets the default', () => {
    try {
      neram.config({ fallback: true })
      assert.equal(utc('Dec 10 2026').isValid(), true)
      assert.equal(utc('Dec 10 2026', { fallback: false }).isValid(), false)
    } finally {
      neram.config({ fallback: false })
    }
  })
})

describe('format tokens that parse', () => {
  test('ISO week tokens: GGGG, WW, E', () => {
    assert.equal(out(utc('2026-W50-3', { format: 'GGGG-[W]WW-E' })), '2026-12-09 00:00:00.000 +00:00')
    assert.equal(out(utc('2026 W53 5 13:45', { format: 'GGGG [W]W E HH:mm' })), '2027-01-01 13:45:00.000 +00:00')
  })

  test('locale week tokens follow the locale, or weekStart', () => {
    // en (US): weeks start on Sunday. de: Monday, with ISO-style week 1.
    assert.equal(out(utc('2026 50', { format: 'gggg ww' })), '2026-12-06 00:00:00.000 +00:00')
    assert.equal(out(utc('2026 50', { format: 'gggg ww', locale: 'de' })), '2026-12-07 00:00:00.000 +00:00')
    assert.equal(out(utc('2026 50 3', { format: 'gggg ww d' })), '2026-12-09 00:00:00.000 +00:00')
    assert.equal(out(utc('2026 50', { format: 'gggg ww', weekStart: 1 })), '2026-12-07 00:00:00.000 +00:00')
  })

  test('quarter and day of the year', () => {
    assert.equal(out(utc('2026 Q3', { format: 'YYYY [Q]Q' })), '2026-07-01 00:00:00.000 +00:00')
    assert.equal(out(utc('2026 3rd', { format: 'YYYY Qo' })), '2026-07-01 00:00:00.000 +00:00')
    assert.equal(out(utc('2026-344', { format: 'YYYY-DDDD' })), '2026-12-10 00:00:00.000 +00:00')
    assert.equal(out(utc('2026 44', { format: 'YYYY DDD' })), '2026-02-13 00:00:00.000 +00:00')
  })

  test('fractions past milliseconds are cut, not rounded', () => {
    assert.equal(utc('10:00:00.123456', { format: 'HH:mm:ss.SSSSSS' }).millisecond(), 123)
    assert.equal(utc('10:00:00.9999', { format: 'HH:mm:ss.SSSS' }).millisecond(), 999)
    assert.equal(utc('10:00:00.029', { format: 'HH:mm:ss.SSS' }).millisecond(), 29)
  })

  test('fields out of range or disagreeing are invalid', () => {
    assert.equal(utc('2026-W54', { format: 'GGGG-[W]WW' }).isValid(), false)
    assert.equal(utc('2026-366', { format: 'YYYY-DDDD' }).isValid(), false)
    assert.equal(utc('2026-07 Q1', { format: 'YYYY-MM [Q]Q' }).isValid(), false)
  })

  test('every date token round-trips through format and strict parse', () => {
    const formats = ['YYYY-MM-DD', 'GGGG-WW-E', 'gggg-ww-d', 'YYYY-DDDD', 'YYYY-DDD', 'YYYY-Q-MM-DD', 'GGGG [W]W E HH:mm:ss.SSSSSS']
    for (const locale of ['en', 'de', 'ar-SA']) {
      // Every day of a year that starts mid-week, plus the turn of two others.
      const days = [...neram.range(utc('2026-12-20'), utc('2027-01-10'), { unit: 'day' }), ...neram.range(utc('2020-12-25'), utc('2021-01-06'), { unit: 'day' })]
      for (const d of days) {
        const local = d.locale(locale).add(13, 'hour').add(789, 'millisecond')
        for (const format of formats) {
          const text = local.format(format)
          const back = utc(text, { format, locale, strict: true })
          assert.ok(back.isValid(), `${locale} ${format} ${text}`)
          assert.equal(back.format(format), text, `${locale} ${format}`)
        }
      }
    }
  })
})

describe('week calculations', () => {
  const d = utc('2026-12-10T09:30')
  const D = 'YYYY-MM-DD ddd HH:mm'

  test('week() and isoWeek() set by whole weeks, keeping the weekday and time', () => {
    assert.equal(d.week(1).format(D), '2026-01-01 Thu 09:30')
    assert.equal(d.isoWeek(53).format(D), '2026-12-31 Thu 09:30')
    assert.equal(d.set('isoWeek', 1).format(D), '2026-01-01 Thu 09:30')
  })

  test('weekYear() and isoWeekYear() keep the week number and weekday', () => {
    assert.equal(d.weekYear(2020).format(D), '2020-12-10 Thu 09:30')
    assert.equal(d.isoWeekYear(2027).format(D), '2027-12-16 Thu 09:30')
    // ISO week 53 of 2026 becomes week 52 in 2027, which has no week 53.
    assert.equal(utc('2026-12-31T08:00').isoWeekYear(2027).format(D), '2027-12-30 Thu 08:00')
  })

  test('weeks in the year and in the week-year', () => {
    const e = utc('2025-12-29')
    assert.equal(e.isoWeekYear(), 2026)
    assert.equal(e.isoWeeksInYear(), 52)
    assert.equal(e.isoWeeksInISOWeekYear(), 53)
    assert.equal(e.weeksInYear(), 52)
    assert.equal(e.weeksInWeekYear(), 52)
    assert.equal(utc('2026-06-01', { locale: 'de' }).weeksInYear(), 53)
  })

  test('weekOfMonth is the row in a month calendar', () => {
    // December 2026 starts on a Tuesday.
    assert.deepEqual(['2026-12-01', '2026-12-05', '2026-12-06', '2026-12-31'].map((s) => utc(s).weekOfMonth()), [1, 1, 2, 5])
    assert.deepEqual(['2026-12-06', '2026-12-07'].map((s) => utc(s, { locale: 'de' }).weekOfMonth()), [1, 2])
    // November 2026 starts on a Sunday: six rows when weeks start on Monday.
    assert.equal(utc('2026-11-30', { locale: 'de' }).weekOfMonth(), 6)
    assert.equal(utc('2026-11-30', { weekStart: 0 }).weekOfMonth(), 5)
  })

  test('startOf and endOf isoWeek', () => {
    assert.equal(utc('2026-12-10').startOf('isoWeek').format(D), '2026-12-07 Mon 00:00')
    assert.equal(utc('2026-12-10').endOf('isoWeek').format('YYYY-MM-DD HH:mm:ss.SSS'), '2026-12-13 23:59:59.999')
  })

  test('invalid dates stay invalid', () => {
    const bad = neram(null)
    assert.equal(bad.isoWeekYear(2027).isValid(), false)
    assert.equal(bad.weekYear(2027).isValid(), false)
  })
})
