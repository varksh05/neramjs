import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

// RECUR_DIST=1 runs the same suite against the compiled package in dist/.
const mod: typeof import('../src/index.ts') = await import(process.env.RECUR_DIST ? '../dist/index.js' : '../src/index.ts')
const { rrule, parseRRule } = mod

const NY = 'America/New_York'
const IST = 'Asia/Kolkata'
type Sched = { all: (o: object) => unknown[]; between: (a: string, b: string, o: object) => unknown[] }
const dates = (r: Sched, limit?: number, fmt = 'YYYY-MM-DD') =>
  r.all({ limit, as: (d: { format(f: string): string }) => d.format(fmt) }) as string[]

describe('RRULE: RFC 5545 examples', () => {
  const ny = (start: string, rule: string, extra = '') =>
    rrule(`DTSTART;TZID=America/New_York:${start}\nRRULE:${rule}${extra ? `\n${extra}` : ''}`)

  test('daily, 10 times', () => {
    const r = ny('19970902T090000', 'FREQ=DAILY;COUNT=10')
    assert.deepEqual(dates(r), Array.from({ length: 10 }, (_, i) => `1997-09-${String(2 + i).padStart(2, '0')}`))
  })

  test('every other week on Mon, Wed, Fri until 24 Dec 1997', () => {
    const r = ny('19970901T090000', 'FREQ=WEEKLY;INTERVAL=2;UNTIL=19971224T000000Z;WKST=SU;BYDAY=MO,WE,FR')
    const all = dates(r, undefined, 'MM-DD')
    assert.equal(all.length, 25)
    assert.deepEqual(all.slice(0, 7), ['09-01', '09-03', '09-05', '09-15', '09-17', '09-19', '09-29'])
    assert.equal(all.at(-1), '12-22')
  })

  test('monthly on the first Friday', () => {
    const r = ny('19970905T090000', 'FREQ=MONTHLY;COUNT=10;BYDAY=1FR')
    assert.deepEqual(dates(r).slice(0, 5), ['1997-09-05', '1997-10-03', '1997-11-07', '1997-12-05', '1998-01-02'])
  })

  test('every Friday the 13th, excluding DTSTART', () => {
    const r = ny('19970902T090000', 'FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13', 'EXDATE;TZID=America/New_York:19970902T090000')
    assert.deepEqual(dates(r, 5), ['1998-02-13', '1998-03-13', '1998-11-13', '1999-08-13', '2000-10-13'])
  })

  test('Monday of ISO week 20', () => {
    assert.deepEqual(dates(ny('19970512T090000', 'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO'), 3), ['1997-05-12', '1998-05-11', '1999-05-17'])
  })

  test('20th Monday of the year', () => {
    assert.deepEqual(dates(ny('19970519T090000', 'FREQ=YEARLY;BYDAY=20MO'), 3), ['1997-05-19', '1998-05-18', '1999-05-17'])
  })

  test('US presidential election day', () => {
    const r = ny('19961105T090000', 'FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8')
    assert.deepEqual(dates(r, 3), ['1996-11-05', '2000-11-07', '2004-11-02'])
  })

  test('third instance of Tue, Wed or Thu, for 3 months', () => {
    const r = ny('19970904T090000', 'FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3')
    assert.deepEqual(dates(r), ['1997-09-04', '1997-10-07', '1997-11-06'])
  })

  test('second-to-last weekday of the month', () => {
    const r = ny('19970929T090000', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2')
    assert.deepEqual(dates(r, 3), ['1997-09-29', '1997-10-30', '1997-11-27'])
  })

  test('every 3 hours from 9:00 to 17:00 on one day', () => {
    const r = ny('19970902T090000', 'FREQ=HOURLY;INTERVAL=3;UNTIL=19970902T170000Z')
    assert.deepEqual(dates(r, undefined, 'HH:mm'), ['09:00', '12:00'])
  })

  test('invalid dates are skipped, not shifted', () => {
    const r = rrule({ freq: 'monthly', byMonthDay: 31, dtstart: '2026-01-31 10:00', tz: 'UTC', count: 4 })
    assert.deepEqual(dates(r), ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31'])
    const leap = rrule({ freq: 'yearly', dtstart: '2024-02-29', tz: 'UTC', count: 3 })
    assert.deepEqual(dates(leap), ['2024-02-29', '2028-02-29', '2032-02-29'])
  })

  test('interval counts from the week of DTSTART', () => {
    const r = rrule({ freq: 'weekly', interval: 2, byDay: 'TU', dtstart: '2027-01-01 10:00', tz: 'UTC', count: 2 })
    assert.deepEqual(dates(r), ['2027-01-12', '2027-01-26'])
  })

  test('negative month day: last day of every month', () => {
    const r = rrule({ freq: 'monthly', byMonthDay: -1, dtstart: '2026-01-01', tz: 'UTC', count: 3 })
    assert.deepEqual(dates(r), ['2026-01-31', '2026-02-28', '2026-03-31'])
  })
})

describe('RRULE: time zones', () => {
  test('keeps the local time across DST; the UTC time moves', () => {
    const r = rrule({ freq: 'weekly', dtstart: '2026-03-02 09:00', tz: NY, count: 2 })
    assert.deepEqual(r.all({ as: 'iso' }), ['2026-03-02T14:00:00.000Z', '2026-03-09T13:00:00.000Z'])
    assert.deepEqual(r.all({ as: 'local' }), ['2026-03-02T09:00:00', '2026-03-09T09:00:00'])
  })

  test('a time skipped by DST moves forward; the next day is back to normal', () => {
    const r = rrule({ freq: 'daily', dtstart: '2026-03-07 02:30', tz: NY, count: 3 })
    assert.deepEqual(dates(r, undefined, 'MM-DD HH:mm Z'), ['03-07 02:30 -05:00', '03-08 03:30 -04:00', '03-09 02:30 -04:00'])
  })

  test('the same rule in two zones gives different instants', () => {
    const opts = { freq: 'daily' as const, dtstart: '2026-12-07 09:00', count: 1 }
    assert.equal(rrule({ ...opts, tz: IST }).all({ as: 'iso' })[0], '2026-12-07T03:30:00.000Z')
    assert.equal(rrule({ ...opts, tz: 'Asia/Tokyo' }).all({ as: 'iso' })[0], '2026-12-07T00:00:00.000Z')
  })

  test('hourly rules give one occurrence per wall-clock hour around DST', () => {
    const r = rrule({ freq: 'hourly', dtstart: '2026-11-01 00:00', tz: NY, count: 4 })
    assert.deepEqual(dates(r, undefined, 'HH:mm Z'), ['00:00 -04:00', '01:00 -04:00', '02:00 -05:00', '03:00 -05:00'])
  })

  test('UTC DTSTART means the rule repeats in UTC', () => {
    const r = rrule('DTSTART:20261207T090000Z\nRRULE:FREQ=DAILY;COUNT=2')
    assert.equal(r.tz, 'UTC')
    assert.deepEqual(r.all({ as: 'iso' }), ['2026-12-07T09:00:00.000Z', '2026-12-08T09:00:00.000Z'])
  })
})

describe('RRULE: querying', () => {
  const weekly = rrule({ freq: 'weekly', byDay: ['MO', 'WE'], dtstart: '2026-12-07 09:00', tz: IST })

  test('between is inclusive and reads strings in the rule zone', () => {
    assert.deepEqual(weekly.between('2026-12-07 09:00', '2026-12-14 09:00', { as: 'local' }), [
      '2026-12-07T09:00:00', '2026-12-09T09:00:00', '2026-12-14T09:00:00',
    ])
    assert.equal(weekly.between('2026-12-07 09:00', '2026-12-14 09:00', { inclusive: false }).length, 1)
  })

  test('between far in the future matches a full walk (seek is exact)', () => {
    const rules = [
      weekly,
      rrule({ freq: 'monthly', byDay: '-1FR', dtstart: '2020-01-01 18:00', tz: NY }),
      rrule({ freq: 'daily', interval: 3, dtstart: '2020-01-01 07:15', tz: 'Europe/London' }),
      rrule({ freq: 'hourly', interval: 5, byHour: [8, 13, 18], dtstart: '2026-01-01 08:00', tz: IST }),
      rrule({ freq: 'yearly', byMonth: 2, byMonthDay: 29, dtstart: '2024-02-29', tz: 'UTC' }),
    ]
    for (const r of rules) {
      const from = '2031-06-01'
      const to = '2032-06-30'
      const fast = r.between(from, to, { as: 'epoch' }) as number[]
      const lo = (r as unknown as { coerce(x: string): number }).coerce(from)
      const hi = (r as unknown as { coerce(x: string): number }).coerce(to)
      const slow = (r.all({ limit: 100000, as: 'epoch' }) as number[]).filter((x) => x >= lo && x <= hi)
      assert.deepEqual(fast, slow, r.toString())
    }
  })

  test('after / before / take / includes', () => {
    assert.equal(weekly.after('2026-12-07 09:00', { as: 'local' }), '2026-12-09T09:00:00')
    assert.equal(weekly.after('2026-12-07 09:00', { as: 'local', inclusive: true }), '2026-12-07T09:00:00')
    assert.equal(weekly.before('2027-03-01 09:00', { as: 'local' }), '2027-02-24T09:00:00')
    assert.equal(weekly.before('2026-12-07 09:00'), null)
    assert.deepEqual(weekly.take(2, { from: '2026-12-10', as: 'local' }), ['2026-12-14T09:00:00', '2026-12-16T09:00:00'])
    assert.ok(weekly.includes('2026-12-16 09:00'))
    assert.ok(!weekly.includes('2026-12-16 09:01'))
  })

  test('before finds sparse occurrences far back', () => {
    const leap = rrule({ freq: 'yearly', dtstart: '2024-02-29', tz: 'UTC' })
    assert.equal(leap.before('2031-01-01', { as: 'local' }), '2028-02-29T00:00:00')
  })

  test('infinite rules require a limit for all()', () => {
    assert.throws(() => weekly.all(), RangeError)
    assert.equal(weekly.all({ limit: 3 }).length, 3)
  })

  test('RDATE adds and EXDATE removes; COUNT counts the rule before EXDATE', () => {
    const r = rrule({
      freq: 'daily', dtstart: '2026-12-01 10:00', tz: 'UTC', count: 3,
      exdate: ['2026-12-02 10:00'], rdate: ['2026-12-25 10:00'],
    })
    assert.deepEqual(dates(r), ['2026-12-01', '2026-12-03', '2026-12-25'])
  })

  test('instances: calendar view with durations, including ones already running', () => {
    const r = rrule({ freq: 'daily', dtstart: '2026-12-01 23:00', tz: 'UTC' })
    const view = r.instances('2026-12-03', '2026-12-05', { duration: { hours: 2 }, as: 'local' })
    assert.deepEqual(view, [
      { start: '2026-12-02T23:00:00', end: '2026-12-03T01:00:00' },
      { start: '2026-12-03T23:00:00', end: '2026-12-04T01:00:00' },
      { start: '2026-12-04T23:00:00', end: '2026-12-05T01:00:00' },
    ])
  })

  test('iterator yields Neram objects lazily', () => {
    let n = 0
    for (const d of weekly) {
      assert.equal(d.timezone(), IST)
      if (++n === 5) break
    }
    assert.equal(n, 5)
  })
})

describe('RRULE: all-day events', () => {
  const bday = rrule({ freq: 'yearly', dtstart: '2026-12-25', allDay: true, tz: IST, exdate: ['2027-12-25'] })

  test('dates come out as plain days', () => {
    assert.deepEqual(bday.all({ limit: 2, as: 'local' }), ['2026-12-25', '2028-12-25'])
    assert.deepEqual(bday.all({ limit: 1, as: 'record' })[0], {
      utc: '2026-12-24T18:30:00.000Z', local: '2026-12-25', tz: IST, epoch: Date.UTC(2026, 11, 24, 18, 30), allDay: true,
    })
  })

  test('serialises with VALUE=DATE', () => {
    assert.equal(bday.toString(), 'DTSTART;VALUE=DATE:20261225\nRRULE:FREQ=YEARLY\nEXDATE;VALUE=DATE:20271225')
  })
})

describe('RRULE: storing and loading', () => {
  const r = rrule({
    freq: 'weekly', interval: 2, byDay: ['MO', 'WE'], dtstart: '2026-12-07 09:00', tz: IST,
    until: '2027-03-31', exdate: ['2026-12-09 09:00'],
  })

  test('toString is RFC 5545', () => {
    assert.equal(
      r.toString(),
      'DTSTART;TZID=Asia/Kolkata:20261207T090000\nRRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270331T182959Z;BYDAY=MO,WE\nEXDATE;TZID=Asia/Kolkata:20261209T090000',
    )
  })

  test('string and JSON round trips give identical occurrences', () => {
    const want = r.all({ as: 'epoch' })
    assert.deepEqual(rrule(r.toString()).all({ as: 'epoch' }), want)
    assert.deepEqual(rrule(JSON.parse(JSON.stringify(r.toJSON()))).all({ as: 'epoch' }), want)
  })

  test('bare RRULE line with dtstart supplied separately', () => {
    const x = rrule('RRULE:FREQ=DAILY;COUNT=2', { dtstart: '2026-12-07 08:00', tz: IST })
    assert.deepEqual(x.all({ as: 'local' }), ['2026-12-07T08:00:00', '2026-12-08T08:00:00'])
    assert.equal(parseRRule('FREQ=MONTHLY;BYDAY=-1FR', { dtstart: '2026-01-01' }).freq, 'monthly')
  })

  test('folded lines and escaped newlines parse', () => {
    const folded = 'DTSTART;TZID=Asia/Kolkata:20261207T090000\r\nRRULE:FREQ=DAILY;\r\n COUNT=2'
    assert.equal(rrule(folded).all().length, 2)
    assert.equal(rrule('DTSTART:20261207T090000Z\\nRRULE:FREQ=DAILY;COUNT=2').all().length, 2)
  })

  test('with() edits a rule immutably', () => {
    const cancelled = r.with({ exdate: ['2026-12-07 09:00'] })
    assert.equal(cancelled.all({ limit: 1, as: 'local' })[0], '2026-12-09T09:00:00')
    assert.equal(r.all({ limit: 1, as: 'local' })[0], '2026-12-07T09:00:00')
  })

  test('bad input fails loudly', () => {
    assert.throws(() => rrule({ freq: 'fortnightly' as 'weekly', dtstart: '2026-01-01' }), RangeError)
    assert.throws(() => rrule({ freq: 'monthly', byMonthDay: 0, dtstart: '2026-01-01' }), RangeError)
    assert.throws(() => rrule({ freq: 'weekly', byDay: 'XX' as 'MO', dtstart: '2026-01-01' }), RangeError)
    assert.throws(() => rrule('RRULE:FREQ=DAILY'), /DTSTART/)
    assert.throws(() => rrule({ freq: 'daily', dtstart: '2026-01-01', tz: 'Mars/Base' }), RangeError)
  })

  test('toText', () => {
    assert.equal(r.toText(), 'every 2 weeks on Monday and Wednesday at 9:00 AM until March 31, 2027')
    assert.equal(
      rrule({ freq: 'monthly', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPos: -1, dtstart: '2026-12-01 18:00', tz: IST, count: 6 }).toText(),
      'every month on the last weekday at 6:00 PM, 6 times',
    )
    assert.equal(rrule({ freq: 'yearly', dtstart: '2026-12-25', allDay: true, tz: 'UTC' }).toText(), 'every year on December 25')
    assert.equal(rrule({ freq: 'daily', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'], dtstart: '2026-12-01 09:30', tz: 'UTC' }).toText(), 'every weekday at 9:30 AM')
  })
})

describe('RRULE: moving single occurrences (overrides)', () => {
  const weekly = (extra: object = {}) =>
    rrule({ freq: 'weekly', byDay: 'TU', dtstart: '2026-12-01 10:00', tz: IST, count: 4, ...extra })
  const moved = weekly({ overrides: [{ original: '2026-12-08 10:00', start: '2026-12-10 15:00', duration: { hours: 2 } }] })
  const local = { as: 'local' } as const

  test('the occurrence appears at its new time in every query', () => {
    assert.deepEqual(moved.all(local), ['2026-12-01T10:00:00', '2026-12-10T15:00:00', '2026-12-15T10:00:00', '2026-12-22T10:00:00'])
    assert.deepEqual(moved.between('2026-12-08', '2026-12-09 23:59', local), [])
    assert.deepEqual(moved.between('2026-12-10', '2026-12-10 23:59', local), ['2026-12-10T15:00:00'])
    assert.equal(moved.after('2026-12-08 09:00', local), '2026-12-10T15:00:00')
    assert.equal(moved.before('2026-12-12', local), '2026-12-10T15:00:00')
    assert.deepEqual(moved.take(2, { from: '2026-12-02', ...local }), ['2026-12-10T15:00:00', '2026-12-15T10:00:00'])
    assert.equal(moved.includes('2026-12-08 10:00'), false)
    assert.equal(moved.includes('2026-12-10 15:00'), true)
    assert.deepEqual([...moved].map((d) => d.format('MM-DD HH:mm')), ['12-01 10:00', '12-10 15:00', '12-15 10:00', '12-22 10:00'])
  })

  test('count still counts the original; a move can go before dtstart or past the end', () => {
    assert.equal(moved.all().length, 4)
    const early = weekly({ overrides: [{ original: '2026-12-01 10:00', start: '2026-11-30 09:00' }] })
    assert.equal(early.all(local)[0], '2026-11-30T09:00:00')
    assert.equal(early.after('2026-11-01', local), '2026-11-30T09:00:00')
    const late = weekly({ overrides: [{ original: '2026-12-22 10:00', start: '2027-01-05 10:00' }] })
    assert.equal(late.all(local).at(-1), '2027-01-05T10:00:00')
  })

  test('records say where an occurrence was moved from; instances use its own duration', () => {
    const [rec] = moved.between('2026-12-10', '2026-12-11', { as: 'record' })
    assert.equal(rec.original, '2026-12-08T04:30:00.000Z')
    assert.equal(moved.between('2026-12-15', '2026-12-16', { as: 'record' })[0].original, undefined)
    assert.deepEqual(moved.instances('2026-12-09', '2026-12-16', { duration: { hours: 1 }, ...local }), [
      { start: '2026-12-10T15:00:00', end: '2026-12-10T17:00:00' },
      { start: '2026-12-15T10:00:00', end: '2026-12-15T11:00:00' },
    ])
  })

  test('two occurrences can swap times; moves combine with rdate and exdate', () => {
    const swap = weekly({
      overrides: [
        { original: '2026-12-08 10:00', start: '2026-12-15 10:00' },
        { original: '2026-12-15 10:00', start: '2026-12-08 10:00' },
      ],
    })
    assert.deepEqual(swap.all(local), weekly().all(local))
    assert.deepEqual(rrule(swap.toString()).all(local), weekly().all(local))
    const mixed = weekly({
      rdate: ['2026-12-03 18:00'],
      exdate: ['2026-12-15 10:00'],
      overrides: [{ original: '2026-12-03 18:00', start: '2026-12-04 18:00' }],
    })
    assert.deepEqual(mixed.all(local), ['2026-12-01T10:00:00', '2026-12-04T18:00:00', '2026-12-08T10:00:00', '2026-12-22T10:00:00'])
  })

  test('an occurrence can move onto a cancelled slot; the text form keeps it', () => {
    const onto = weekly({ exdate: ['2026-12-15 10:00'], overrides: [{ original: '2026-12-08 10:00', start: '2026-12-15 10:00' }] })
    assert.deepEqual(onto.all(local), ['2026-12-01T10:00:00', '2026-12-15T10:00:00', '2026-12-22T10:00:00'])
    assert.equal(onto.between('2026-12-15', '2026-12-16', { as: 'record' })[0].original, '2026-12-08T04:30:00.000Z')
    assert.doesNotMatch(onto.toString(), /^EXDATE.*20261215T100000/m)
    assert.deepEqual(rrule(onto.toString()).all(local), onto.all(local))
    assert.deepEqual(rrule(onto.toJSON()).all(local), onto.all(local))
  })

  test('the wall time is kept across DST, and all-day rules move by date', () => {
    const ny = rrule({
      freq: 'weekly', byDay: 'SA', dtstart: '2026-10-24 09:00', tz: NY, count: 3,
      overrides: [{ original: '2026-10-31 09:00', start: '2026-11-01 09:00' }],
    })
    assert.deepEqual(ny.all({ as: 'zoned' }), [
      '2026-10-24T09:00:00-04:00[America/New_York]',
      '2026-11-01T09:00:00-05:00[America/New_York]',
      '2026-11-07T09:00:00-05:00[America/New_York]',
    ])
    const birthday = rrule({
      freq: 'yearly', dtstart: '2026-12-25', allDay: true, tz: 'UTC', count: 2,
      overrides: [{ original: '2027-12-25', start: '2027-12-26' }],
    })
    assert.deepEqual(birthday.all(local), ['2026-12-25', '2027-12-26'])
    // a start in the spring-forward gap moves forward, as dtstart does
    const gap = rrule({
      freq: 'weekly', byDay: 'SA', dtstart: '2027-03-06 09:00', tz: NY, count: 2,
      overrides: [{ original: '2027-03-13 09:00', start: '2027-03-14 02:30' }],
    })
    assert.equal(gap.all({ as: 'zoned' })[1], '2027-03-14T03:30:00-04:00[America/New_York]')
  })

  test('JSON keeps the override; RFC 5545 text keeps the same dates as EXDATE + RDATE', () => {
    const json = moved.toJSON()
    assert.deepEqual(json.overrides, [
      { original: '2026-12-08T10:00:00+05:30[Asia/Kolkata]', start: '2026-12-10T15:00:00+05:30[Asia/Kolkata]', duration: 'PT2H' },
    ])
    const fromJson = rrule(JSON.parse(JSON.stringify(json)))
    assert.deepEqual(fromJson.toJSON(), json)
    assert.equal(fromJson.between('2026-12-10', '2026-12-11', { as: 'record' })[0].original, '2026-12-08T04:30:00.000Z')
    const text = moved.toString()
    assert.match(text, /^RDATE;TZID=Asia\/Kolkata:20261210T150000$/m)
    assert.match(text, /^EXDATE;TZID=Asia\/Kolkata:20261208T100000$/m)
    assert.deepEqual(rrule(text).all(local), moved.all(local))
    // with() keeps overrides, and still checks them against the changed rule
    assert.equal(moved.with({ count: 5 }).all().length, 5)
    assert.throws(() => moved.with({ count: 1 }), /not an occurrence/)
    assert.deepEqual(moved.with({ overrides: [] }).all(local), weekly().all(local))
  })

  test('mistakes throw RangeError', () => {
    const bad = (overrides: unknown) => () => weekly({ overrides })
    assert.throws(bad([{ original: '2026-12-09 10:00', start: '2026-12-09 11:00' }]), /not an occurrence/)
    assert.throws(
      () => weekly({ exdate: ['2026-12-08 10:00'], overrides: [{ original: '2026-12-08 10:00', start: '2026-12-09 10:00' }] }),
      /in exdate; an occurrence can be cancelled or moved, not both/,
    )
    assert.throws(bad([{ original: '2026-12-08 10:00', start: '2026-12-15 10:00' }]), /already an occurrence/)
    assert.throws(bad([{ original: '2026-12-08 10:00' }]), /needs \{ original, start \}/)
    assert.throws(bad([{ original: '2026-12-08 10:00', start: 'soon' }]), RangeError)
    assert.throws(bad([{ original: '2026-12-08 10:00', start: '2026-12-09 10:00', end: '2026-12-09 11:00' }]), /unknown override option "end"/)
    assert.throws(bad([{ original: '2026-12-08 10:00', start: '2026-12-09 10:00', duration: { hours: -1 } }]), /zero or more/)
    assert.throws(
      bad([
        { original: '2026-12-08 10:00', start: '2026-12-09 10:00' },
        { original: '2026-12-08 10:00', start: '2026-12-10 10:00' },
      ]),
      /overridden twice/,
    )
    assert.throws(
      bad([
        { original: '2026-12-08 10:00', start: '2026-12-09 10:00' },
        { original: '2026-12-15 10:00', start: '2026-12-09 10:00' },
      ]),
      /two overrides move to/,
    )
  })
})

describe('output formats', () => {
  const r = rrule({ freq: 'daily', dtstart: '2026-12-07 09:00', tz: IST, count: 1 })
  test('every format', () => {
    assert.equal(r.all({ as: 'iso' })[0], '2026-12-07T03:30:00.000Z')
    assert.equal(r.all({ as: 'zoned' })[0], '2026-12-07T09:00:00+05:30[Asia/Kolkata]')
    assert.equal(r.all({ as: 'local' })[0], '2026-12-07T09:00:00')
    assert.equal(r.all({ as: 'epoch' })[0], Date.UTC(2026, 11, 7, 3, 30))
    assert.equal(r.all({ as: 'unix' })[0], Date.UTC(2026, 11, 7, 3, 30) / 1000)
    assert.ok(r.all({ as: 'date' })[0] instanceof Date)
    assert.equal(r.all()[0].format('dddd HH:mm'), 'Monday 09:00')
    assert.equal(r.all({ as: (d) => d.format('[custom] LL') })[0], 'custom December 7, 2026')
  })
})
