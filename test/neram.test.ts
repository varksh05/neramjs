import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import type { Neram } from '../src/index.ts'

// NERAM_DIST=1 runs the same suite against the compiled package in dist/.
const mod: typeof import('../src/index.ts') = await import(process.env.NERAM_DIST ? '../dist/index.js' : '../src/index.ts')
const { neram } = mod

// The npm script runs with TZ=UTC so "local" results are deterministic.
const NY = 'America/New_York'

describe('parsing', () => {
  test('ISO with offset is an exact instant', () => {
    assert.equal(neram('2026-12-04T10:00:00+05:30').toISOString(), '2026-12-04T04:30:00.000Z')
  })

  test('date-only strings are local midnight, not UTC (unlike Date)', () => {
    assert.equal(neram('2026-12-04', { zone: NY }).format(), '2026-12-04T00:00:00-05:00')
  })

  test('RFC 9557 zone annotation sets the zone', () => {
    const d = neram('2026-12-04T10:00[Asia/Tokyo]')
    assert.equal(d.timezone(), 'Asia/Tokyo')
    assert.equal(d.toISOString(), '2026-12-04T01:00:00.000Z')
  })

  test('nanosecond fractions are truncated to ms', () => {
    assert.equal(neram('2026-12-04T10:00:00.123456789Z').millisecond(), 123)
  })

  test('impossible dates are invalid instead of overflowing', () => {
    assert.equal(neram('2026-02-30').isValid(), false)
    assert.equal(neram('31/04/2026', 'DD/MM/YYYY').isValid(), false)
  })

  test('custom format with names and meridiem', () => {
    const d = neram('Friday, Dec 4th 2026 3:15 pm', 'dddd, MMM Do YYYY h:mm a')
    assert.deepEqual(d.toArray(), [2026, 11, 4, 15, 15, 0, 0])
  })

  test('multiple formats are tried in order', () => {
    const d = neram('2026/12/04', ['DD-MM-YYYY', 'YYYY/MM/DD'])
    assert.equal(d.format('YYYY-MM-DD'), '2026-12-04')
  })

  test('strict mode rejects partial matches', () => {
    assert.equal(neram('4/12/2026', 'DD/MM/YYYY', true).isValid(), false)
    assert.equal(neram('04/12/2026', 'DD/MM/YYYY', true).isValid(), true)
  })

  test('localized month names parse', () => {
    const d = neram('4 décembre 2026', 'D MMMM YYYY', 'fr')
    assert.equal(d.month(), 11)
  })

  test('object, array, Date, unix, Temporal-like inputs', () => {
    assert.equal(neram({ year: 2026, month: 11, date: 4 }).format('YYYY-MM-DD'), '2026-12-04')
    assert.equal(neram([2026, 11, 4, 9]).format('YYYY-MM-DD HH'), '2026-12-04 09')
    assert.equal(neram(new Date(0)).valueOf(), 0)
    assert.equal(neram.unix(1).valueOf(), 1000)
    const fake = { epochMilliseconds: 0, timeZoneId: 'Asia/Kolkata' }
    assert.equal(neram(fake).format('HH:mm'), '05:30')
  })

  test('the fast ISO parser agrees with the full parser', () => {
    const cases = [
      '2026-12-04', '2026-12-04T09:00', '2026-12-04T09:00:00', '2026-12-04 09:00:00', '2026-12-04t09:00:00z',
      '2026-12-04T09:00:00.1Z', '2026-12-04T09:00:00.123456789+05:30', '2026-12-04T09:00-08:00', '2024-02-29',
      '2026-02-29', '2026-13-01', '2026-12-04T24:00:00', '2026-12-04T24:00:01', '2026-12-04T23:60',
      '2026-12-04T09:00:60Z', '0099-01-01', '2026-12-04T09:00:00.Z', '2026-12-04T09:00:00+0530', '2026-12-04X',
    ]
    for (const c of cases) {
      // a leading space skips the fast path; the full parser trims it
      assert.equal(neram(c, { zone: NY }).valueOf(), neram(` ${c}`, { zone: NY }).valueOf(), c)
    }
  })

  test('null and garbage are invalid', () => {
    assert.equal(neram(null).isValid(), false)
    assert.equal(neram('not a date').isValid(), false)
    assert.equal(neram('nope').format(), 'Invalid Date')
    assert.equal(neram('nope').toJSON(), null)
  })
})

