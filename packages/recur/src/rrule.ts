import { duration, Neram, neram, type Duration, type DurationInput, type NeramInput } from 'neramjs'
import {
  civilFromDays, dayOfYear, daysInMonth, daysInYear, formatList, localeData, normalizeZone, ordinal, utcFromParts,
  Schedule, wallOfMs, wallToEpoch, weekOfYear, weeksInYear, type Wall,
} from 'neramjs/internal'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type Frequency = 'yearly' | 'monthly' | 'weekly' | 'daily' | 'hourly' | 'minutely' | 'secondly'
export type Weekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU'
/** "MO", "1MO" (first Monday), "-1FR" (last Friday), or { day: 'FR', n: -1 }. */
export type ByDay = Weekday | `${'' | '+' | '-'}${number}${Weekday}` | { day: Weekday; n?: number }

type OneOrMany<T> = T | T[]

/** One occurrence moved to another time (RFC 5545 RECURRENCE-ID), e.g. one standup moved to the afternoon. */
export interface RRuleOverride {
  /** The occurrence being moved, as the rule produces it. A string without an offset is a wall time in `tz`. */
  original: NeramInput
  /** Its new start. */
  start: NeramInput
  /** Its own length, used by instances() instead of the query's duration. */
  duration?: DurationInput
}

export interface RRuleOverrideJSON {
  original: string
  start: string
  /** ISO 8601 duration, e.g. "PT2H" */
  duration?: string
}

export interface RRuleOptions {
  freq: Frequency | Uppercase<Frequency>
  /** First occurrence. A string without an offset is a wall time in `tz`. */
  dtstart: NeramInput
  /**
   * Zone the rule repeats in, so "9:00 every Monday" stays 9:00 across DST.
   * Default: the dtstart's zone if it is a Neram, otherwise neram's default zone.
   */
  tz?: string
  /** Date-only events: occurrences are calendar days. */
  allDay?: boolean
  interval?: number
  count?: number
  /** Last allowed occurrence (inclusive). A date-only string means the end of that day. */
  until?: NeramInput
  /** First day of the week for WEEKLY rules and BYWEEKNO. Default MO (RFC 5545). */
  wkst?: Weekday
  /** 1-12, as in RFC 5545 (not 0-11) */
  byMonth?: OneOrMany<number>
  byWeekNo?: OneOrMany<number>
  byYearDay?: OneOrMany<number>
  byMonthDay?: OneOrMany<number>
  byDay?: OneOrMany<ByDay>
  byHour?: OneOrMany<number>
  byMinute?: OneOrMany<number>
  bySecond?: OneOrMany<number>
  bySetPos?: OneOrMany<number>
  /** Extra occurrences (RDATE). */
  rdate?: NeramInput[]
  /** Cancelled occurrences (EXDATE). All-day rules match by date; timed rules by exact instant. */
  exdate?: NeramInput[]
  /** Single occurrences moved to another time, optionally with their own duration. */
  overrides?: RRuleOverride[]
}

