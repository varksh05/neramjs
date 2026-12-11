import { Duration, duration, isDuration, type DurationInput } from './duration.ts'
import { canonicalLocale } from './locale.ts'
import { neram, type Neram, type NeramInput } from './neram.ts'
import type { UnitInput } from './units.ts'
import { isFixedZone } from './zone.ts'

/** Why an interval is invalid, or null when it is valid. */
export type IntervalInvalidReason = 'invalid start' | 'invalid end' | 'end before start' | null

const ISO_FORMAT = 'YYYY-MM-DDTHH:mm:ss.SSSZ'

/** Whether a second argument is a length (a Duration or an ISO 8601 duration such as "PT2H") rather than an end. */
function isLength(x: unknown): x is Duration | string {
  return isDuration(x) || (typeof x === 'string' && /^[+-]?P/i.test(x.trim()))
}

/** `d` scaled by n, unit by unit, so splitting by a month from 31 January gives 28 February, then 31 March. */
function times(d: Duration, n: number): Duration {
  const o = d.toObject()
  for (const k in o) o[k as keyof typeof o] *= n
  return duration(o)
}

/**
 * A span of time from `start` up to, but not including, `end`: [start, end).
 * Immutable. Both ends are in the start's zone and locale.
 *
 *   neram.interval('2026-12-10 09:00', '2026-12-10 17:00')
 *   neram.interval('2026-12-10 09:00', 'PT8H')
 *   neram.interval('2026-12-10T09:00Z/2026-12-10T17:00Z')
 *   neram('2026-12-10 09:00').until('2026-12-10 17:00')
 */
export class Interval {
  /** The first instant in the interval. */
  readonly start: Neram
  /** The instant just after the interval: it is not inside it. */
  readonly end: Neram
  /** Why the interval is invalid, or null. */
  readonly invalidReason: IntervalInvalidReason

  /** @internal Use `neram.interval()` instead. */
  constructor(start: Neram, end: Neram) {
    this.start = start
    this.end = end.isValid() ? end.tz(start.timezone()).locale(start.locale()) : end
    this.invalidReason = !start.isValid()
      ? 'invalid start'
      : !end.isValid()
        ? 'invalid end'
        : end.valueOf() < start.valueOf()
          ? 'end before start'
          : null
  }

  /** An interval that starts at `start` and lasts `length`. */
  static after(start: NeramInput, length: DurationInput): Interval {
    const s = neram(start)
    return new Interval(s, s.add(length))
  }

  /** An interval that lasts `length` and ends at `end`. */
  static before(end: NeramInput, length: DurationInput): Interval {
    const e = neram(end)
    return new Interval(e.subtract(length), e)
  }

  /**
   * Sort and join intervals that overlap or touch. Invalid intervals are left out.
   *   Interval.merge([9–11, 10–12, 12–13, 15–16]) → [9–13, 15–16]
   */
  static merge(intervals: readonly Interval[]): Interval[] {
    const out: Interval[] = []
    for (const i of sorted(intervals)) {
      const last = out[out.length - 1]
      if (last && i.start.valueOf() <= last.end.valueOf()) {
        if (i.end.valueOf() > last.end.valueOf()) out[out.length - 1] = new Interval(last.start, i.end)
      } else {
        out.push(i)
      }
    }
    return out
  }

  /** The time covered by exactly one of the intervals, merged and sorted. Invalid intervals are left out. */
  static xor(intervals: readonly Interval[]): Interval[] {
    const valid = intervals.filter((i) => i.isValid())
    // +1 at each start and -1 at each end; keep the stretches where the count is 1.
    const edges = valid.flatMap((i) => [[i.start.valueOf(), 1, i.start], [i.end.valueOf(), -1, i.end]] as [number, number, Neram][])
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const parts: Interval[] = []
    let depth = 0
    let from: Neram | undefined
    for (const [, step, at] of edges) {
      if (depth === 1 && from && at.valueOf() > from.valueOf()) parts.push(new Interval(from, at))
      depth += step
      from = at
    }
    return Interval.merge(parts)
  }

  isValid(): boolean {
    return this.invalidReason === null
  }

  /** True when start and end are the same instant: the interval holds no time. */
  isEmpty(): boolean {
    return this.isValid() && this.start.valueOf() === this.end.valueOf()
  }

  /** The length in `unit`, as `end.diff(start, unit, float)`: whole units unless `float` is true. */
  length(unit: UnitInput = 'millisecond', float = false): number {
    return this.isValid() ? this.end.diff(this.start, unit, float) : NaN
  }

  /** The length as a calendar duration: 1 month 2 days, not 33 × 24 hours. */
  toDuration(): Duration {
    return this.isValid() ? this.start.durationTo(this.end) : duration(NaN)
  }