describe('formatting', () => {
  const d = neram('2026-12-04T09:05:03.007Z', { utc: true })

  test('Day.js tokens', () => {
    assert.equal(d.format('YYYY YY M MM MMM MMMM D DD Do d dd ddd dddd'), '2026 26 12 12 Dec December 4 04 4th 5 Fr Fri Friday')
    assert.equal(d.format('H HH h hh k m mm s ss SSS A a Z ZZ'), '9 09 9 09 9 5 05 3 03 007 AM am +00:00 +0000')
    assert.equal(d.format('[Today is] dddd'), 'Today is Friday')
  })

  test('extra tokens: ISO week, quarter, day of year', () => {
    assert.equal(d.format('GGGG-[W]WW-E Q Qo DDD DDDD'), '2026-W49-5 4 4th 338 338')
  })

  test('localized formats via Intl', () => {
    assert.equal(d.format('L'), '12/04/2026')
    assert.equal(d.locale('de').format('L'), '04.12.2026')
    assert.equal(d.format('LL'), 'December 4, 2026')
  })

  test('every Intl locale works with no locale files', () => {
    assert.equal(d.locale('ta').format('MMMM'), 'டிசம்பர்')
    assert.equal(d.locale('ja').format('dddd'), '金曜日')
    assert.equal(d.locale('es').format('dddd D [de] MMMM'), 'viernes 4 de diciembre')
  })

  test('toZonedISOString round-trips through the parser', () => {
    const z = neram('2026-12-04T10:00:00Z').tz('Asia/Kolkata')
    const s = z.toZonedISOString()
    assert.equal(s, '2026-12-04T15:30:00+05:30[Asia/Kolkata]')
    assert.ok(neram(s).isSame(z))
    assert.equal(neram(s).timezone(), 'Asia/Kolkata')
  })
})

