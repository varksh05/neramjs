import { test } from 'node:test'
import assert from 'node:assert/strict'
import { neram } from 'neramjs'
const { parseDate, findDates, Context, en } = await import(process.env.NATURAL_DIST ? '../dist/index.js' : '../src/index.ts')

// Thursday 10 December 2026, 09:00 in Kolkata.
const OPTS = { ref: '2026-12-10 09:00', zone: 'Asia/Kolkata', locale: 'en-GB' }
const one = (text, opts = {}) => {
  const r = parseDate(text, { ...OPTS, ...opts })
  if (!r) return null
  const f = (d) => d.locale('en').format('ddd YYYY-MM-DD HH:mm')
  const when = r.date ? f(r.date) : `${f(r.interval.start)} → ${f(r.interval.end)}`
  return `${when} ${r.grain}${r.ambiguous ? ' ?' : ''}`
}

test('days: today, tomorrow, weekdays with this, next, last and coming', () => {
  assert.equal(one('today'), 'Thu 2026-12-10 00:00 day')
  assert.equal(one('tomorrow'), 'Fri 2026-12-11 00:00 day')
  assert.equal(one('yesterday'), 'Wed 2026-12-09 00:00 day')
  assert.equal(one('the day after tomorrow'), 'Sat 2026-12-12 00:00 day')
  assert.equal(one('day before yesterday'), 'Tue 2026-12-08 00:00 day')
  assert.equal(one('friday'), 'Fri 2026-12-11 00:00 day')
  assert.equal(one('this fri'), 'Fri 2026-12-11 00:00 day')
  assert.equal(one('thursday'), 'Thu 2026-12-10 00:00 day') // today counts
  assert.equal(one('coming thursday'), 'Thu 2026-12-17 00:00 day')
  assert.equal(one('last friday'), 'Fri 2026-12-04 00:00 day')
  assert.equal(one('next mon'), 'Mon 2026-12-14 00:00 day')
  // "next friday" could mean tomorrow or the week after: the week after, flagged.
  assert.equal(one('next friday'), 'Fri 2026-12-18 00:00 day ?')
  // With weeks starting on Sunday, next Monday is still 14 December, and not ambiguous.
  assert.equal(one('next mon', { locale: 'en-US' }), 'Mon 2026-12-14 00:00 day')
})

test('relative: in 3 days, 2 hours ago, a fortnight from now, now', () => {
  assert.equal(one('in 3 days'), 'Sun 2026-12-13 00:00 day')
  assert.equal(one('in a week'), 'Thu 2026-12-17 00:00 day')
  assert.equal(one('in two weeks at 5pm'), 'Thu 2026-12-24 17:00 time')
  assert.equal(one('3 days ago'), 'Mon 2026-12-07 00:00 day')
  assert.equal(one('a fortnight from now'), 'Thu 2026-12-24 00:00 day')
  assert.equal(one('in 2 hours'), 'Thu 2026-12-10 11:00 instant')
  assert.equal(one('45 minutes ago'), 'Thu 2026-12-10 08:15 instant')
  assert.equal(one('in half an hour'), 'Thu 2026-12-10 09:30 instant')
  assert.equal(one('right now'), 'Thu 2026-12-10 09:00 instant')
  assert.equal(one('in 1 month'), 'Sun 2027-01-10 00:00 day')
})

test('times: am/pm, 24-hour, noon, midnight, o\'clock; bare hours are ambiguous', () => {
  assert.equal(one('3pm'), 'Thu 2026-12-10 15:00 time')
  assert.equal(one('3:30 p.m.'), 'Thu 2026-12-10 15:30 time')
  assert.equal(one('15:45'), 'Thu 2026-12-10 15:45 time')
  assert.equal(one('8am'), 'Fri 2026-12-11 08:00 time') // already past: tomorrow
  assert.equal(one('8am', { forwardDate: false }), 'Thu 2026-12-10 08:00 time')
  assert.equal(one('noon'), 'Thu 2026-12-10 12:00 time')
  assert.equal(one('midnight'), 'Fri 2026-12-11 00:00 time ?')
  assert.equal(one('at 9'), 'Thu 2026-12-10 09:00 time ?')
  assert.equal(one('at 4'), 'Thu 2026-12-10 16:00 time ?')
  assert.equal(one('at 5 o\'clock'), 'Thu 2026-12-10 17:00 time ?')
  assert.equal(one('12am'), 'Fri 2026-12-11 00:00 time')
  assert.equal(one('12pm'), 'Thu 2026-12-10 12:00 time')
  assert.equal(one('9 in the evening'), 'Thu 2026-12-10 21:00 time')
  assert.equal(one('13pm'), null)
  assert.equal(one('25:00'), null)
})