  /**
   * How many units the interval touches: [Mon 10:00, Wed 10:00) touches 3 days. Units follow the calendar,
   * so a week is the locale's week. 0 for an empty interval.
   */
  count(unit: UnitInput): number {
    if (!this.isValid()) return NaN
    if (this.isEmpty()) return 0
    const first = this.start.startOf(unit)
    const last = this.end.startOf(unit)
    return Math.round(last.diff(first, unit, true)) + (last.valueOf() === this.end.valueOf() ? 0 : 1)
  }

  /** True when `date` is inside: at or after the start, and before the end. */
  contains(date: NeramInput): boolean {
    const t = neram(date).valueOf()
    return this.isValid() && t >= this.start.valueOf() && t < this.end.valueOf()
  }

  /** True when the whole interval comes before `date`. */
  isBefore(date: NeramInput): boolean {
    return this.isValid() && this.end.valueOf() <= neram(date).valueOf()
  }

  /** True when the whole interval comes after `date`. */
  isAfter(date: NeramInput): boolean {
    return this.isValid() && this.start.valueOf() > neram(date).valueOf()
  }

  /** True when the two share some time. Touching intervals (one ends where the other starts) don't overlap. */
  overlaps(other: Interval): boolean {
    return this.isValid() && other.isValid() &&
      this.start.valueOf() < other.end.valueOf() && other.start.valueOf() < this.end.valueOf()
  }

  /** True when `other` ends exactly where this one starts. */
  abutsStart(other: Interval): boolean {
    return this.isValid() && other.isValid() && other.end.valueOf() === this.start.valueOf()
  }

  /** True when `other` starts exactly where this one ends. */
  abutsEnd(other: Interval): boolean {
    return this.isValid() && other.isValid() && this.end.valueOf() === other.start.valueOf()
  }

  /** True when `other` lies wholly inside this interval. */
  engulfs(other: Interval): boolean {
    return this.isValid() && other.isValid() &&
      this.start.valueOf() <= other.start.valueOf() && this.end.valueOf() >= other.end.valueOf()
  }

  /** True when both have the same start and end instants. */
  equals(other: Interval): boolean {
    return this.isValid() && other.isValid() &&
      this.start.valueOf() === other.start.valueOf() && this.end.valueOf() === other.end.valueOf()
  }

  /** A copy with a new start and/or end. */
  set({ start, end }: { start?: NeramInput; end?: NeramInput }): Interval {
    return new Interval(start === undefined ? this.start : neram(start), end === undefined ? this.end : neram(end, { zone: this.start.timezone() }))
  }

  /** The time both share, or null when they don't overlap. */
  intersection(other: Interval): Interval | null {
    if (!this.overlaps(other)) return null
    const s = this.start.valueOf() >= other.start.valueOf() ? this.start : other.start
    const e = this.end.valueOf() <= other.end.valueOf() ? this.end : other.end
    return new Interval(s, e)
  }

  /**
   * From the earlier start to the later end. It covers any gap between the two; to keep gaps, use
   * Interval.merge([a, b]).
   */
  union(other: Interval): Interval {
    if (!this.isValid()) return this
    if (!other.isValid()) return other
    const s = this.start.valueOf() <= other.start.valueOf() ? this.start : other.start
    const e = this.end.valueOf() >= other.end.valueOf() ? this.end : other.end
    return new Interval(s, e)
  }

  /**
   * This interval with the others taken out: the free time in opening hours after bookings.
   *   hours.difference(...bookings) → the gaps, sorted
   */
  difference(...others: Interval[]): Interval[] {
    if (!this.isValid()) return []
    const out: Interval[] = []
    let from = this.start
    for (const o of Interval.merge(others)) {
      if (o.end.valueOf() <= from.valueOf()) continue
      if (o.start.valueOf() >= this.end.valueOf()) break
      if (o.start.valueOf() > from.valueOf()) out.push(new Interval(from, o.start))
      from = o.end
    }
    if (from.valueOf() < this.end.valueOf()) out.push(new Interval(from, this.end))
    return out
  }

  /** Cut at each date inside the interval. Dates outside it, or on its ends, are ignored. */
  splitAt(...dates: NeramInput[]): Interval[] {
    if (!this.isValid()) return []
    const cuts = dates
      .map((d) => neram(d).tz(this.start.timezone()))
      .filter((d) => d.isValid() && d.valueOf() > this.start.valueOf() && d.valueOf() < this.end.valueOf())
      .sort((a, b) => a.valueOf() - b.valueOf())
    const out: Interval[] = []
    let from = this.start
    for (const c of cuts) {
      if (c.valueOf() === from.valueOf()) continue
      out.push(new Interval(from, c))
      from = c
    }
    out.push(new Interval(from, this.end))
    return out
  }