describe('time zones', () => {
  test('convert an instant between zones', () => {
    const d = neram('2026-12-04T09:00:00Z')
    assert.equal(d.tz('Asia/Kolkata').format('HH:mm'), '14:30')
    assert.equal(d.tz(NY).format('HH:mm Z'), '04:00 -05:00')
    assert.equal(d.tz('Asia/Kathmandu').utcOffset(), 345)
  })

  test('keepLocalTime moves the instant', () => {
    const d = neram.tz('2026-12-04 09:00', 'Asia/Tokyo').tz(NY, true)
    assert.equal(d.format(), '2026-12-04T09:00:00-05:00')
  })

  test('skipped hour (spring forward) shifts forward', () => {
    assert.equal(neram.tz('2026-03-08 02:30', NY).format(), '2026-03-08T03:30:00-04:00')
  })

  test('repeated hour (fall back) picks the earlier instant', () => {
    assert.equal(neram.tz('2026-11-01 01:30', NY).format(), '2026-11-01T01:30:00-04:00')
  })

  test('adding a day across DST keeps the wall time; adding 24h does not', () => {
    const d = neram.tz('2026-03-07 12:00', NY)
    assert.equal(d.add(1, 'day').format('HH:mm'), '12:00')
    assert.equal(d.add(24, 'hour').format('HH:mm'), '13:00')
  })

  test('day diff across DST is a whole day', () => {
    const a = neram.tz('2026-03-08', NY)
    assert.equal(a.add(1, 'day').diff(a, 'day', true), 1)
  })

  test('startOf hour inside the repeated hour stays in that hour', () => {
    const second130 = neram('2026-11-01T06:30:00Z').tz(NY) // 01:30 EST (2nd time)
    assert.equal(second130.startOf('hour').toISOString(), '2026-11-01T06:00:00.000Z')
  })

  test('fixed offsets and isDST', () => {
    const d = neram('2026-07-01T12:00Z').utcOffset('+05:30')
    assert.equal(d.format('HH:mm Z'), '17:30 +05:30')
    assert.equal(neram('2026-07-01T12:00Z').tz(NY).isDST(), true)
    assert.equal(neram('2026-12-01T12:00Z').tz(NY).isDST(), false)
  })

  test('old zone names become current IANA names, so server and browser agree', () => {
    assert.equal(neram().tz('Asia/Calcutta').timezone(), 'Asia/Kolkata')
    assert.equal(neram().tz('Asia/Saigon').timezone(), 'Asia/Ho_Chi_Minh')
    assert.equal(neram('2026-12-04T10:00[Asia/Calcutta]').toZonedISOString(), '2026-12-04T10:00:00+05:30[Asia/Kolkata]')
    assert.doesNotMatch(neram.guess(), /^Asia\/Calcutta$/)
  })

  test('cached zone offsets equal uncached Intl offsets at every quarter hour of a year', async () => {
    const z: typeof import('../src/zone.ts') = await import(process.env.NERAM_DIST ? '../dist/zone.js' : '../src/zone.ts')
    const zones = ['America/New_York', 'Australia/Lord_Howe', 'America/Santiago', 'Asia/Tehran', 'Europe/Dublin', 'Pacific/Chatham']
    for (const zone of zones) {
      for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 15 * 60000) {
        if (z.offsetAt(t, zone) !== z.offsetAtUncached(t, zone)) assert.fail(`${zone} at ${new Date(t).toISOString()}`)
      }
      // and around each transition, minute by minute, starting from a cold cache for that day
      for (let t = Date.UTC(2026, 3, 5, 12) - 3 * 3600000; t < Date.UTC(2026, 3, 5, 12) + 3 * 3600000; t += 60000) {
        assert.equal(z.offsetAt(t, zone), z.offsetAtUncached(t, zone), `${zone} at ${new Date(t).toISOString()}`)
      }
    }
  })

  test("offsets read with 'longOffset' equal offsets from formatToParts, in every zone from 1800 to 2100", async () => {
    const z: typeof import('../src/zone.ts') = await import(process.env.NERAM_DIST ? '../dist/zone.js' : '../src/zone.ts')
    // a step of 97 days and a few seconds lands on every season and time of day; zones in 1800 have
    // local-mean-time offsets with seconds, such as Africa/Monrovia's -00:44:30, which test the rounding
    for (const zone of Intl.supportedValuesOf('timeZone')) {
      for (let t = Date.UTC(1800, 0, 1); t < Date.UTC(2100, 0, 1); t += 97 * 86400000 + 12345) {
        if (z.offsetAtUncached(t, zone) !== z.offsetFromParts(t, zone)) {
          assert.fail(`${zone} at ${new Date(t).toISOString()}: ${z.offsetAtUncached(t, zone)} ≠ ${z.offsetFromParts(t, zone)}`)
        }
      }
    }
  })

  test('unknown zones throw', () => {
    assert.throws(() => neram().tz('Mars/Olympus'), RangeError)
  })
})