test('day and time together, either order', () => {
  assert.equal(one('tomorrow at 3pm'), 'Fri 2026-12-11 15:00 time')
  assert.equal(one('tomorrow 9:30 pm'), 'Fri 2026-12-11 21:30 time')
  assert.equal(one('fri @ 10am'), 'Fri 2026-12-11 10:00 time')
  assert.equal(one('3pm tomorrow'), 'Fri 2026-12-11 15:00 time')
  assert.equal(one('at 9 on monday'), 'Mon 2026-12-14 09:00 time ?')
  assert.equal(one('tonight'), 'Thu 2026-12-10 20:00 time')
  assert.equal(one('tonight at 9'), 'Thu 2026-12-10 21:00 time')
  assert.equal(one('tomorrow morning'), 'Fri 2026-12-11 09:00 time')
  assert.equal(one('sat evening'), 'Sat 2026-12-12 18:00 time')
  assert.equal(one('this afternoon'), 'Thu 2026-12-10 14:00 time')
  assert.equal(one('friday at 9 in the morning'), 'Fri 2026-12-11 09:00 time')
})

test('time ranges: fri 2–4pm, 11-1pm, overnight, from/between', () => {
  assert.equal(one('fri 2–4pm'), 'Fri 2026-12-11 14:00 → Fri 2026-12-11 16:00 time')
  assert.equal(one('fri 2pm - 4:30pm'), 'Fri 2026-12-11 14:00 → Fri 2026-12-11 16:30 time')
  assert.equal(one('fri 2-4'), 'Fri 2026-12-11 14:00 → Fri 2026-12-11 16:00 time ?')
  assert.equal(one('11-1pm'), 'Thu 2026-12-10 11:00 → Thu 2026-12-10 13:00 time')
  assert.equal(one('10pm-2am'), 'Thu 2026-12-10 22:00 → Fri 2026-12-11 02:00 time')
  assert.equal(one('friday from 2 to 4pm'), 'Fri 2026-12-11 14:00 → Fri 2026-12-11 16:00 time')
  assert.equal(one('from 9am to 5pm tomorrow'), 'Fri 2026-12-11 09:00 → Fri 2026-12-11 17:00 time')
  assert.equal(one('between 2 and 4pm tomorrow'), 'Fri 2026-12-11 14:00 → Fri 2026-12-11 16:00 time')
  assert.equal(one('tomorrow between 10 and 11:30am'), 'Fri 2026-12-11 10:00 → Fri 2026-12-11 11:30 time')
  assert.equal(one('9:30-11'), 'Thu 2026-12-10 09:30 → Thu 2026-12-10 11:00 time')
})

test('calendar dates: month names, ordinals, numeric in the locale\'s order, ISO', () => {
  assert.equal(one('dec 25'), 'Fri 2026-12-25 00:00 day')
  assert.equal(one('December 25th, 2027'), 'Sat 2027-12-25 00:00 day')
  assert.equal(one('25 dec'), 'Fri 2026-12-25 00:00 day')
  assert.equal(one('25th of December at 6pm'), 'Fri 2026-12-25 18:00 time')
  assert.equal(one('jan 5'), 'Tue 2027-01-05 00:00 day') // already past this year
  assert.equal(one('dec 1', { forwardDate: false }), 'Tue 2026-12-01 00:00 day')
  assert.equal(one('the 15th'), 'Tue 2026-12-15 00:00 day')
  assert.equal(one('the 5th'), 'Tue 2027-01-05 00:00 day')
  assert.equal(one('03/04'), 'Sat 2027-04-03 00:00 day ?') // en-GB: day first
  assert.equal(one('03/04', { locale: 'en-US' }), 'Thu 2027-03-04 00:00 day ?')
  assert.equal(one('25/12'), 'Fri 2026-12-25 00:00 day')
  assert.equal(one('12/25/27', { locale: 'en-US' }), 'Sat 2027-12-25 00:00 day')
  assert.equal(one('2026-12-25 at 14:30'), 'Fri 2026-12-25 14:30 time')
  assert.equal(one('monday, dec 14'), 'Mon 2026-12-14 00:00 day')
  assert.equal(one('friday, dec 14'), 'Mon 2026-12-14 00:00 day ?') // the date wins; the weekday disagrees
  assert.equal(one('feb 30'), null)
  assert.equal(one('31/04/2027'), null)
})

