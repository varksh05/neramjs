import { duration, type Duration, type DurationInput } from './duration.ts'
import { Neram, neram, type NeramInput } from './neram.ts'

/** A database-friendly occurrence: store `utc` (or `epoch`) for querying, `local` + `tz` for display. */
export interface OccurrenceRecord {
  /** UTC ISO string, e.g. "2026-12-07T03:30:00.000Z" */
  utc: string
  /** Wall time in the schedule's zone: "2026-12-07T09:00:00" (all-day: "2026-12-07") */
  local: string
  /** IANA zone the schedule runs in */
  tz: string
  /** Milliseconds since the epoch */
  epoch: number
  allDay: boolean
  /** For an occurrence moved with `overrides`: the UTC ISO start it was moved from (RFC 5545 RECURRENCE-ID). */
  original?: string
}

export interface OutputMap {
  neram: Neram
  date: Date
  epoch: number
  unix: number
  iso: string
  zoned: string
  local: string
  record: OccurrenceRecord
}

export type OutputFormat = keyof OutputMap
export type Formatter<R = unknown> = (d: Neram) => R
/** How occurrences are returned: a format name, or a function given each occurrence as a Neram. */
export type As = OutputFormat | Formatter
export type Out<A> = A extends OutputFormat ? OutputMap[A] : A extends Formatter<infer R> ? R : never

export interface OutputOptions<A extends As> {
  as?: A
}

export interface Instance<T> {
  start: T
  end: T
}

const MAX_SCAN = 400 * 366 * 86400000 // 400 years: every calendar pattern repeats within that

/** Shared query API for RRule and Cron. All queries yield occurrences in ascending order. */
export abstract class Schedule {
  /** The zone occurrences are computed in (IANA name, "UTC" or a fixed offset). */
  abstract readonly tz: string
  abstract readonly allDay: boolean

  /** Instants (ms) at or after `fromMs`, ascending. */
  protected abstract iterate(fromMs: number): Generator<number>
  /** Where unbounded queries start. */
  protected abstract startMs(): number
  /** True when the schedule never ends. */
  abstract isInfinite(): boolean
  /** For an occurrence moved from elsewhere: where it was moved from. */
  protected originalOf(_ms: number): number | undefined {
    return undefined
  }
  /** An occurrence's own duration, when it has one (a moved occurrence with a duration). */
  protected durationOf(_ms: number): Duration | undefined {
    return undefined
  }

  protected coerce(input: NeramInput): number {
    const ms = neram(input, { zone: this.tz }).valueOf()
    if (Number.isNaN(ms)) throw new RangeError(`neram: invalid date ${JSON.stringify(input)}`)
    return ms
  }

  protected out<A extends As>(ms: number, as: A | undefined): Out<A> {
    const d = neram(ms, { zone: this.tz })
    if (typeof as === 'function') return as(d) as Out<A>
    const local = () => d.format(this.allDay ? 'YYYY-MM-DD' : 'YYYY-MM-DDTHH:mm:ss')
    let v: unknown
    switch (as ?? 'neram') {
      case 'neram': v = d; break
      case 'date': v = d.toDate(); break
      case 'epoch': v = ms; break
      case 'unix': v = Math.floor(ms / 1000); break
      case 'iso': v = d.toISOString(); break
      case 'zoned': v = d.toZonedISOString(); break
      case 'local': v = local(); break
      case 'record': {
        const r: OccurrenceRecord = { utc: d.toISOString(), local: local(), tz: d.timezone(), epoch: ms, allDay: this.allDay }
        const original = this.originalOf(ms)
        if (original !== undefined) r.original = new Date(original).toISOString()
        v = r
        break
      }
      default: throw new RangeError(`neram: unknown output format "${String(as)}"`)
    }
    return v as Out<A>
  }

  /**
   * Every occurrence. Infinite schedules need a `limit`.
   *   rule.all({ limit: 10, as: 'iso' })
   */
  all<A extends As = 'neram'>(opts: OutputOptions<A> & { limit?: number } = {}): Out<A>[] {
    checkCount('limit', opts.limit)
    if (opts.limit === undefined && this.isInfinite()) {
      throw new RangeError('neram: this schedule never ends; pass { limit } or use between()')
    }
    const res: Out<A>[] = []
    for (const ms of this.iterate(this.startMs())) {
      if (opts.limit !== undefined && res.length >= opts.limit) break
      res.push(this.out(ms, opts.as))
    }
    return res
  }