describe('manipulation', () => {
  const d = neram('2026-01-31T10:00:00Z', { utc: true })

  test('month math clamps to the end of the month', () => {
    assert.equal(d.add(1, 'month').format('YYYY-MM-DD'), '2026-02-28')
    assert.equal(neram.utc('2024-02-29').add(1, 'year').format('YYYY-MM-DD'), '2025-02-28')
  })

  test('add accepts objects and ISO durations', () => {
    assert.equal(d.add({ months: 1, days: 2, hours: 3 }).format('YYYY-MM-DD HH'), '2026-03-02 13')
    assert.equal(d.add('P1DT12H').format('YYYY-MM-DD HH'), '2026-02-01 22')
    assert.equal(d.subtract(neram.duration(1, 'week')).format('YYYY-MM-DD'), '2026-01-24')
  })

  test('immutability', () => {
    const before = d.valueOf()
    d.add(5, 'year').set('month', 3).startOf('week')
    assert.equal(d.valueOf(), before)
  })

  test('startOf / endOf', () => {
    const x = neram.utc('2026-12-04T15:45:12.345')
    assert.equal(x.startOf('year').format(), '2026-01-01T00:00:00+00:00')
    assert.equal(x.startOf('quarter').format('YYYY-MM-DD'), '2026-10-01')
    assert.equal(x.endOf('month').format('YYYY-MM-DD HH:mm:ss.SSS'), '2026-12-31 23:59:59.999')
    assert.equal(x.startOf('week').format('ddd DD'), 'Sun 29')
    assert.equal(x.startOf('isoWeek').format('ddd DD'), 'Mon 30')
    assert.equal(x.locale('en-GB').startOf('week').format('ddd DD'), 'Mon 30')
    assert.equal(x.weekStart(6).startOf('week').format('ddd DD'), 'Sat 28')
  })

  test('round and clamp', () => {
    const x = neram.utc('2026-12-04T10:40')
    assert.equal(x.round('hour').format('HH:mm'), '11:00')
    assert.equal(x.round('day').format('DD'), '04')
    assert.equal(x.clamp('2026-12-05', '2026-12-31').format('YYYY-MM-DD'), '2026-12-05')
  })

  test('setters', () => {
    const x = neram.utc('2026-03-31')
    assert.equal(x.month(1).format('YYYY-MM-DD'), '2026-02-28')
    assert.equal(x.set({ year: 2030, hour: 7 }).format('YYYY-MM-DD HH'), '2030-03-31 07')
    assert.equal(x.isoWeekday(1).format('ddd YYYY-MM-DD'), 'Mon 2026-03-30')
    assert.equal(x.dayOfYear(1).format('YYYY-MM-DD'), '2026-01-01')
  })
})

describe('query & diff', () => {
  test('diff by unit, Day.js compatible month math', () => {
    const a = neram.utc('2026-12-04')
    assert.equal(a.diff('2026-01-04', 'month'), 11)
    assert.equal(a.diff('2025-12-05', 'year'), 0)
    assert.equal(a.diff('2025-12-04', 'year'), 1)
    assert.equal(neram.utc('2026-02-15').diff('2026-01-01', 'month', true).toFixed(4), '1.4516')
    assert.equal(a.diff('2026-12-01T12:00', 'day', true), 2.5)
  })

  test('durationTo is calendar-precise', () => {
    assert.equal(neram.utc('2024-02-29').durationTo(neram.utc('2026-12-04T10:00')).toISOString(), 'P2Y9M5DT10H')
    assert.equal(neram.utc('2026-12-04').durationTo(neram.utc('2026-12-01')).toISOString(), '-P3D')
  })

  test('comparisons with granularity', () => {
    const a = neram.utc('2026-12-04T10:00')
    assert.ok(a.isSame('2026-12-04T23:59', 'day'))
    assert.ok(a.isBefore('2027-01-01', 'year'))
    assert.ok(!a.isAfter('2026-12-04T00:00', 'day'))
    assert.ok(a.isBetween('2026-12-04', '2026-12-05'))
    assert.ok(a.isBetween('2026-12-04T10:00', '2026-12-05', undefined, '[)'))
  })

  test('week numbers: ISO vs locale', () => {
    const jan1 = neram.utc('2027-01-01') // Friday
    assert.equal(jan1.isoWeek(), 53)
    assert.equal(jan1.isoWeekYear(), 2026)
    assert.equal(jan1.week(), 1) // en-US: week containing Jan 1
    assert.equal(neram.utc('2026-06-01').isoWeeksInYear(), 53)
  })

  test('min / max / sort / range', () => {
    assert.equal(neram.min('2026-01-02', '2025-05-05', 'bad')!.year(), 2025)
    assert.equal(neram.max(['2026-01-02', '2025-05-05'])!.year(), 2026)
    assert.deepEqual(neram.sort(['2026-03-01', '2026-01-01']).map((d) => d.month()), [0, 2])
    assert.equal(neram.range('2026-12-01', '2026-12-07').length, 7)
    assert.equal(neram.range('2026-01-31', '2026-06-30', { unit: 'month' }).map((d) => d.format('MM-DD')).join(' '),
      '01-31 02-28 03-31 04-30 05-31 06-30')
  })
})