  /**
   * Pieces of `length`, the last one shorter if it doesn't fit. Calendar units follow the calendar:
   * split by { days: 1 } across a DST change and each piece is one day, 23 or 25 hours long.
   *   neram.interval('2026-12-01', '2027-01-01').splitBy({ weeks: 1 })
   */
  splitBy(length: DurationInput, unit?: UnitInput): Interval[] {
    if (!this.isValid()) return []
    const d = typeof length === 'number' && unit ? duration(length, unit) : duration(length)
    if (!d.isValid() || d.asMilliseconds() <= 0) {
      throw new RangeError(`neram: splitBy needs a positive length, got ${JSON.stringify(String(length))}`)
    }
    const out: Interval[] = []
    let from = this.start
    for (let i = 1; from.valueOf() < this.end.valueOf(); i++) {
      if (i > 100001) throw new RangeError('neram: splitBy makes more than 100000 pieces; use a longer length')
      const next = this.start.add(times(d, i))
      const to = next.valueOf() < this.end.valueOf() ? next : this.end
      if (to.valueOf() <= from.valueOf()) throw new RangeError('neram: splitBy length is too short to move forward')
      out.push(new Interval(from, to))
      from = to
    }
    return out
  }

  /** `n` pieces of the same length in milliseconds. */
  divideEqually(n: number): Interval[] {
    if (!Number.isInteger(n) || n < 1) throw new RangeError(`neram: divideEqually needs a whole number above 0, got ${n}`)
    if (!this.isValid()) return []
    const len = this.end.valueOf() - this.start.valueOf()
    const at = (i: number) => (i === n ? this.end : this.start.add(Math.round((len * i) / n), 'millisecond'))
    const out: Interval[] = []
    let from = this.start
    for (let i = 1; i <= n; i++) {
      const to = at(i)
      out.push(new Interval(from, to))
      from = to
    }
    return out
  }

  /** ISO 8601 interval text, start/end, with the offset and milliseconds: reads back with neram.interval(text). */
  toISO(): string {
    return this.isValid() ? `${this.start.format(ISO_FORMAT)}/${this.end.format(ISO_FORMAT)}` : 'Invalid Interval'
  }

  /** Both ends with format(), joined by `separator`. */
  format(fmt?: string, separator = ' – '): string {
    return this.isValid() ? `${this.start.format(fmt)}${separator}${this.end.format(fmt)}` : 'Invalid Interval'
  }

  /**
   * The range in the locale's words, with Intl's formatRange: "Dec 10 – 12, 2026", "9:00 – 11:30 AM".
   * Runtimes without formatRange join two formatted dates.
   */
  toLocaleString(opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }, locale?: string): string {
    if (!this.isValid()) return 'Invalid Interval'
    const zone = this.start.timezone()
    const fixed = isFixedZone(zone)
    const loc = locale ? canonicalLocale(locale) : this.start.locale()
    const f = new Intl.DateTimeFormat(loc, { ...opts, timeZone: zone === 'local' ? undefined : fixed ? 'UTC' : zone })
    if (typeof f.formatRange !== 'function' || (fixed && opts.timeZoneName)) {
      return `${this.start.toLocaleString(opts, loc)} – ${this.end.toLocaleString(opts, loc)}`
    }
    const shift = fixed ? Math.round(this.start.utcOffset() * 60000) : 0
    return f.formatRange(this.start.valueOf() + shift, this.end.valueOf() + shift).replace(/[   ]/g, ' ')
  }

  toJSON(): string | null {
    return this.isValid() ? this.toISO() : null
  }

  toString(): string {
    return this.toISO()
  }

  get [Symbol.toStringTag](): string {
    return 'Interval'
  }
}

function sorted(intervals: readonly Interval[]): Interval[] {
  return intervals
    .filter((i) => i.isValid())
    .sort((a, b) => a.start.valueOf() - b.start.valueOf() || a.end.valueOf() - b.end.valueOf())
}

export function isInterval(x: unknown): x is Interval {
  return x instanceof Interval
}

/**
 * Make an interval:
 *   neram.interval(start, end)
 *   neram.interval(start, 'PT2H')            a length: an ISO 8601 duration or a Duration
 *   neram.interval('2026-12-10T09:00Z/PT2H') ISO 8601 text: start/end, start/length or length/end
 * An end given as text without an offset is read in the start's zone.
 */
export function interval(start: NeramInput | Interval, end?: NeramInput | Duration): Interval {
  if (start instanceof Interval) return start
  if (end === undefined && typeof start === 'string' && start.includes('/')) {
    const [a, b, extra] = start.split('/')
    if (extra !== undefined || !a || !b) return new Interval(neram(null), neram(null))
    if (isLength(a)) return isLength(b) ? new Interval(neram(null), neram(null)) : Interval.before(b, a)
    return interval(a, b)
  }
  const s = neram(start)
  if (isLength(end)) return new Interval(s, s.isValid() ? s.add(end) : s)
  return new Interval(s, neram(end, { zone: s.isValid() ? s.timezone() : undefined }))
}
