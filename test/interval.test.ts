import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

// NERAM_DIST=1 runs the same suite against the compiled package in dist/.
const mod: typeof import('../src/index.ts') = await import(process.env.NERAM_DIST ? '../dist/index.js' : '../src/index.ts')
const { neram, Interval, isInterval, duration } = mod
type IV = InstanceType<typeof Interval>

const NY = 'America/New_York'
const u = (s: string) => neram.utc(s)
const iv = (a: string, b: string) => neram.interval(u(a), u(b))
const F = 'MM-DD HH:mm'
const show = (list: IV[]) => list.map((i) => i.format(F, '/'))

describe('making intervals', () => {
  test('from two dates, a length, or ISO 8601 text', () => {
    assert.equal(iv('2026-12-10 09:00', '2026-12-10 17:00').toISO(), '2026-12-10T09:00:00.000+00:00/2026-12-10T17:00:00.000+00:00')
    assert.equal(neram.interval(u('2026-12-10 09:00'), 'PT2H').end.format(F), '12-10 11:00')
    assert.equal(neram.interval(u('2026-12-10 09:00'), duration({ minutes: 30 })).end.format(F), '12-10 09:30')
    assert.equal(neram.interval('2026-12-10T09:00Z/2026-12-10T10:00Z').length('minute'), 60)
    assert.equal(neram.interval('2026-12-10T09:00Z/PT2H').length('hour'), 2)
    assert.equal(neram.interval('P1D/2026-12-10T09:00Z').start.toISOString(), '2026-12-09T09:00:00.000Z')
    assert.equal(Interval.after(u('2026-12-10'), { days: 2 }).end.format('YYYY-MM-DD'), '2026-12-12')
    assert.equal(Interval.before(u('2026-12-10'), 'P1W').start.format('YYYY-MM-DD'), '2026-12-03')
    assert.equal(u('2026-12-10 09:00').until(u('2026-12-10 09:45')).length('minute'), 45)
  })

  test('an end given as text is read in the start zone', () => {
    const i = neram.interval(neram.tz('2026-12-10 09:00', 'Asia/Tokyo'), '2026-12-10 17:00')
    assert.equal(i.end.timezone(), 'Asia/Tokyo')
    assert.equal(i.length('hour'), 8)
    // An exact instant stays the same instant, shown in the start zone.
    const j = neram.interval(neram.tz('2026-12-10 09:00', 'Asia/Tokyo'), '2026-12-10T00:00Z')
    assert.equal(j.end.format('HH:mm'), '09:00')
  })

  test('invalid intervals say why', () => {
    assert.equal(iv('2026-12-10', '2026-12-09').invalidReason, 'end before start')
    assert.equal(neram.interval('nope', '2026-12-09').invalidReason, 'invalid start')
    assert.equal(neram.interval(u('2026-12-10'), 'nope').invalidReason, 'invalid end')
    assert.equal(neram.interval('a/b/c').isValid(), false)
    assert.equal(neram.interval('P1D/P2D').isValid(), false)
    const bad = iv('2026-12-10', '2026-12-09')
    assert.equal(bad.toISO(), 'Invalid Interval')
    assert.equal(bad.toJSON(), null)
    assert.ok(Number.isNaN(bad.length()))
    assert.deepEqual(bad.splitBy({ hours: 1 }), [])
    assert.equal(bad.contains(u('2026-12-09 12:00')), false)
  })

  test('isInterval and passing an interval through', () => {
    const i = iv('2026-12-10', '2026-12-11')
    assert.equal(isInterval(i), true)
    assert.equal(isInterval({ start: 1, end: 2 }), false)
    assert.equal(neram.interval(i), i)
  })
})