describe('relative time & calendar', () => {
  const now = neram.utc('2026-12-04T12:00')

  test('from / to with Intl wording', () => {
    assert.equal(now.add(3, 'day').from(now), 'in 3 days')
    assert.equal(now.subtract(1, 'day').from(now), 'yesterday')
    assert.equal(now.subtract(10, 'second').from(now), '10 seconds ago')
    assert.equal(now.subtract(2, 'month').from(now), '2 months ago')
    assert.equal(now.subtract(3, 'year').from(now), '3 years ago')
    assert.equal(now.to(now.add(5, 'hour')), 'in 5 hours')
  })

  test('styles, numeric, suffix, locale', () => {
    const past = now.subtract(3, 'hour')
    assert.equal(past.from(now, { style: 'short' }), '3 hr. ago')
    assert.equal(past.from(now, { withoutSuffix: true }), '3 hours')
    assert.equal(now.subtract(1, 'day').from(now, { numeric: 'always' }), '1 day ago')
    assert.equal(past.from(now, { locale: 'de' }), 'vor 3 Stunden')
  })

  test('calendar', () => {
    assert.equal(now.add(1, 'day').hour(15).calendar(now), 'Tomorrow at 3:00 PM')
    assert.equal(now.calendar(now), 'Today at 12:00 PM')
    assert.equal(now.subtract(3, 'day').calendar(now), 'Last Tuesday at 12:00 PM')
    assert.equal(now.add(30, 'day').calendar(now), '01/03/2027')
  })
})

describe('business days', () => {
  const fri = neram.utc('2026-12-04')

  test('skip weekends and holidays', () => {
    assert.equal(fri.addBusinessDays(1).format('ddd DD'), 'Mon 07')
    assert.equal(fri.addBusinessDays(3, { holidays: ['2026-12-08'] }).format('ddd DD'), 'Thu 10')
    assert.equal(fri.subtractBusinessDays(5).format('ddd DD'), 'Fri 27')
    assert.equal(fri.businessDaysUntil('2026-12-31', { holidays: ['2026-12-25'] }), 18)
  })

  test('locale weekends (Fri–Sat in Saudi Arabia)', () => {
    assert.equal(fri.isWeekend(), false)
    assert.equal(fri.locale('ar-SA').isWeekend(), true)
    assert.equal(neram.utc('2026-12-06').locale('ar-SA').isBusinessDay(), true)
  })
})

describe('durations', () => {
  test('ISO round trip', () => {
    const d = neram.duration('P1Y2M3DT4H5M6.5S')
    assert.equal(d.toISOString(), 'P1Y2M3DT4H5M6.5S')
    assert.equal(d.milliseconds, 500)
    assert.equal(neram.duration(0).toISOString(), 'PT0S')
    assert.throws(() => neram.duration('P'), RangeError)
  })

  test('conversion and normalize', () => {
    const d = neram.duration(90, 'minutes')
    assert.equal(d.asHours(), 1.5)
    assert.deepEqual(d.normalize().toObject(), {
      years: 0, months: 0, weeks: 0, days: 0, hours: 1, minutes: 30, seconds: 0, milliseconds: 0,
    })
    assert.equal(neram.duration({ months: 14 }).normalize().toISOString(), 'P1Y2M')
  })

  test('humanize, format, toLocaleString', () => {
    assert.equal(neram.duration(2, 'hours').humanize(), '2 hours')
    assert.equal(neram.duration(2, 'hours').humanize(true), 'in 2 hours')
    assert.equal(neram.duration(-3, 'days').humanize(true), '3 days ago')
    assert.equal(neram.duration(5025000).format('H[h] mm[m] ss[s]'), '1h 23m 45s')
    // Weeks fold into days; there is no week token.
    assert.equal(neram.duration({ weeks: 1, days: 3 }).format('D'), '10')
    assert.match(neram.duration({ hours: 1, minutes: 30 }).toLocaleString('en'), /1 hour,? (and )?30 minutes/)
  })

  test('arithmetic', () => {
    const d = neram.duration({ hours: 2 }).add(30, 'minutes').subtract({ hours: 1 })
    assert.equal(d.asMinutes(), 90)
    assert.equal(neram.duration(-5, 'm').abs().asMinutes(), 5)
  })
})