/** The rule as plain JSON: dates are RFC 9557 strings, ready to store. */
export interface RRuleJSON {
  freq: Frequency
  dtstart: string
  tz: string
  allDay?: boolean
  interval?: number
  count?: number
  until?: string
  wkst?: Weekday
  byMonth?: number[]
  byWeekNo?: number[]
  byYearDay?: number[]
  byMonthDay?: number[]
  byDay?: string[]
  byHour?: number[]
  byMinute?: number[]
  bySecond?: number[]
  bySetPos?: number[]
  rdate?: string[]
  exdate?: string[]
  overrides?: RRuleOverrideJSON[]
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

const FREQS: Frequency[] = ['yearly', 'monthly', 'weekly', 'daily', 'hourly', 'minutely', 'secondly']

const OPTION_KEYS = new Set([
  'freq', 'dtstart', 'tz', 'allDay', 'interval', 'count', 'until', 'wkst', 'byMonth', 'byWeekNo', 'byYearDay',
  'byMonthDay', 'byDay', 'byHour', 'byMinute', 'bySecond', 'bySetPos', 'rdate', 'exdate', 'overrides',
])
const YEARLY = 0, MONTHLY = 1, WEEKLY = 2, DAILY = 3, HOURLY = 4, MINUTELY = 5, SECONDLY = 6
const WEEKDAYS: Weekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const DAY = 86400000
const SUB_UNIT = [0, 0, 0, 0, 3600000, 60000, 1000]

interface DayRule { w: number; n: number }

interface Normalized {
  freq: number
  interval: number
  count?: number
  untilMs?: number
  wkst: number
  wkstGiven: boolean
  byMonth?: number[]
  byWeekNo?: number[]
  byYearDay?: number[]
  byMonthDay?: number[]
  byDay?: DayRule[]
  byHour?: number[]
  byMinute?: number[]
  bySecond?: number[]
  bySetPos?: number[]
}

const list = (v: OneOrMany<number> | undefined, name: string, min: number, max: number, zero = true) => {
  if (v === undefined) return undefined
  const arr = (Array.isArray(v) ? v : [v]).map(Number)
  for (const n of arr) {
    if (!Number.isInteger(n) || Math.abs(n) > max || (min >= 0 && n < min) || (!zero && n === 0) || (min < 0 && n < min)) {
      throw new RangeError(`neram: ${name} value ${n} is out of range`)
    }
  }
  return arr.length ? [...new Set(arr)].sort((a, b) => a - b) : undefined
}

function parseByDay(v: ByDay): DayRule {
  if (typeof v === 'object') {
    const w = WEEKDAYS.indexOf(v.day.toUpperCase() as Weekday)
    if (w < 0) throw new RangeError(`neram: invalid weekday "${v.day}"`)
    return { w, n: v.n ?? 0 }
  }
  const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/i.exec(v.trim())
  if (!m) throw new RangeError(`neram: invalid BYDAY "${v}"`)
  const n = m[1] ? Number(m[1]) : 0
  if (Math.abs(n) > 53) throw new RangeError(`neram: invalid BYDAY "${v}"`)
  return { w: WEEKDAYS.indexOf(m[2].toUpperCase() as Weekday), n }
}

const dayNum = (y: number, M: number, D: number) => Math.floor(utcFromParts(y, M, D) / DAY)

const fromDay = civilFromDays

function wallOf(ms: number): Wall {
  const w = wallOfMs(ms)
  return { y: w.y, M: w.M, D: w.D, h: w.h, m: w.m, s: w.s, ms: 0 }
}

const isDateOnly = (v: unknown) => typeof v === 'string' && /^\d{4}-?\d{2}-?\d{2}$/.test(v.trim())

// ---------------------------------------------------------------------------
// RRule
// ---------------------------------------------------------------------------

export class RRule extends Schedule {
  readonly tz: string
  readonly allDay: boolean
  readonly #o: Normalized
  readonly #eff: Normalized
  readonly #dtWallMs: number
  readonly #dtMs: number
  readonly #dt: { y: number; M: number; D: number; dow: number; h: number; m: number; s: number }
  readonly #exdates: Set<number>
  readonly #rdates: number[]
  /** original ms → moved occurrence */
  readonly #moves = new Map<number, { start: number; duration?: Duration }>()
  /** moved start ms → original ms, and the moved starts in order */
  readonly #movedFrom = new Map<number, number>()
  readonly #movedStarts: number[] = []

  constructor(opts: RRuleOptions) {
    super()
    for (const key of Object.keys(opts)) {
      if (!OPTION_KEYS.has(key)) {
        const hint = [...OPTION_KEYS].find((k) => k.toLowerCase() === key.toLowerCase())
        throw new RangeError(`neram: unknown rrule option "${key}"${hint ? `; did you mean "${hint}"?` : ''}`)
      }
    }
    const freq = FREQS.indexOf(String(opts.freq).toLowerCase() as Frequency)
    if (freq < 0) throw new RangeError(`neram: invalid freq "${opts.freq}"`)
    if (opts.dtstart === undefined || opts.dtstart === null) throw new RangeError('neram: dtstart is required')

    let start = opts.tz ? neram(opts.dtstart, { zone: opts.tz }) : neram(opts.dtstart)
    if (!start.isValid()) throw new RangeError(`neram: invalid dtstart ${JSON.stringify(opts.dtstart)}`)
    this.tz = normalizeZone(opts.tz ?? start.timezone())
    this.allDay = opts.allDay ?? false
    start = start.tz(this.tz).millisecond(0)
    if (this.allDay) start = start.startOf('day')

    const [y, M, D, h, m, s] = start.toArray()
    this.#dt = { y, M, D, h, m, s, dow: start.day() }
    this.#dtWallMs = utcFromParts(y, M, D, h, m, s)
    this.#dtMs = start.valueOf()

    const interval = opts.interval ?? 1
    if (!Number.isInteger(interval) || interval < 1) throw new RangeError('neram: interval must be a positive integer')
    if (opts.count !== undefined && (!Number.isInteger(opts.count) || opts.count < 1)) {
      throw new RangeError('neram: count must be a positive integer')
    }
    if (opts.count !== undefined && opts.until !== undefined && opts.until !== null) {
      throw new RangeError('neram: use count or until, not both (RFC 5545)')
    }
    let wkst = 1
    if (opts.wkst) {
      wkst = WEEKDAYS.indexOf(opts.wkst.toUpperCase() as Weekday)
      if (wkst < 0) throw new RangeError(`neram: invalid wkst "${opts.wkst}"`)
    }

    let untilMs: number | undefined
    if (opts.until !== undefined && opts.until !== null) {
      const u = neram(opts.until, { zone: this.tz })
      if (!u.isValid()) throw new RangeError(`neram: invalid until ${JSON.stringify(opts.until)}`)
      untilMs = (this.allDay || isDateOnly(opts.until) ? u.endOf('day') : u).valueOf()
    }

    const byDay = opts.byDay === undefined ? undefined : (Array.isArray(opts.byDay) ? opts.byDay : [opts.byDay]).map(parseByDay)
    if (byDay?.some((r) => r.n !== 0)) {
      // RFC 5545: "1MO" (first Monday) only means something within a month or a year.
      if (freq !== MONTHLY && freq !== YEARLY) {
        throw new RangeError(`neram: byDay with a number ("1MO", "-1FR") needs freq 'monthly' or 'yearly'`)
      }
      if (freq === YEARLY && opts.byWeekNo !== undefined) {
        throw new RangeError('neram: byDay with a number cannot be combined with byWeekNo (RFC 5545)')
      }
    }

    this.#o = {
      freq,
      interval,
      count: opts.count,
      untilMs,
      wkst,
      wkstGiven: opts.wkst !== undefined,
      byMonth: list(opts.byMonth, 'byMonth', 1, 12),
      byWeekNo: list(opts.byWeekNo, 'byWeekNo', -53, 53, false),
      byYearDay: list(opts.byYearDay, 'byYearDay', -366, 366, false),
      byMonthDay: list(opts.byMonthDay, 'byMonthDay', -31, 31, false),
      byDay: byDay?.length ? byDay : undefined,
      byHour: list(opts.byHour, 'byHour', 0, 23),
      byMinute: list(opts.byMinute, 'byMinute', 0, 59),
      bySecond: list(opts.bySecond, 'bySecond', 0, 60),
      bySetPos: list(opts.bySetPos, 'bySetPos', -366, 366, false),
    }