describe('questions', () => {
  const day = iv('2026-12-10 09:00', '2026-12-10 17:00')

  test('half-open: contains the start, not the end', () => {
    assert.equal(day.contains(u('2026-12-10 09:00')), true)
    assert.equal(day.contains(u('2026-12-10 16:59')), true)
    assert.equal(day.contains(u('2026-12-10 17:00')), false)
    assert.equal(day.isBefore(u('2026-12-10 17:00')), true)
    assert.equal(day.isAfter(u('2026-12-10 08:59')), true)
    assert.equal(day.isAfter(u('2026-12-10 09:00')), false)
  })

  test('overlaps, abuts, engulfs, equals', () => {
    const morning = iv('2026-12-10 09:00', '2026-12-10 12:00')
    const afternoon = iv('2026-12-10 12:00', '2026-12-10 17:00')
    assert.equal(morning.overlaps(afternoon), false)
    assert.equal(morning.abutsEnd(afternoon), true)
    assert.equal(afternoon.abutsStart(morning), true)
    assert.equal(day.engulfs(morning), true)
    assert.equal(morning.engulfs(day), false)
    assert.equal(day.overlaps(iv('2026-12-10 16:00', '2026-12-10 18:00')), true)
    assert.equal(day.equals(iv('2026-12-10 09:00', '2026-12-10 17:00')), true)
  })

  test('length, duration and count', () => {
    assert.equal(day.length('hour'), 8)
    assert.equal(iv('2026-12-10 09:00', '2026-12-10 10:30').length('hour'), 1)
    assert.equal(iv('2026-12-10 09:00', '2026-12-10 10:30').length('hour', true), 1.5)
    assert.equal(iv('2026-01-31', '2026-03-02').toDuration().toISOString(), 'P1M2D')
    assert.equal(iv('2026-12-07 10:00', '2026-12-09 10:00').count('day'), 3)
    assert.equal(iv('2026-12-07', '2026-12-09').count('day'), 2)
    assert.equal(iv('2026-12-07', '2026-12-07').count('day'), 0)
    assert.equal(iv('2026-12-07', '2026-12-07').isEmpty(), true)
    assert.equal(iv('2026-01-15', '2026-04-01').count('month'), 3)
  })

  test('a day across a DST change is 23 or 25 hours long', () => {
    const spring = neram.interval(neram.tz('2026-03-08', NY), neram.tz('2026-03-09', NY))
    assert.equal(spring.length('hour'), 23)
    assert.equal(spring.length('day'), 1)
    assert.equal(spring.count('day'), 1)
  })
})

describe('combining', () => {
  const a = iv('2026-12-10 09:00', '2026-12-10 12:00')
  const b = iv('2026-12-10 11:00', '2026-12-10 14:00')
  const c = iv('2026-12-10 16:00', '2026-12-10 17:00')

  test('intersection and union', () => {
    assert.equal(a.intersection(b)?.format(F, '/'), '12-10 11:00/12-10 12:00')
    assert.equal(a.intersection(c), null)
    assert.equal(a.intersection(iv('2026-12-10 12:00', '2026-12-10 13:00')), null)
    assert.equal(a.union(c).format(F, '/'), '12-10 09:00/12-10 17:00')
  })

  test('difference gives the free time, sorted', () => {
    const hours = iv('2026-12-10 08:00', '2026-12-10 18:00')
    assert.deepEqual(show(hours.difference(c, a, b)), ['12-10 08:00/12-10 09:00', '12-10 14:00/12-10 16:00', '12-10 17:00/12-10 18:00'])
    assert.deepEqual(show(a.difference(iv('2026-12-10 08:00', '2026-12-10 13:00'))), [])
    assert.deepEqual(show(a.difference()), ['12-10 09:00/12-10 12:00'])
    assert.deepEqual(show(a.difference(iv('2026-12-10 10:00', '2026-12-10 11:00'))), ['12-10 09:00/12-10 10:00', '12-10 11:00/12-10 12:00'])
  })

  test('merge joins overlapping and touching intervals', () => {
    const touching = iv('2026-12-10 14:00', '2026-12-10 15:00')
    assert.deepEqual(show(Interval.merge([c, b, a, touching])), ['12-10 09:00/12-10 15:00', '12-10 16:00/12-10 17:00'])
    assert.deepEqual(show(Interval.merge([a, iv('2026-12-10', '2026-12-09')])), ['12-10 09:00/12-10 12:00'])
    assert.deepEqual(Interval.merge([]), [])
  })

  test('xor keeps the time covered exactly once', () => {
    assert.deepEqual(show(Interval.xor([a, b, c])), ['12-10 09:00/12-10 11:00', '12-10 12:00/12-10 14:00', '12-10 16:00/12-10 17:00'])
    assert.deepEqual(show(Interval.xor([a, a])), [])
  })

  test('set changes an end', () => {
    assert.equal(a.set({ end: u('2026-12-10 10:00') }).length('hour'), 1)
    assert.equal(a.set({ start: u('2026-12-10 13:00') }).invalidReason, 'end before start')
  })
})