describe('config & plugins', () => {
  test('global locale and week start', () => {
    neram.config({ locale: 'fr', weekStart: 1 })
    try {
      const d = neram.utc('2026-12-04')
      assert.equal(d.format('dddd'), 'vendredi')
      assert.equal(d.startOf('week').format('DD'), '30')
    } finally {
      neram.config({ locale: 'en', weekStart: undefined })
    }
  })

  test('Day.js-style plugins extend the prototype', () => {
    const plugin = (_o: unknown, cls: typeof Neram) => {
      ;(cls.prototype as unknown as { isFriday(): boolean }).isFriday = function (this: Neram) {
        return this.day() === 5
      }
    }
    neram.extend(plugin)
    assert.equal((neram.utc('2026-12-04') as unknown as { isFriday(): boolean }).isFriday(), true)
  })

  test('JSON and primitives', () => {
    const d = neram.utc('2026-12-04')
    assert.equal(JSON.stringify({ d }), '{"d":"2026-12-04T00:00:00.000Z"}')
    assert.equal(+d, d.valueOf())
    assert.equal(`${d}`, 'Fri, 04 Dec 2026 00:00:00 GMT')
  })
})

describe('localeData (Day.js-compatible)', () => {
  test('global: lists, firstDayOfWeek, single names for a date', () => {
    const ld = neram.localeData()
    assert.equal(ld.name, 'en')
    assert.equal(ld.firstDayOfWeek(), 0)
    assert.equal(ld.months().length, 12)
    assert.equal(ld.months()[0], 'January')
    assert.deepEqual(ld.weekdaysMin(), ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'])
    const d = neram.utc('2026-12-04') // a Friday
    assert.equal(ld.months(d), 'December')
    assert.equal(ld.monthsShort(d), 'Dec')
    assert.equal(ld.weekdays(d), 'Friday')
    assert.equal(ld.weekdaysShort(d), 'Fri')
    assert.equal(ld.weekdaysMin(d), 'Fr')
  })

  test('follows the default locale and accepts a locale argument', () => {
    neram.locale('de')
    try {
      assert.equal(neram.localeData().months()[2], 'März')
      assert.equal(neram.localeData().firstDayOfWeek(), 1)
    } finally {
      neram.locale('en')
    }
    assert.equal(neram.localeData('en-GB').firstDayOfWeek(), 1)
    assert.equal(neram.localeData('ar-SA').firstDayOfWeek(), 0)
  })

  test('instance localeData uses the value\'s own locale', () => {
    const d = neram.utc('2026-12-04').locale('fr')
    const ld = d.localeData()
    assert.equal(ld.name, 'fr')
    assert.equal(ld.firstDayOfWeek(), 1)
    assert.equal(ld.months(d), 'décembre')
    assert.equal(ld.weekdays(d), 'vendredi')
    assert.equal(neram.utc('2026-12-04').localeData().name, 'en')
  })

  test('a date in another zone names its own wall-clock month and day', () => {
    const d = neram('2026-12-31T20:00:00Z').tz('Asia/Tokyo') // already Jan 1 in Tokyo
    assert.equal(d.localeData().months(d), 'January')
    assert.equal(d.localeData().weekdays(d), 'Friday')
  })

  test('returned lists are copies, so callers cannot corrupt the cache', () => {
    const list = neram.localeData().months()
    list[0] = 'changed'
    assert.equal(neram.localeData().months()[0], 'January')
    assert.equal(neram.utc('2026-01-05').format('MMMM'), 'January')
    const weekend = neram.localeData().week().weekend
    neram.localeData().week().weekend.push(3)
    assert.deepEqual(neram.localeData().week().weekend, weekend)
    assert.equal(weekend.length, 2)
  })

  test('meridiem, ordinal and week rules', () => {
    const ld = neram.localeData()
    assert.equal(ld.meridiem(9), 'AM')
    assert.equal(ld.meridiem(15, 0, true), 'pm')
    assert.equal(ld.ordinal(2), '2nd')
    assert.deepEqual(neram.localeData('ar-SA').week(), { firstDay: 0, minimalDays: 1, weekend: [5, 6] })
  })

  test('works with Day.js-shaped objects', () => {
    const fake = { month: () => 4, day: () => 1 }
    assert.equal(neram.localeData().months(fake), 'May')
    assert.equal(neram.localeData().weekdays(fake), 'Monday')
  })
})
