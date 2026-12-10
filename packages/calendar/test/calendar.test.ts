import { test } from 'node:test'
import assert from 'node:assert/strict'
import { neram } from 'neramjs'
const { monthGrid, zoneInfo, transitions, isValidZone, isValidLocale } = await import(process.env.CALENDAR_DIST ? '../dist/index.js' : '../src/index.ts')

const rows = (g) => g.weeks.map((w) => w.map((d) => d.day).join(' '))

test('monthGrid: Monday-first for en-GB, Sunday-first for en-US, Saturday-first for ar-EG', () => {
  const gb = monthGrid('2026-12-10', { locale: 'en-GB', zone: 'UTC' })
  assert.deepEqual(rows(gb), ['30 1 2 3 4 5 6', '7 8 9 10 11 12 13', '14 15 16 17 18 19 20', '21 22 23 24 25 26 27', '28 29 30 31 1 2 3'])
  assert.equal(gb.weekStart, 1)
  assert.deepEqual(gb.weekdays.map((w) => w.short), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  assert.deepEqual(gb.weekNumbers, [49, 50, 51, 52, 53])
  const us = monthGrid('2026-12-10', { locale: 'en-US', zone: 'UTC' })
  assert.equal(us.weeks[0][0].key, '2026-11-29')
  assert.deepEqual(us.weekdays.map((w) => w.day), [0, 1, 2, 3, 4, 5, 6])
  const eg = monthGrid('2026-12-10', { locale: 'ar-EG', zone: 'UTC' })
  assert.equal(eg.weekStart, 6)
  assert.deepEqual([...new Set(eg.days.filter((d) => d.isWeekend).map((d) => d.weekday))].sort(), [5, 6])
})

test('monthGrid: inMonth, today, weekends, fixed weeks and the flat list', () => {
  const g = monthGrid('2026-02-01', { zone: 'UTC', locale: 'en-US', now: '2026-02-14T23:30' })
  assert.equal(g.weeks.length, 4) // February 2026 starts on Sunday and has 28 days
  assert.ok(g.days.every((d) => d.inMonth))
  assert.deepEqual(g.days.filter((d) => d.isToday).map((d) => d.key), ['2026-02-14'])
  assert.deepEqual(g.days.filter((d) => d.isWeekend).map((d) => d.weekday).slice(0, 2), [0, 6])
  const fixed = monthGrid('2026-02-01', { zone: 'UTC', locale: 'en-US', fixedWeeks: true })
  assert.equal(fixed.weeks.length, 6)
  assert.equal(fixed.days.length, 42)
  assert.equal(fixed.days.at(-1).key, '2026-03-14')
  assert.equal(fixed.days.filter((d) => !d.inMonth).length, 14)
  assert.deepEqual(monthGrid('2026-12-10', { zone: 'UTC', weekStart: 3, weekend: [3] }).days.filter((d) => d.isWeekend).length, 6) // 6 rows, Wednesday first
})

test('monthGrid: each day is an Interval in the zone, 23 or 25 hours on DST days', () => {
  const g = monthGrid('2026-03-01', { zone: 'America/New_York' })
  const day = (key) => g.days.find((d) => d.key === key)
  assert.equal(day('2026-03-08').interval.length('hour'), 23)
  assert.equal(day('2026-03-09').interval.length('hour'), 24)
  assert.equal(day('2026-03-09').date.format('YYYY-MM-DDTHH:mmZ'), '2026-03-09T00:00-04:00')
  assert.equal(monthGrid('2026-11-01', { zone: 'America/New_York' }).days.find((d) => d.key === '2026-11-01').interval.length('hour'), 25)
  assert.ok(g.interval.engulfs(day('2026-03-31').interval))
  assert.ok(!g.interval.contains(g.days[0].date) || g.days[0].inMonth)
  assert.equal(g.range.start.valueOf(), g.days[0].date.valueOf())
  assert.equal(g.range.end.valueOf(), g.days.at(-1).interval.end.valueOf())
})

test('monthGrid: days that start at 01:00 because DST begins at midnight', () => {
  // Chile moves clocks forward at 24:00 on the first Saturday of September.
  const g = monthGrid('2026-09-01', { zone: 'America/Santiago' })
  const d = g.days.find((x) => x.key === '2026-09-06')
  assert.equal(d.date.format('HH:mm'), '01:00')
  assert.equal(d.interval.length('hour'), 23)
})

test('monthGrid: zone and locale come from a Neram input; previous() and next() keep them', () => {
  const g = monthGrid(neram.tz('2026-12-31 23:30', 'Asia/Kolkata').locale('ta'))
  assert.equal(g.zone, 'Asia/Kolkata')
  assert.equal(g.locale, 'ta')
  assert.equal(g.month, 11)
  assert.equal(g.weekdays[0].name, 'ஞாயிறு')
  const n = g.next()
  assert.deepEqual([n.year, n.month, n.zone, n.locale], [2027, 0, 'Asia/Kolkata', 'ta'])
  const p = monthGrid('2026-01-15', { zone: 'UTC' }).previous()
  assert.deepEqual([p.year, p.month], [2025, 11])
  assert.ok(Object.isFrozen(g) && Object.isFrozen(g.days[0]) && Object.isFrozen(g.weeks[0]))
})

test('monthGrid: bad input throws RangeError', () => {
  assert.throws(() => monthGrid('not a date', { zone: 'UTC' }), RangeError)
  assert.throws(() => monthGrid('2026-12-10', { weekStart: 7 }), RangeError)
  assert.throws(() => monthGrid('2026-12-10', { weekend: [1.5] }), RangeError)
  assert.throws(() => monthGrid('2026-12-10', { zone: 'Bad/Zone' }), RangeError)
})

test('transitions: DST starts and ends with the wall clock either side', () => {
  const list = transitions('America/New_York', '2026-01-01', '2027-01-01')
  assert.deepEqual(list.map((t) => [t.at.toISOString(), t.offsetBefore, t.offsetAfter, t.direction, t.wallBefore, t.wallAfter]), [
    ['2026-03-08T07:00:00.000Z', -300, -240, 'forward', '2026-03-08T02:00:00', '2026-03-08T03:00:00'],
    ['2026-11-01T06:00:00.000Z', -240, -300, 'back', '2026-11-01T02:00:00', '2026-11-01T01:00:00'],
  ])
  assert.equal(list[0].at.timezone(), 'America/New_York')
  assert.equal(list[0].at.format('HH:mm'), '03:00')
})

test('transitions: half-hour changes, southern hemisphere, standard-time changes, none', () => {
  assert.deepEqual(transitions('Australia/Lord_Howe', '2026-01-01', '2027-01-01').map((t) => [t.wallBefore, t.offsetAfter - t.offsetBefore]), [
    ['2026-04-05T02:00:00', -30],
    ['2026-10-04T02:00:00', 30],
  ])
  assert.deepEqual(transitions('Asia/Kolkata', '2000-01-01', '2026-01-01'), [])
  assert.deepEqual(transitions('UTC', '2026-01-01', '2027-01-01'), [])
  // Samoa skipped 30 December 2011 by moving from UTC-10 to UTC+14.
  assert.deepEqual(transitions('Pacific/Apia', '2011-12-29', '2012-01-01').map((t) => [t.wallBefore, t.wallAfter, t.offsetAfter - t.offsetBefore]), [
    ['2011-12-30T00:00:00', '2011-12-31T00:00:00', 1440],
  ])
  // Brazil stopped daylight saving in 2019.
  assert.deepEqual(transitions('America/Sao_Paulo', '2019-01-01', '2026-01-01').map((t) => t.wallBefore), ['2019-02-17T00:00:00'])
})

test('transitions: the range is half-open and must be sane', () => {
  assert.equal(transitions('Europe/London', '2026-03-29T01:00Z', '2026-03-29T02:00Z').length, 1)
  assert.equal(transitions('Europe/London', '2026-03-29T01:00:01Z', '2026-03-29T02:00Z').length, 0)
  assert.equal(transitions('Europe/London', '2026-03-28T00:00Z', '2026-03-29T01:00Z').length, 0)
  assert.deepEqual(transitions('Europe/London', '2027-01-01', '2026-01-01'), [])
  assert.throws(() => transitions('Bad/Zone', '2026-01-01', '2027-01-01'), RangeError)
  assert.throws(() => transitions('UTC', 'nope', '2027-01-01'), RangeError)
  assert.throws(() => transitions('UTC', '0001-01-01', '9999-01-01'), RangeError)
})

test('zoneInfo: offsets, DST and the changes either side', () => {
  const ny = zoneInfo('America/New_York', '2026-12-10T12:00:00Z')
  assert.equal(ny.zone, 'America/New_York')
  assert.equal(ny.offset, -300)
  assert.equal(ny.offsetText, '-05:00')
  assert.equal(ny.abbreviation, 'EST')
  assert.equal(ny.name, 'Eastern Standard Time')
  assert.equal(ny.isDST, false)
  assert.equal(ny.usesDST, true)
  assert.equal(ny.standardOffset, -300)
  assert.equal(ny.daylightOffset, -240)
  assert.equal(ny.previous.at.toISOString(), '2026-11-01T06:00:00.000Z')
  assert.equal(ny.next.at.toISOString(), '2027-03-14T07:00:00.000Z')
  assert.equal(ny.at.format('YYYY-MM-DD HH:mm'), '2026-12-10 07:00')

  const summer = zoneInfo('Europe/Paris', '2026-07-01T12:00:00Z')
  assert.deepEqual([summer.isDST, summer.offset, summer.standardOffset, summer.daylightOffset], [true, 120, 60, 120])

  const sydney = zoneInfo('Australia/Sydney', '2026-12-10')
  assert.deepEqual([sydney.isDST, sydney.standardOffset, sydney.daylightOffset, sydney.next.direction], [true, 600, 660, 'back'])
})

test('zoneInfo: no DST, aliases, the moment of a change, and the search window', () => {
  const k = zoneInfo('Asia/Calcutta', '2026-12-10')
  assert.deepEqual([k.zone, k.offset, k.usesDST, k.daylightOffset, k.previous, k.next], ['Asia/Kolkata', 330, false, null, null, null])
  assert.equal(zoneInfo('+05:30', '2026-12-10').offset, 330)
  const at = zoneInfo('America/New_York', '2026-03-08T07:00:00Z')
  assert.equal(at.previous.at.toISOString(), '2026-03-08T07:00:00.000Z') // at or before
  assert.equal(at.next.at.toISOString(), '2026-11-01T06:00:00.000Z')
  assert.equal(zoneInfo('America/New_York', '2026-12-10', { searchYears: 0.1 }).next, null)
  assert.throws(() => zoneInfo('America/New_York', '2026-12-10', { searchYears: -1 }), RangeError)
  assert.throws(() => zoneInfo('Nope/Nope'), RangeError)
  const now = zoneInfo('UTC')
  assert.ok(Math.abs(now.at.valueOf() - Date.now()) < 5000)
})

test('isValidZone and isValidLocale never throw', () => {
  for (const z of ['UTC', 'local', 'Asia/Kolkata', 'Asia/Calcutta', '+05:30', 'America/Argentina/Buenos_Aires']) assert.equal(isValidZone(z), true, z)
  for (const z of ['Bad/Zone', '', 'asia kolkata', null, 5, undefined, {}]) assert.equal(isValidZone(z), false, String(z))
  for (const l of ['en', 'en-GB', 'ta', 'zh-Hant-TW', 'de-u-co-phonebk']) assert.equal(isValidLocale(l), true, l)
  for (const l of ['xx-!!', '', 'en_GB_', null, 42]) assert.equal(isValidLocale(l), false, String(l))
})