test('periods: weeks, months, weekends, edges of periods', () => {
  assert.equal(one('next week'), 'Mon 2026-12-14 00:00 → Mon 2026-12-21 00:00 week')
  assert.equal(one('this week', { locale: 'en-US' }), 'Sun 2026-12-06 00:00 → Sun 2026-12-13 00:00 week')
  assert.equal(one('last month'), 'Sun 2026-11-01 00:00 → Tue 2026-12-01 00:00 month')
  assert.equal(one('next year'), 'Fri 2027-01-01 00:00 → Sat 2028-01-01 00:00 year')
  assert.equal(one('this weekend'), 'Sat 2026-12-12 00:00 → Mon 2026-12-14 00:00 day')
  assert.equal(one('next weekend'), 'Sat 2026-12-19 00:00 → Mon 2026-12-21 00:00 day ?')
  assert.equal(one('this weekend', { ref: '2026-12-13 10:00' }), 'Sat 2026-12-12 00:00 → Mon 2026-12-14 00:00 day')
  // The weekend follows the locale: Friday and Saturday in Egypt.
  assert.equal(one('this weekend', { locale: 'ar-EG' }), 'Fri 2026-12-11 00:00 → Sun 2026-12-13 00:00 day')
  assert.equal(one('in march'), 'Mon 2027-03-01 00:00 → Thu 2027-04-01 00:00 month')
  assert.equal(one('may 2027'), 'Sat 2027-05-01 00:00 → Tue 2027-06-01 00:00 month')
  assert.equal(one('end of month'), 'Thu 2026-12-31 00:00 day')
  assert.equal(one('end of next week'), 'Sun 2026-12-20 00:00 day')
  assert.equal(one('start of next month'), 'Fri 2027-01-01 00:00 day')
  assert.equal(one('end of the year'), 'Thu 2026-12-31 00:00 day')
  assert.equal(parseDate('end of day', OPTS).date.format('HH:mm:ss.SSS'), '23:59:59.999')
})

test('day ranges: mon to wed, dec 24-26, across a year end', () => {
  assert.equal(one('mon to wed'), 'Mon 2026-12-14 00:00 → Thu 2026-12-17 00:00 day')
  assert.equal(one('from friday until sunday'), 'Fri 2026-12-11 00:00 → Mon 2026-12-14 00:00 day')
  assert.equal(one('dec 24-26'), 'Thu 2026-12-24 00:00 → Sun 2026-12-27 00:00 day')
  assert.equal(one('24-26 december'), 'Thu 2026-12-24 00:00 → Sun 2026-12-27 00:00 day')
  assert.equal(one('dec 30 to jan 2'), 'Wed 2026-12-30 00:00 → Sun 2027-01-03 00:00 day')
})

test('finding dates in a sentence: text, index, and words that are not dates', () => {
  const s = 'Lunch with Meena tomorrow at 1pm, then call Sam on Friday at 9:30.'
  const found = findDates(s, OPTS)
  assert.deepEqual(found.map((r) => [r.text, r.index, s.slice(r.index, r.index + r.text.length)]), [
    ['tomorrow at 1pm', 17, 'tomorrow at 1pm'],
    ['Friday at 9:30', 51, 'Friday at 9:30'],
  ])
  assert.ok(Object.isFrozen(found[0]))
  for (const prose of ['I have 3 cats', 'May I help you?', 'the sun is out', 'we need 2 to 4 people', 'meet at 3 locations', 'version 2.4.1', 'call 555-1234']) {
    assert.deepEqual(findDates(prose, OPTS).map((r) => r.text), [], prose)
  }
  assert.equal(parseDate('nothing here', OPTS), null)
  assert.equal(one('on sun'), 'Sun 2026-12-13 00:00 day')
})

test('zones and DST: dates are in the zone; a time in the spring-forward gap moves on', () => {
  const r = parseDate('tomorrow at 2:30am', { ref: '2026-03-07 12:00', zone: 'America/New_York' })
  assert.equal(r.date.format('YYYY-MM-DD HH:mm Z'), '2026-03-08 03:30 -04:00')
  const day = parseDate('tomorrow', { ref: neram.tz('2026-03-07 12:00', 'America/New_York') })
  assert.equal(day.date.timezone(), 'America/New_York')
  // ref as a Neram brings its zone and locale.
  const gb = parseDate('03/04', { ref: neram.tz('2026-12-10 09:00', 'Europe/London').locale('en-GB') })
  assert.equal(gb.date.format('YYYY-MM-DD'), '2027-04-03')
})

test('options are checked; other languages plug in through Context', () => {
  assert.throws(() => parseDate('today', { ref: 'nope' }), RangeError)
  assert.throws(() => parseDate('today', { weekStart: 9 }), RangeError)
  assert.throws(() => findDates(42), TypeError)
  assert.equal(en.code, 'en')
  // A tiny language: "naalai" (Tamil for tomorrow), resolved by the shared Context.
  const ta = {
    code: 'ta',
    find(text, ctx) {
      const i = text.indexOf('naalai')
      return i < 0 ? [] : [{ text: 'naalai', index: i, date: ctx.day(1), grain: 'day', ambiguous: false }]
    },
  }
  assert.equal(parseDate('naalai paarkalaam', { ...OPTS, language: ta }).date.format('YYYY-MM-DD'), '2026-12-11')
  const ctx = new Context(neram.tz('2026-12-10 09:00', 'UTC'), true, 'DMY')
  assert.equal(ctx.weekday(5, 'next').date.format('YYYY-MM-DD'), '2026-12-18')
})