describe('splitting', () => {
  test('splitAt ignores dates outside and repeats', () => {
    const day = iv('2026-12-10 09:00', '2026-12-10 17:00')
    assert.deepEqual(show(day.splitAt(u('2026-12-10 13:00'), u('2026-12-10 11:00'), u('2026-12-10 11:00'), u('2026-12-10 08:00'), u('2026-12-10 17:00'))), [
      '12-10 09:00/12-10 11:00', '12-10 11:00/12-10 13:00', '12-10 13:00/12-10 17:00',
    ])
  })

  test('splitBy leaves a shorter last piece', () => {
    const day = iv('2026-12-10 09:00', '2026-12-10 17:00')
    assert.deepEqual(show(day.splitBy({ hours: 3 })), ['12-10 09:00/12-10 12:00', '12-10 12:00/12-10 15:00', '12-10 15:00/12-10 17:00'])
    assert.equal(day.splitBy(30, 'minutes').length, 16)
    assert.equal(day.splitBy('PT90M').length, 6)
  })

  test('splitBy follows the calendar: months from the 31st, days across DST', () => {
    assert.deepEqual(iv('2026-01-31', '2026-05-01').splitBy({ months: 1 }).map((i) => i.start.format('MM-DD')), ['01-31', '02-28', '03-31', '04-30'])
    const week = neram.interval(neram.tz('2026-03-07', NY), neram.tz('2026-03-10', NY))
    assert.deepEqual(week.splitBy({ days: 1 }).map((i) => i.length('hour')), [24, 23, 24])
    assert.deepEqual(week.splitBy({ days: 1 }).map((i) => i.start.format('HH:mm')), ['00:00', '00:00', '00:00'])
  })

  test('splitBy rejects lengths that cannot move forward', () => {
    const day = iv('2026-12-10', '2026-12-11')
    assert.throws(() => day.splitBy({ hours: 0 }), RangeError)
    assert.throws(() => day.splitBy({ hours: -1 }), RangeError)
    assert.throws(() => day.splitBy(1, 'millisecond'), RangeError)
  })

  test('divideEqually', () => {
    const day = iv('2026-12-10 09:00', '2026-12-10 17:00')
    assert.deepEqual(show(day.divideEqually(3)), ['12-10 09:00/12-10 11:40', '12-10 11:40/12-10 14:20', '12-10 14:20/12-10 17:00'])
    const odd = neram.interval(u('2026-12-10 09:00'), u('2026-12-10 09:00').add(10, 'millisecond'))
    assert.deepEqual(odd.divideEqually(3).map((i) => i.length()), [3, 4, 3])
    assert.throws(() => day.divideEqually(0), RangeError)
    assert.throws(() => day.divideEqually(1.5), RangeError)
  })

  test('every piece touches the next and they cover the whole interval', () => {
    const range = iv('2026-11-29 07:13', '2027-02-03 19:41')
    for (const pieces of [range.splitBy({ days: 3, hours: 5 }), range.splitBy({ weeks: 1 }), range.divideEqually(7), range.splitAt(u('2026-12-25'), u('2027-01-01'))]) {
      assert.equal(pieces[0].start.valueOf(), range.start.valueOf())
      assert.equal(pieces[pieces.length - 1].end.valueOf(), range.end.valueOf())
      for (let i = 1; i < pieces.length; i++) assert.ok(pieces[i - 1].abutsEnd(pieces[i]))
    }
  })
})

describe('text', () => {
  test('toISO reads back', () => {
    const i = neram.interval(neram.tz('2026-12-10 09:00:00.250', 'Asia/Kolkata'), 'PT2H')
    assert.equal(i.toISO(), '2026-12-10T09:00:00.250+05:30/2026-12-10T11:00:00.250+05:30')
    assert.ok(neram.interval(i.toISO()).equals(i))
    assert.equal(JSON.stringify({ i }), `{"i":"${i.toISO()}"}`)
    assert.equal(String(i), i.toISO())
  })

  test('format and toLocaleString', () => {
    const i = iv('2026-12-10 09:00', '2026-12-10 11:30')
    assert.equal(i.format('HH:mm'), '09:00 – 11:30')
    assert.equal(i.format('HH:mm', '-'), '09:00-11:30')
    assert.equal(i.toLocaleString({ hour: 'numeric', minute: '2-digit' }), '9:00 – 11:30 AM')
    assert.equal(iv('2026-12-10', '2026-12-12').toLocaleString({ dateStyle: 'medium' }), 'Dec 10 – 12, 2026')
    assert.equal(iv('2026-12-10', '2026-12-12').toLocaleString({ dateStyle: 'medium' }, 'de'), '10.–12.12.2026')
    // A fixed offset formats in that offset.
    const fixed = neram.interval(neram('2026-12-10 09:00', { zone: '+05:30' }), 'PT2H')
    assert.equal(fixed.toLocaleString({ hour: 'numeric', minute: '2-digit' }), '9:00 – 11:00 AM')
  })
})