    // RFC 5545 defaults: missing BYxxx parts are taken from DTSTART.
    const e: Normalized = { ...this.#o }
    const noDayParts = !e.byWeekNo && !e.byYearDay && !e.byMonthDay && !e.byDay
    if (freq === YEARLY && noDayParts) {
      e.byMonth ??= [M + 1]
      e.byMonthDay = [D]
    } else if (freq === MONTHLY && noDayParts) {
      e.byMonthDay = [D]
    } else if (freq === WEEKLY && !e.byDay && !e.byMonthDay && !e.byYearDay) {
      e.byDay = [{ w: this.#dt.dow, n: 0 }]
    }
    if (this.allDay) {
      e.byHour = [0]
      e.byMinute = [0]
      e.bySecond = [0]
    } else {
      if (freq < HOURLY) e.byHour ??= [h]
      if (freq < MINUTELY) e.byMinute ??= [m]
      if (freq < SECONDLY) e.bySecond ??= [s]
    }
    this.#eff = e

    const toMs = (d: NeramInput) => {
      const n = neram(d, { zone: this.tz })
      if (!n.isValid()) throw new RangeError(`neram: invalid date ${JSON.stringify(d)}`)
      return (this.allDay ? n.startOf('day') : n.millisecond(0)).valueOf()
    }
    this.#exdates = new Set((opts.exdate ?? []).map(toMs))
    this.#rdates = [...new Set((opts.rdate ?? []).map(toMs))].sort((a, b) => a - b)

    for (const ov of opts.overrides ?? []) {
      if (typeof ov !== 'object' || ov === null || ov.original === undefined || ov.start === undefined) {
        throw new RangeError('neram: each override needs { original, start }')
      }
      for (const key of Object.keys(ov)) {
        if (key !== 'original' && key !== 'start' && key !== 'duration') {
          throw new RangeError(`neram: unknown override option "${key}"`)
        }
      }
      const original = toMs(ov.original)
      const start = toMs(ov.start)
      let dur: Duration | undefined
      if (ov.duration !== undefined) {
        dur = duration(ov.duration)
        if (!dur.isValid() || dur.valueOf() < 0) throw new RangeError('neram: an override duration must be zero or more')
      }
      if (this.#moves.has(original)) {
        throw new RangeError(`neram: ${this.#label(original)} is overridden twice`)
      }
      if (this.#movedFrom.has(start)) {
        throw new RangeError(`neram: two overrides move to ${this.#label(start)}`)
      }
      if (this.#exdates.has(original)) {
        throw new RangeError(`neram: ${this.#label(original)} is in exdate; an occurrence can be cancelled or moved, not both`)
      }
      if (!this.#baseHas(original)) {
        throw new RangeError(`neram: override original ${this.#label(original)} is not an occurrence of the rule`)
      }
      this.#moves.set(original, { start, duration: dur })
      this.#movedFrom.set(start, original)
    }
    // A move may not land on an occurrence that stays where it is (it would vanish into it).
    for (const [start] of this.#movedFrom) {
      if (this.#baseHas(start) && !this.#moves.has(start)) {
        throw new RangeError(
          `neram: an override moves onto ${this.#label(start)}, which is already an occurrence; cancel that one with exdate first`,
        )
      }
    }
    this.#movedStarts.push(...[...this.#movedFrom.keys()].sort((a, b) => a - b))
  }

  #label(ms: number): string {
    const d = neram(ms, { zone: this.tz })
    return this.allDay ? d.format('YYYY-MM-DD') : d.toZonedISOString()
  }

  #baseHas(ms: number): boolean {
    for (const x of this.#base(ms)) return x === ms
    return false
  }

  isInfinite(): boolean {
    return this.#o.count === undefined && this.#o.untilMs === undefined
  }

  protected startMs(): number {
    return Math.min(this.#dtMs, this.#rdates[0] ?? Infinity, this.#movedStarts[0] ?? Infinity)
  }

  protected override originalOf(ms: number): number | undefined {
    return this.#movedFrom.get(ms)
  }

  protected override durationOf(ms: number): Duration | undefined {
    const original = this.#movedFrom.get(ms)
    return original === undefined ? undefined : this.#moves.get(original)!.duration
  }

  get freq(): Frequency {
    return FREQS[this.#o.freq]
  }

  /** The first occurrence's start, in the rule's zone. */
  get dtstart(): Neram {
    return neram(this.#dtMs, { zone: this.tz })
  }

  // -- expansion -------------------------------------------------------------

  #matchDay(dn: number, periodYear: number): boolean {
    const e = this.#eff
    const { y, M, D, dow } = fromDay(dn)
    if (e.byMonth && !e.byMonth.includes(M + 1)) return false
    if (e.byWeekNo) {
      const wk = weekOfYear(y, M, D, e.wkst, 4)
      if (e.freq === YEARLY && wk.year !== periodYear) return false
      const nw = weeksInYear(wk.year, e.wkst, 4)
      if (!e.byWeekNo.some((n) => (n > 0 ? n : nw + n + 1) === wk.week)) return false
    }
    if (e.byYearDay) {
      const doy = dayOfYear(y, M, D)
      const diy = daysInYear(y)
      if (!e.byYearDay.some((n) => (n > 0 ? n : diy + n + 1) === doy)) return false
    }
    if (e.byMonthDay) {
      const dim = daysInMonth(y, M)
      if (!e.byMonthDay.some((n) => (n > 0 ? n : dim + n + 1) === D)) return false
    }
    if (e.byDay) {
      const monthScope = e.freq === MONTHLY || (e.freq === YEARLY && !!e.byMonth)
      const yearScope = e.freq === YEARLY && !e.byMonth
      let ok = false
      for (const r of e.byDay) {
        if (r.w !== dow) continue
        if (r.n === 0 || (!monthScope && !yearScope)) { ok = true; break }
        let idx: number, last: number
        if (monthScope) {
          idx = Math.floor((D - 1) / 7) + 1
          last = -(Math.floor((daysInMonth(y, M) - D) / 7) + 1)
        } else {
          const doy = dayOfYear(y, M, D)
          idx = Math.floor((doy - 1) / 7) + 1
          last = -(Math.floor((daysInYear(y) - doy) / 7) + 1)
        }
        if (r.n === idx || r.n === last) { ok = true; break }
      }
      if (!ok) return false
    }
    return true
  }

  #times(): number[] {
    const e = this.#eff
    const out: number[] = []
    for (const h of e.byHour!) for (const m of e.byMinute!) for (const s of e.bySecond!) {
      out.push(h * 3600000 + m * 60000 + s * 1000)
    }
    return out.sort((a, b) => a - b)
  }

  /** Candidate wall times (as UTC-ms of the wall clock) for period p. */
  #period(p: number, times: number[]): { year: number; walls: number[]; skipTo?: number } {
    const e = this.#eff
    const dt = this.#dt
    const iv = e.interval
    let first: number, last: number, year: number

    if (e.freq >= HOURLY) {
      const unit = SUB_UNIT[e.freq]
      const base = this.#dtWallMs - (((this.#dtWallMs % unit) + unit) % unit)
      const pw = base + p * iv * unit
      const dn = Math.floor(pw / DAY)
      year = fromDay(dn).y
      const jump = (to: number) => Math.ceil((to - base) / (iv * unit))
      if (!this.#matchDay(dn, year)) return { year, walls: [], skipTo: jump((dn + 1) * DAY) }
      const w = wallOf(pw)
      if (e.byHour && !e.byHour.includes(w.h)) {
        return e.freq === HOURLY ? { year, walls: [] } : { year, walls: [], skipTo: jump((Math.floor(pw / 3600000) + 1) * 3600000) }
      }
      if (e.freq === SECONDLY && e.byMinute && !e.byMinute.includes(w.m)) {
        return { year, walls: [], skipTo: jump((Math.floor(pw / 60000) + 1) * 60000) }
      }
      const walls: number[] = []
      if (e.freq === HOURLY) {
        for (const m of e.byMinute ?? [dt.m]) for (const s of e.bySecond ?? [dt.s]) walls.push(pw + m * 60000 + s * 1000)
      } else if (e.freq === MINUTELY) {
        if (e.byMinute && !e.byMinute.includes(w.m)) return { year, walls: [] }
        for (const s of e.bySecond ?? [dt.s]) walls.push(pw + s * 1000)
      } else if (!e.bySecond || e.bySecond.includes(w.s)) {
        walls.push(pw)
      }
      return { year, walls: walls.sort((a, b) => a - b) }
    }

    switch (e.freq) {
      case YEARLY:
        year = dt.y + p * iv
        first = e.byWeekNo ? dayNum(year - 1, 11, 25) : dayNum(year, 0, 1)
        last = e.byWeekNo ? dayNum(year + 1, 0, 7) : dayNum(year, 11, 31)
        break
      case MONTHLY: {
        const total = dt.y * 12 + dt.M + p * iv
        year = Math.floor(total / 12)
        const M = total - year * 12
        first = dayNum(year, M, 1)
        last = dayNum(year, M, daysInMonth(year, M))
        break
      }
      case WEEKLY: {
        const d0 = dayNum(dt.y, dt.M, dt.D)
        first = d0 - ((dt.dow - e.wkst + 7) % 7) + p * iv * 7
        last = first + 6
        year = fromDay(first).y
        break
      }
      default: // DAILY
        first = last = dayNum(dt.y, dt.M, dt.D) + p * iv
        year = fromDay(first).y
    }
    const walls: number[] = []
    for (let dn = first; dn <= last; dn++) {
      if (!this.#matchDay(dn, year)) continue
      for (const t of times) walls.push(dn * DAY + t)
    }
    return { year, walls }
  }

  #seek(fromMs: number): number {
    const e = this.#eff
    const dt = this.#dt
    const target = neram(fromMs - 2 * DAY, { zone: this.tz })
    const [ty, tM, tD, th, tm, ts] = target.toArray()
    const iv = e.interval
    let p: number
    switch (e.freq) {
      case YEARLY: p = Math.floor((ty - dt.y) / iv) - 1; break
      case MONTHLY: p = Math.floor((ty * 12 + tM - (dt.y * 12 + dt.M)) / iv) - 1; break
      case WEEKLY: {
        const ws0 = dayNum(dt.y, dt.M, dt.D) - ((dt.dow - e.wkst + 7) % 7)
        p = Math.floor((dayNum(ty, tM, tD) - ws0) / (7 * iv)) - 1
        break
      }
      case DAILY: p = Math.floor((dayNum(ty, tM, tD) - dayNum(dt.y, dt.M, dt.D)) / iv) - 1; break
      default: {
        const unit = SUB_UNIT[e.freq]
        const base = this.#dtWallMs - (((this.#dtWallMs % unit) + unit) % unit)
        p = Math.floor((utcFromParts(ty, tM, tD, th, tm, ts) - base) / (iv * unit)) - 1
      }
    }
    return Math.max(0, p)
  }

  /** Instants produced by the RRULE part alone (COUNT counts these). */
  *#rule(fromMs: number): Generator<number> {
    const e = this.#eff
    const times = e.freq < HOURLY ? this.#times() : []
    const seeking = e.count === undefined && Number.isFinite(fromMs) && fromMs > this.#dtMs
    let p = seeking ? this.#seek(fromMs) : 0
    let lastHitYear = seeking ? neram(fromMs, { zone: this.tz }).year() : this.#dt.y
    let emitted = 0
    let lastInst = -Infinity

    for (;; p++) {
      const res = this.#period(p, times)
      if (res.year > 9999 || res.year > lastHitYear + 400) return
      if (res.skipTo !== undefined) {
        p = res.skipTo - 1
        continue
      }
      let walls = res.walls
      if (e.bySetPos && walls.length) {
        const n = walls.length
        walls = [...new Set(e.bySetPos.map((i) => walls[i > 0 ? i - 1 : n + i]).filter((x) => x !== undefined))].sort((a, b) => a - b)
      }
      for (const wt of walls) {
        if (wt < this.#dtWallMs) continue
        const inst = wallToEpoch(wallOf(wt), this.tz)
        if (e.untilMs !== undefined && inst > e.untilMs) return
        if (inst <= lastInst) continue // a skipped DST hour mapped onto an existing instant
        lastInst = inst
        lastHitYear = res.year
        emitted++
        if (inst >= fromMs) yield inst
        if (e.count !== undefined && emitted >= e.count) return
      }
    }
  }

  /** (RRULE ∪ RDATE − EXDATE − moved originals) ∪ moved starts, ascending. */
  protected *iterate(fromMs: number): Generator<number> {
    if (!this.#moves.size) {
      yield* this.#base(fromMs)
      return
    }
    const moved = this.#movedStarts.filter((s) => s >= fromMs)
    let i = 0
    for (const ms of this.#base(fromMs)) {
      if (this.#moves.has(ms)) continue
      while (i < moved.length && moved[i] < ms) yield moved[i++]
      yield ms
    }
    for (; i < moved.length; i++) yield moved[i]
  }

  /** RRULE ∪ RDATE − EXDATE, ascending. */
  *#base(fromMs: number): Generator<number> {
    const rd = this.#rdates.filter((r) => r >= fromMs)
    let i = 0
    let last = -Infinity
    const emit = (ms: number) => {
      if (ms === last || this.#exdates.has(ms)) return false
      last = ms
      return true
    }
    for (const ms of this.#rule(fromMs)) {
      while (i < rd.length && rd[i] <= ms) {
        if (emit(rd[i])) yield rd[i]
        i++
      }
      if (emit(ms)) yield ms
    }
    for (; i < rd.length; i++) if (emit(rd[i])) yield rd[i]
  }

  // -- serialisation ---------------------------------------------------------

  #ical(ms: number): string {
    const d = neram(ms, { zone: this.tz })
    if (this.allDay) return d.format('YYYYMMDD')
    if (this.tz === 'UTC') return d.format('YYYYMMDD[T]HHmmss[Z]')
    return d.format('YYYYMMDD[T]HHmmss')
  }

  #dateProp(name: string, values: number[]): string {
    const params = this.allDay ? ';VALUE=DATE' : this.tz === 'UTC' ? '' : `;TZID=${this.tz}`
    return `${name}${params}:${values.map((v) => this.#ical(v)).join(',')}`
  }

  /** The RRULE line alone: "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10" */
  rruleString(): string {
    const o = this.#o
    const parts = [`FREQ=${FREQS[o.freq].toUpperCase()}`]
    if (o.interval !== 1) parts.push(`INTERVAL=${o.interval}`)
    if (o.count !== undefined) parts.push(`COUNT=${o.count}`)
    if (o.untilMs !== undefined) {
      const u = neram(o.untilMs, { zone: this.allDay ? this.tz : 'UTC' })
      parts.push(`UNTIL=${this.allDay ? u.format('YYYYMMDD') : u.format('YYYYMMDD[T]HHmmss[Z]')}`)
    }
    if (o.wkstGiven) parts.push(`WKST=${WEEKDAYS[o.wkst]}`)
    const add = (k: string, v?: (number | string)[]) => v && parts.push(`${k}=${v.join(',')}`)
    add('BYMONTH', o.byMonth)
    add('BYWEEKNO', o.byWeekNo)
    add('BYYEARDAY', o.byYearDay)
    add('BYMONTHDAY', o.byMonthDay)
    add('BYDAY', o.byDay?.map((r) => `${r.n || ''}${WEEKDAYS[r.w]}`))
    add('BYHOUR', o.byHour)
    add('BYMINUTE', o.byMinute)
    add('BYSECOND', o.bySecond)
    add('BYSETPOS', o.bySetPos)
    return parts.join(';')
  }

  /**
   * RFC 5545 text — store this in your database and load it back with rrule(text).
   *   DTSTART;TZID=Asia/Kolkata:20261207T090000
   *   RRULE:FREQ=WEEKLY;BYDAY=MO,WE
   *   EXDATE;TZID=Asia/Kolkata:20261209T090000
   */
  toString(): string {
    const lines = [this.#dateProp('DTSTART', [this.#dtMs]), `RRULE:${this.rruleString()}`]
    // RFC 5545 has no place inside a rule to link a moved occurrence to the one it replaces (that is a
    // separate VEVENT with RECURRENCE-ID), so a move is written as EXDATE + RDATE: the same dates.
    // toJSON() keeps the link and the override's duration. EXDATE beats RDATE in RFC 5545, so a time that an
    // occurrence moves onto (a cancelled slot, or another moved occurrence's old time in a swap) is left out of
    // EXDATE; the rule then makes it once, as before.
    const moved = new Set(this.#movedStarts)
    const rdates = [...new Set([...this.#rdates, ...moved])].sort((a, b) => a - b)
    const exdates = [...new Set([...this.#exdates, ...this.#moves.keys()])].filter((ms) => !moved.has(ms)).sort((a, b) => a - b)
    if (rdates.length) lines.push(this.#dateProp('RDATE', rdates))
    if (exdates.length) lines.push(this.#dateProp('EXDATE', exdates))
    return lines.join('\n')
  }

  /** Plain-object form with zoned ISO strings; rrule(json) restores it. */
  toJSON(): RRuleJSON {
    const o = this.#o
    const z = (ms: number) => {
      const d = neram(ms, { zone: this.tz })
      return this.allDay ? d.format('YYYY-MM-DD') : d.toZonedISOString()
    }
    const out: RRuleJSON = { freq: FREQS[o.freq], dtstart: z(this.#dtMs), tz: this.tz }
    if (this.allDay) out.allDay = true
    if (o.interval !== 1) out.interval = o.interval
    if (o.count !== undefined) out.count = o.count
    if (o.untilMs !== undefined) out.until = z(o.untilMs)
    if (o.wkstGiven) out.wkst = WEEKDAYS[o.wkst]
    for (const k of ['byMonth', 'byWeekNo', 'byYearDay', 'byMonthDay', 'byHour', 'byMinute', 'bySecond', 'bySetPos'] as const) {
      if (o[k]) out[k] = [...o[k]!]
    }
    if (o.byDay) out.byDay = o.byDay.map((r) => `${r.n || ''}${WEEKDAYS[r.w]}`)
    if (this.#rdates.length) out.rdate = this.#rdates.map(z)
    if (this.#exdates.size) out.exdate = [...this.#exdates].sort((a, b) => a - b).map(z)
    if (this.#moves.size) {
      out.overrides = [...this.#moves].sort((a, b) => a[0] - b[0]).map(([original, m]) => {
        const o: RRuleOverrideJSON = { original: z(original), start: z(m.start) }
        if (m.duration) o.duration = m.duration.toISOString()
        return o
      })
    }
    return out
  }

  /** A copy with some options changed: rule.with({ exdate: [...] }) */
  with(changes: Partial<RRuleOptions>): RRule {
    const base = this.toJSON() as RRuleOptions
    // A new ending replaces the old one: setting until drops count, and the other way round.
    if ('until' in changes) delete base.count
    if ('count' in changes) delete base.until
    return new RRule({ ...base, ...changes })
  }

  /**
   * Plain-English description: "every 2 weeks on Monday and Wednesday at 9:00 AM, 10 times".
   * Weekday, month and time names follow `locale`; the sentence itself is English.
   */
  toText(locale = 'en'): string {
    const o = this.#o
    const ld = localeData(locale)
    const listFmt = (xs: string[]) => formatList(xs, 'en')
    const unit = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'][o.freq]
    const ORD: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', [-1]: 'last', [-2]: 'second-to-last' }

    let text = o.interval === 1 ? `every ${unit}` : `every ${o.interval} ${unit}s`
    if (o.freq === DAILY && o.byDay && o.byDay.every((r) => !r.n)) {
      const set = o.byDay.map((r) => r.w).sort().join()
      if (set === '1,2,3,4,5' && o.interval === 1) text = 'every weekday'
    }
    if (o.byMonth) text += ` in ${listFmt(o.byMonth.map((m) => ld.months[m - 1]))}`
    // Parts RFC 5545 takes from DTSTART: say them out loud.
    const noDayParts = !o.byWeekNo && !o.byYearDay && !o.byMonthDay && !o.byDay
    const dt = this.#dt
    if (noDayParts && o.freq === YEARLY && !o.byMonth) text += ` on ${ld.months[dt.M]} ${dt.D}`
    else if (noDayParts && o.freq === YEARLY) text += ` on the ${ordinal(dt.D, 'en')}`
    else if (noDayParts && o.freq === MONTHLY) text += ` on the ${ordinal(dt.D, 'en')}`
    else if (o.freq === WEEKLY && !o.byDay && !o.byMonthDay && !o.byYearDay) text += ` on ${ld.weekdays[dt.dow]}`
    if (o.byWeekNo) text += ` in week ${listFmt(o.byWeekNo.map(String))}`
    if (o.byYearDay) text += ` on day ${listFmt(o.byYearDay.map(String))} of the year`
    if (o.byMonthDay) {
      text += ` on the ${listFmt(o.byMonthDay.map((d) => (d === -1 ? 'last day' : d < 0 ? `${ordinal(-d, 'en')}-to-last day` : ordinal(d, 'en'))))}`
    }
    const plainDays = o.byDay && o.byDay.every((r) => !r.n)
    const isWorkweek = plainDays && o.byDay!.map((r) => r.w).sort().join() === '1,2,3,4,5'
    if (o.bySetPos && plainDays && !o.byMonthDay) {
      // "the last weekday of the month", "the first Saturday or Sunday"
      const what = isWorkweek ? 'weekday' : formatList(o.byDay!.map((r) => ld.weekdays[r.w]), 'en', 'disjunction')
      text += ` on the ${listFmt(o.bySetPos.map((n) => ORD[n] ?? ordinal(n, 'en')))} ${what}`
    } else {
      if (o.byDay && text !== 'every weekday') {
        const days = o.byDay.map((r) => (r.n ? `${ORD[r.n] ?? ordinal(Math.abs(r.n), 'en') + (r.n < 0 ? ' last' : '')} ` : '') + ld.weekdays[r.w])
        text += `${o.byMonthDay ? ' if it is' : ' on'} ${o.byDay.some((r) => r.n) ? 'the ' : ''}${listFmt(days)}`
      }
      if (o.bySetPos) text += ` (occurrence ${listFmt(o.bySetPos.map(String))} of each ${unit})`
    }
    if (!this.allDay && o.freq <= DAILY) {
      const e = this.#eff
      const times = this.#times().slice(0, 6).map((t) => {
        const ms = utcFromParts(2000, 0, 1) + t
        return neram(ms, { zone: 'UTC', locale }).format(e.bySecond!.some((s) => s) ? 'LTS' : 'LT')
      })
      text += ` at ${listFmt(times)}`
    }
    if (o.untilMs !== undefined) text += ` until ${neram(o.untilMs, { zone: this.tz, locale }).format('LL')}`
    if (o.count !== undefined) text += `, ${o.count} time${o.count === 1 ? '' : 's'}`
    return text
  }
}

// ---------------------------------------------------------------------------
// Parsing RFC 5545 text
// ---------------------------------------------------------------------------

const ICAL_DATE = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i

function icalDate(v: string, tz: string | undefined): { value: Neram; dateOnly: boolean; utc: boolean } {
  const m = ICAL_DATE.exec(v.trim())
  if (!m) throw new RangeError(`neram: invalid iCalendar date "${v}"`)
  const dateOnly = !m[4]
  const iso = dateOnly ? `${m[1]}-${m[2]}-${m[3]}` : `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`
  const utc = !!m[7]
  const value = utc ? neram(`${iso}Z`, { zone: tz ?? 'UTC' }) : neram(iso, { zone: tz ?? 'UTC' })
  return { value, dateOnly, utc }
}

/**
 * Parse RFC 5545 text into options. Accepts a full block (DTSTART / RRULE / RDATE / EXDATE lines)
 * or a bare "FREQ=…" / "RRULE:FREQ=…" line, in which case pass dtstart in `defaults`.
 */
export function parseRRule(text: string, defaults: Partial<RRuleOptions> = {}): RRuleOptions {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n|\\n/).map((l) => l.trim()).filter(Boolean)
  const opts: Partial<RRuleOptions> = {}
  let tz = defaults.tz
  let sawRule = false
  const rdate: NeramInput[] = []
  const exdate: NeramInput[] = []
  const dated: { name: string; params: Record<string, string>; values: string[] }[] = []

  for (const line of lines) {
    const colon = line.indexOf(':')
    const isBare = colon < 0 || /^FREQ=/i.test(line)
    const head = isBare ? 'RRULE' : line.slice(0, colon)
    const value = isBare ? line : line.slice(colon + 1)
    const [name, ...rawParams] = head.split(';')
    const params: Record<string, string> = {}
    for (const p of rawParams) {
      const eq = p.indexOf('=')
      params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '')
    }
    const N = name.toUpperCase()

    if (N === 'RRULE') {
      if (sawRule) throw new RangeError('neram: only one RRULE per rule is supported; use several rules for more')
      sawRule = true
      for (const part of value.split(';').filter(Boolean)) {
        const eq = part.indexOf('=')
        if (eq < 1) throw new RangeError(`neram: invalid RRULE part "${part}"`)
        const k = part.slice(0, eq).toUpperCase()
        const v = part.slice(eq + 1)
        const nums = () => v.split(',').map(Number)
        switch (k) {
          case 'FREQ': opts.freq = v.toLowerCase() as Frequency; break
          case 'INTERVAL': opts.interval = Number(v); break
          case 'COUNT': opts.count = Number(v); break
          case 'UNTIL': opts.until = v; break // resolved below, once the zone is known
          case 'WKST': opts.wkst = v.toUpperCase() as Weekday; break
          case 'BYMONTH': opts.byMonth = nums(); break
          case 'BYWEEKNO': opts.byWeekNo = nums(); break
          case 'BYYEARDAY': opts.byYearDay = nums(); break
          case 'BYMONTHDAY': opts.byMonthDay = nums(); break
          case 'BYDAY': opts.byDay = v.split(',') as ByDay[]; break
          case 'BYHOUR': opts.byHour = nums(); break
          case 'BYMINUTE': opts.byMinute = nums(); break
          case 'BYSECOND': opts.bySecond = nums(); break
          case 'BYSETPOS': opts.bySetPos = nums(); break
          default:
            if (k.startsWith('X-')) break // extensions are allowed and ignored
            throw new RangeError(`neram: unsupported RRULE part "${k}"`)
        }
      }
    } else if (N === 'DTSTART' || N === 'RDATE' || N === 'EXDATE') {
      dated.push({ name: N, params, values: value.split(',') })
    }
  }

  for (const d of dated) {
    if (d.name !== 'DTSTART') continue
    if (d.params.TZID) tz ??= d.params.TZID
    const parsed = icalDate(d.values[0], tz)
    if (parsed.utc && !tz) tz = 'UTC'
    opts.dtstart = parsed.value
    if (parsed.dateOnly || d.params.VALUE?.toUpperCase() === 'DATE') opts.allDay = true
  }
  for (const d of dated) {
    if (d.name === 'DTSTART') continue
    const zone = d.params.TZID ?? tz
    for (const v of d.values) (d.name === 'RDATE' ? rdate : exdate).push(icalDate(v, zone).value)
  }
  if (typeof opts.until === 'string') {
    const parsed = icalDate(opts.until, tz)
    opts.until = parsed.dateOnly ? parsed.value.format('YYYY-MM-DD') : parsed.value
  }
  if (!sawRule && !defaults.freq) throw new RangeError('neram: no RRULE found')
  if (sawRule && opts.freq === undefined && !defaults.freq) throw new RangeError('neram: RRULE has no FREQ')

  const merged = { ...opts, ...defaults } as RRuleOptions
  if (tz) merged.tz = tz
  if (rdate.length || defaults.rdate) merged.rdate = [...rdate, ...(defaults.rdate ?? [])]
  if (exdate.length || defaults.exdate) merged.exdate = [...exdate, ...(defaults.exdate ?? [])]
  if (merged.dtstart === undefined) throw new RangeError('neram: no DTSTART; pass { dtstart } as the second argument')
  return merged
}

/**
 * Create a recurrence rule from options, RFC 5545 text, or a stored toJSON() object.
 *   rrule({ freq: 'weekly', byDay: ['MO', 'WE'], dtstart: '2026-12-07 09:00', tz: 'Asia/Kolkata' })
 *   rrule('DTSTART;TZID=Asia/Kolkata:20261207T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE')
 *   rrule('FREQ=DAILY;COUNT=5', { dtstart: '2026-12-07 09:00', tz: 'UTC' })
 */
export function rrule(input: string | RRuleOptions | RRuleJSON, defaults: Partial<RRuleOptions> = {}): RRule {
  if (typeof input === 'string') return new RRule(parseRRule(input, defaults))
  return new RRule({ ...(input as RRuleOptions), ...defaults })
}