  /** Occurrences between two dates, inclusive by default. Strings without an offset are read in the schedule's zone. */
  between<A extends As = 'neram'>(
    from: NeramInput,
    to: NeramInput,
    opts: OutputOptions<A> & { inclusive?: boolean; limit?: number } = {},
  ): Out<A>[] {
    checkCount('limit', opts.limit)
    const inc = opts.inclusive ?? true
    const f = this.coerce(from)
    const t = this.coerce(to)
    const res: Out<A>[] = []
    for (const ms of this.iterate(f)) {
      if (ms > t || (!inc && ms === t)) break
      if (!inc && ms === f) continue
      if (opts.limit !== undefined && res.length >= opts.limit) break
      res.push(this.out(ms, opts.as))
    }
    return res
  }

  /** The first occurrence after `date` (default: now). */
  after<A extends As = 'neram'>(date?: NeramInput, opts: OutputOptions<A> & { inclusive?: boolean } = {}): Out<A> | null {
    const f = date === undefined ? Date.now() : this.coerce(date)
    for (const ms of this.iterate(f)) {
      if (ms === f && !opts.inclusive) continue
      return this.out(ms, opts.as)
    }
    return null
  }

  /** The last occurrence before `date` (default: now). */
  before<A extends As = 'neram'>(date?: NeramInput, opts: OutputOptions<A> & { inclusive?: boolean } = {}): Out<A> | null {
    const t = date === undefined ? Date.now() : this.coerce(date)
    const floor = Math.max(this.startMs(), t - MAX_SCAN)
    let window = 7 * 86400000
    for (;;) {
      const lo = Math.max(floor, t - window)
      let found: number | undefined
      for (const ms of this.iterate(lo)) {
        if (ms > t || (ms === t && !opts.inclusive)) break
        found = ms
      }
      if (found !== undefined) return this.out(found, opts.as)
      if (lo <= floor) return null
      window *= 8
    }
  }

  /** The next `n` occurrences strictly after `from` (default: now). */
  take<A extends As = 'neram'>(n: number, opts: OutputOptions<A> & { from?: NeramInput } = {}): Out<A>[] {
    checkCount('take(n)', n)
    const f = opts.from === undefined ? Date.now() : this.coerce(opts.from)
    const res: Out<A>[] = []
    if (n === 0) return res
    for (const ms of this.iterate(f)) {
      if (ms === f) continue
      res.push(this.out(ms, opts.as))
      if (res.length >= n) break
    }
    return res
  }

  /** True when `date` is exactly an occurrence. */
  includes(date: NeramInput): boolean {
    const t = this.coerce(date)
    for (const ms of this.iterate(t)) return ms === t
    return false
  }

  /**
   * Event instances with a start and end that overlap [from, to): what a calendar view needs.
   * Includes events that started before `from` but are still running.
   *   rule.instances('2026-12-01', '2027-01-01', { duration: { hours: 1 }, as: 'iso' })
   */
  instances<A extends As = 'neram'>(
    from: NeramInput,
    to: NeramInput,
    opts: OutputOptions<A> & { duration: DurationInput },
  ): Instance<Out<A>>[] {
    const dur = duration(opts.duration)
    if (!dur.isValid() || dur.valueOf() < 0) throw new RangeError('neram: instances() needs a duration of zero or more')
    const f = this.coerce(from)
    const t = this.coerce(to)
    const slack = Math.abs(dur.asMilliseconds()) + 2 * 86400000
    const res: Instance<Out<A>>[] = []
    for (const ms of this.iterate(f - slack)) {
      if (ms >= t) break
      const start = neram(ms, { zone: this.tz })
      const end = start.add(this.durationOf(ms) ?? dur)
      if (end.valueOf() <= f && ms < f) continue
      res.push({ start: this.out(ms, opts.as), end: this.out(end.valueOf(), opts.as) })
    }
    return res
  }

  *[Symbol.iterator](): Generator<Neram> {
    for (const ms of this.iterate(this.startMs())) yield neram(ms, { zone: this.tz })
  }
}

/** Counts and limits must be whole numbers of zero or more; NaN or 1.5 would silently return the wrong amount. */
function checkCount(name: string, n: number | undefined): void {
  if (n !== undefined && (!Number.isInteger(n) || n < 0)) {
    throw new RangeError(`neram: ${name} must be a whole number of zero or more, got ${String(n)}`)
  }
}
