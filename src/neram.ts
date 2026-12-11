import { daysInMonth, dayOfYear, fromWeekDate, isLeapYear, weekOfYear, weeksInYear } from './calendar.ts'
import { Duration, type DurationInput, duration, isDuration } from './duration.ts'
import { formatDate, type Numerals } from './format.ts'
import { clean, intlSettings } from './intl.ts'
import { canonicalLocale, localeData, publicLocaleData, type NeramLocaleData } from './locale.ts'
import { parseFormat, parseString, type Parsed } from './parse.ts'
import { interval, type Interval } from './interval.ts'
import { formatRelative, pickUnit, type RelativeTimeOptions } from './relative.ts'
import { FIXED_MS, MS_DAY, MS_WEEK, normalizeUnit, type Unit, type UnitInput } from './units.ts'
import {
  formatOffset,
  offsetMs,
  parseOffset,
  guessZone,
  isFixedZone,
  normalizeZone,
  offsetAt,
  wallFromEpoch,
  checkDisambiguation,
  type Disambiguation,
  wallToEpoch,
  wallToUtcMs,
  type Wall,
} from './zone.ts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A date given as fields. `month` is 0-11, as everywhere else in the API. */
export interface DateObject {
  year?: number
  month?: number
  date?: number
  day?: number
  hour?: number
  minute?: number
  second?: number
  millisecond?: number
}

/** Anything with epochMilliseconds: Temporal.Instant, Temporal.ZonedDateTime. */
export interface EpochLike {
  epochMilliseconds: number
  timeZoneId?: string
}

export type NeramInput = Neram | Date | number | string | DateObject | EpochLike | number[] | null | undefined

export interface ParseOptions {
  /** Custom format(s) to parse with, tried in order. */
  format?: string | string[]
  /** Reject input that does not round-trip through the format exactly. */
  strict?: boolean
  /** BCP 47 locale for names and formatting, e.g. "ta", "de-CH". */
  locale?: string
  /** Time zone: "local", "UTC", "+05:30" or an IANA name. */
  zone?: string
  /** Shorthand for zone: "UTC". */
  utc?: boolean
  /** Override the locale's first day of the week (0 = Sunday … 6 = Saturday). */
  weekStart?: number
  /**
   * A wall time that a daylight-saving change repeats or skips: 'compatible' (default, as in Temporal),
   * 'earlier', 'later', or 'reject' for an invalid date.
   */
  disambiguation?: Disambiguation
  /**
   * Text without a format that isn't ISO 8601, RFC 9557 or an email/HTTP date is invalid. true sends it to the
   * runtime's Date.parse instead, which reads it differently in different engines ('12/10/2026' is 10 December
   * in most of them). Default: neram.config().fallback, which is false.
   */
  fallback?: boolean
}

/** Options for neram.tz(input, zone, options). */
export type TzOptions = Pick<ParseOptions, 'format' | 'strict' | 'locale' | 'disambiguation' | 'fallback'>

export interface NeramConfig {
  locale: string
  zone: string
  weekStart?: number
  /**
   * Replace the Unicode spaces Intl puts in localized text (U+202F before "PM", U+00A0) with
   * plain spaces, so server and browser strings compare equal. Default true.
   */
  normalizeSpaces: boolean
  /** Send unrecognised text to Date.parse when no format is given. Default false. See ParseOptions.fallback. */
  fallback: boolean
  /** Digits for format() tokens: 'latn' (0-9, the default) or 'locale' (the locale's own). See FormatOptions. */
  numerals: Numerals
}

/** Options for format(). */
export interface FormatOptions {
  /** 'latn' (0-9) or 'locale' (the locale's own digits, as Intl writes them). Default: neram.config().numerals. */
  numerals?: Numerals
}

/** What this runtime is using, for comparing a server with a browser. */
export interface NeramEnvironment {
  /** The runtime's own zone */
  zone: string
  /** neram's default zone (neram.config) */
  defaultZone: string
  /** neram's default locale */
  locale: string
  /** The runtime's default locale */
  runtimeLocale: string
  /** ICU / CLDR / tz database versions. Node exposes these; browsers do not (undefined). */
  icu?: string
  cldr?: string
  tzdata?: string
  /** Intl APIs neram uses where present, with fallbacks where not. */
  features: {
    relativeTimeFormat: boolean
    listFormat: boolean
    durationFormat: boolean
    supportedValuesOf: boolean
    unitFormat: boolean
  }
}

export interface CalendarOptions {
  /** Shown for dates more than a week away. Default "L". */
  sameElse?: string
}

export interface BusinessDayOptions {
  /** Dates that are not business days. Compared by calendar day in this instance's zone. */
  holidays?: NeramInput[]
  /** Weekday numbers (0-6) to treat as weekend. Default: the locale's weekend. */
  weekend?: number[]
}

type Inclusivity = '()' | '[]' | '[)' | '(]'

const config: NeramConfig = { locale: 'en', zone: 'local', normalizeSpaces: true, fallback: false, numerals: 'latn' }

const intlCache = new Map<string, Intl.DateTimeFormat>()

// ---------------------------------------------------------------------------
// Neram
// ---------------------------------------------------------------------------

export class Neram {
  readonly #ms: number
  readonly #zone: string
  readonly #locale: string
  readonly #weekStart: number | undefined
  #wallCache: (Wall & { dow: number }) | undefined
  #offCache: number | undefined

  /** @internal Use `neram()` instead. */
  constructor(ms: number, zone: string, locale: string, weekStart?: number) {
    this.#ms = Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : NaN
    this.#zone = zone
    this.#locale = locale
    this.#weekStart = weekStart
  }

  #make(ms: number, zone = this.#zone, locale = this.#locale, weekStart = this.#weekStart): Neram {
    return new Neram(ms, zone, locale, weekStart)
  }

  #offset(): number {
    return (this.#offCache ??= this.isValid() ? offsetAt(this.#ms, this.#zone) : NaN)
  }

  #wall(): Wall & { dow: number } {
    if (!this.#wallCache) {
      this.#wallCache = this.isValid()
        ? wallFromEpoch(this.#ms, this.#offset())
        : { y: NaN, M: NaN, D: NaN, h: NaN, m: NaN, s: NaN, ms: NaN, dow: NaN }
    }
    return this.#wallCache
  }

  #fromWall(w: Wall): Neram {
    return this.#make(wallToEpoch(w, this.#zone))
  }

  #weekStartDay(): number {
    return this.#weekStart ?? config.weekStart ?? localeData(this.#locale).week.firstDay
  }

  #addMonths(n: number): Neram {
    const w = this.#wall()
    const total = w.y * 12 + w.M + roundCalendar(n)
    const y = Math.floor(total / 12)
    const M = total - y * 12
    return this.#fromWall({ ...w, y, M, D: Math.min(w.D, daysInMonth(y, M)) })
  }

  #addDays(n: number): Neram {
    const w = this.#wall()
    return this.#fromWall({ ...w, D: w.D + roundCalendar(n) })
  }

  #intl(opts: Intl.DateTimeFormatOptions, locale = this.#locale): string {
    if (!this.isValid()) return 'Invalid Date'
    const fixed = isFixedZone(this.#zone)
    const timeZone = this.#zone === 'local' ? undefined : fixed ? 'UTC' : this.#zone
    const key = `${locale}|${timeZone}|${JSON.stringify(opts)}`
    let f = intlCache.get(key)
    if (!f) {
      f = new Intl.DateTimeFormat(locale, { ...opts, timeZone })
      intlCache.set(key, f)
    }
    const out = clean(f.format(fixed ? this.#ms + offsetMs(this.#offset()) : this.#ms))
    return fixed && opts.timeZoneName ? out.replace(/UTC|GMT/, `GMT${formatOffset(this.#offset())}`) : out
  }

  // -- validity & identity ---------------------------------------------------

  isValid(): boolean {
    return !Number.isNaN(this.#ms)
  }

  clone(): Neram {
    return this
  }

  // -- getters / setters -----------------------------------------------------

  get(unit: UnitInput): number {
    const w = this.#wall()
    switch (normalizeUnit(unit)) {
      case 'year': return w.y
      case 'quarter': return Math.floor(w.M / 3) + 1
      case 'month': return w.M
      case 'week': return this.week()
      case 'isoWeek': return this.isoWeek()
      case 'date': return w.D
      case 'day': return w.dow
      case 'hour': return w.h
      case 'minute': return w.m
      case 'second': return w.s
      default: return w.ms
    }
  }

  set(unit: UnitInput, value: number): Neram
  set(values: DateObject): Neram
  set(unitOrValues: UnitInput | DateObject, value?: number): Neram {
    if (!this.isValid()) return this
    if (typeof unitOrValues === 'object') {
      let r: Neram = this
      const order: (keyof DateObject)[] = ['year', 'month', 'date', 'day', 'hour', 'minute', 'second', 'millisecond']
      for (const k of order) {
        const v = unitOrValues[k]
        if (v !== undefined) r = r.set(k, v)
      }
      return r
    }
    const v = value as number
    const w = { ...this.#wall() }
    switch (normalizeUnit(unitOrValues)) {
      case 'year':
        return this.#fromWall({ ...w, y: v, D: Math.min(w.D, daysInMonth(v, w.M)) })
      case 'quarter':
        return this.#addMonths((v - (Math.floor(w.M / 3) + 1)) * 3)
      case 'month': {
        const y = w.y + Math.floor(v / 12)
        const M = ((v % 12) + 12) % 12
        return this.#fromWall({ ...w, y, M, D: Math.min(w.D, daysInMonth(y, M)) })
      }
      case 'week': return this.#addDays((v - this.week()) * 7)
      case 'isoWeek': return this.#addDays((v - this.isoWeek()) * 7)
      case 'date': return this.#fromWall({ ...w, D: v })
      case 'day': return this.#addDays(v - w.dow)
      case 'hour': return this.#fromWall({ ...w, h: v })
      case 'minute': return this.#fromWall({ ...w, m: v })
      case 'second': return this.#fromWall({ ...w, s: v })
      default: return this.#fromWall({ ...w, ms: v })
    }
  }

  year(): number
  year(v: number): Neram
  year(v?: number): number | Neram { return v === undefined ? this.get('year') : this.set('year', v) }

  /** 0-11 */
  month(): number
  month(v: number): Neram
  month(v?: number): number | Neram { return v === undefined ? this.get('month') : this.set('month', v) }

  /** Day of the month, 1-31. */
  date(): number
  date(v: number): Neram
  date(v?: number): number | Neram { return v === undefined ? this.get('date') : this.set('date', v) }

  /** Day of the week, 0 (Sunday) - 6 (Saturday). */
  day(): number
  day(v: number): Neram
  day(v?: number): number | Neram { return v === undefined ? this.get('day') : this.set('day', v) }

  hour(): number
  hour(v: number): Neram
  hour(v?: number): number | Neram { return v === undefined ? this.get('hour') : this.set('hour', v) }

  minute(): number
  minute(v: number): Neram
  minute(v?: number): number | Neram { return v === undefined ? this.get('minute') : this.set('minute', v) }

  second(): number
  second(v: number): Neram
  second(v?: number): number | Neram { return v === undefined ? this.get('second') : this.set('second', v) }

  millisecond(): number
  millisecond(v: number): Neram
  millisecond(v?: number): number | Neram { return v === undefined ? this.get('millisecond') : this.set('millisecond', v) }

  /** 1-4 */
  quarter(): number
  quarter(v: number): Neram
  quarter(v?: number): number | Neram { return v === undefined ? this.get('quarter') : this.set('quarter', v) }

  /** 1-366 */
  dayOfYear(): number
  dayOfYear(v: number): Neram
  dayOfYear(v?: number): number | Neram {
    const w = this.#wall()
    const doy = dayOfYear(w.y, w.M, w.D)
    return v === undefined ? doy : this.#addDays(v - doy)
  }

  /** Day of the week with Monday = 1 … Sunday = 7. */
  isoWeekday(): number
  isoWeekday(v: number): Neram
  isoWeekday(v?: number): number | Neram {
    const iso = this.#wall().dow || 7
    return v === undefined ? iso : this.#addDays(v - iso)
  }

  /** Locale-aware weekday: 0 is the locale's first day of the week. */
  weekday(): number
  weekday(v: number): Neram
  weekday(v?: number): number | Neram {
    const wd = (this.#wall().dow - this.#weekStartDay() + 7) % 7
    return v === undefined ? wd : this.#addDays(v - wd)
  }

  #weekRule(): [firstDay: number, minimalDays: number] {
    return [this.#weekStartDay(), localeData(this.#locale).week.minimalDays]
  }

  /** Move to the same week number and weekday in another week-year, keeping the time. */
  #setWeekYear(y: number, week: number, idx: number, firstDay: number, minimalDays: number): Neram {
    if (!this.isValid()) return this
    const d = fromWeekDate(y, Math.min(week, weeksInYear(y, firstDay, minimalDays)), idx, firstDay, minimalDays)
    return this.#fromWall({ ...this.#wall(), ...d })
  }

  /** Locale week of the year (uses the locale's first day and minimal-days rule). Set it to move by whole weeks. */
  week(): number
  week(v: number): Neram
  week(v?: number): number | Neram {
    if (v !== undefined) return this.set('week', v)
    const w = this.#wall()
    return weekOfYear(w.y, w.M, w.D, ...this.#weekRule()).week
  }

  /** The year the locale week belongs to. Setting it keeps the week number and weekday. */
  weekYear(): number
  weekYear(v: number): Neram
  weekYear(v?: number): number | Neram {
    const w = this.#wall()
    const rule = this.#weekRule()
    const cur = weekOfYear(w.y, w.M, w.D, ...rule)
    return v === undefined ? cur.year : this.#setWeekYear(v, cur.week, this.weekday() as number, ...rule)
  }

  /** ISO 8601 week number, 1-53. Set it to move by whole weeks. */
  isoWeek(): number
  isoWeek(v: number): Neram
  isoWeek(v?: number): number | Neram {
    if (v !== undefined) return this.set('isoWeek', v)
    const w = this.#wall()
    return weekOfYear(w.y, w.M, w.D, 1, 4).week
  }

  /** The year the ISO week belongs to. Setting it keeps the ISO week number and weekday. */
  isoWeekYear(): number
  isoWeekYear(v: number): Neram
  isoWeekYear(v?: number): number | Neram {
    const w = this.#wall()
    const cur = weekOfYear(w.y, w.M, w.D, 1, 4)
    return v === undefined ? cur.year : this.#setWeekYear(v, cur.week, (w.dow + 6) % 7, 1, 4)
  }

  /** Locale weeks in this calendar year: 52 or 53. */
  weeksInYear(): number {
    return weeksInYear(this.year(), ...this.#weekRule())
  }

  /** Locale weeks in this date's week-year, which can differ from the calendar year near 1 January. */
  weeksInWeekYear(): number {
    return weeksInYear(this.weekYear(), ...this.#weekRule())
  }

  /** ISO weeks in this calendar year: 52 or 53. */
  isoWeeksInYear(): number {
    return weeksInYear(this.year(), 1, 4)
  }

  /** ISO weeks in this date's ISO week-year. */
  isoWeeksInISOWeekYear(): number {
    return weeksInYear(this.isoWeekYear(), 1, 4)
  }

  /**
   * Week of the month, 1-6: the row this date is on in a month calendar whose weeks start on the
   * locale's first day (or weekStart).
   */
  weekOfMonth(): number {
    const w = this.#wall()
    const firstIdx = (w.dow - (w.D - 1) % 7 - this.#weekStartDay() + 14) % 7
    return Math.floor((w.D - 1 + firstIdx) / 7) + 1
  }

  daysInMonth(): number {
    const w = this.#wall()
    return daysInMonth(w.y, w.M)
  }

  isLeapYear(): boolean {
    return isLeapYear(this.year())
  }

  // -- manipulation ----------------------------------------------------------

  /**
   * Add time. Calendar units (day and up) keep the wall-clock time across DST changes;
   * exact units (hour and down) add elapsed time.
   *   neram().add(3, 'day')
   *   neram().add({ months: 1, hours: 2 })
   *   neram().add('P1DT12H')
   */
  add(amount: number, unit?: UnitInput): Neram
  add(amount: DurationInput): Neram
  add(amount: number | DurationInput, unit?: UnitInput): Neram {
    if (!this.isValid()) return this
    if (typeof amount !== 'number') {
      const dur = isDuration(amount) ? amount : duration(amount as DurationInput)
      if (!dur.isValid()) return this.#make(NaN)
      const o = dur.toObject()
      let r: Neram = this
      if (o.years || o.months) r = r.#addMonths(o.years * 12 + o.months)
      if (o.weeks || o.days) r = r.#addDays(o.weeks * 7 + o.days)
      const exact = o.hours * 3600000 + o.minutes * 60000 + o.seconds * 1000 + o.milliseconds
      return exact ? r.#make(r.#ms + exact) : r
    }
    const u = normalizeUnit(unit ?? 'millisecond') as Unit
    switch (u) {
      case 'year': return this.#addMonths(amount * 12)
      case 'quarter': return this.#addMonths(amount * 3)
      case 'month': return this.#addMonths(amount)
      case 'week':
      case 'isoWeek': return this.#addDays(amount * 7)
      case 'day':
      case 'date': return this.#addDays(amount)
      default: return this.#make(this.#ms + amount * (FIXED_MS[u] ?? 1))
    }
  }

  subtract(amount: number, unit?: UnitInput): Neram
  subtract(amount: DurationInput): Neram
  subtract(amount: number | DurationInput, unit?: UnitInput): Neram {
    if (typeof amount === 'number') return this.add(-amount, unit)
    return this.add((isDuration(amount) ? amount : duration(amount)).negate())
  }

  startOf(unit: UnitInput): Neram {
    if (!this.isValid()) return this
    const u = normalizeUnit(unit) as Unit
    const w = { ...this.#wall() }
    const midnight = { h: 0, m: 0, s: 0, ms: 0 }
    switch (u) {
      case 'year': return this.#fromWall({ ...w, ...midnight, M: 0, D: 1 })
      case 'quarter': return this.#fromWall({ ...w, ...midnight, M: Math.floor(w.M / 3) * 3, D: 1 })
      case 'month': return this.#fromWall({ ...w, ...midnight, D: 1 })
      case 'week': return this.#fromWall({ ...w, ...midnight, D: w.D - ((w.dow - this.#weekStartDay() + 7) % 7) })
      case 'isoWeek': return this.#fromWall({ ...w, ...midnight, D: w.D - ((w.dow + 6) % 7) })
      case 'day':
      case 'date': return this.#fromWall({ ...w, ...midnight })
      // Sub-day units: trim elapsed time so repeated DST hours stay on the right side.
      case 'hour': return this.#make(this.#ms - (w.m * 60000 + w.s * 1000 + w.ms))
      case 'minute': return this.#make(this.#ms - (w.s * 1000 + w.ms))
      case 'second': return this.#make(this.#ms - w.ms)
      default: return this
    }
  }

  endOf(unit: UnitInput): Neram {
    const u = normalizeUnit(unit) as Unit
    if (u === 'millisecond') return this
    return this.startOf(u).add(1, u === 'date' ? 'day' : u).subtract(1, 'millisecond')
  }

  /** Round to the nearest unit boundary: neram('10:40').round('hour') → 11:00. */
  round(unit: UnitInput): Neram {
    if (!this.isValid()) return this
    const u = normalizeUnit(unit) as Unit
    const start = this.startOf(u)
    const next = start.add(1, u === 'date' ? 'day' : u)
    return this.#ms - start.#ms < next.#ms - this.#ms ? start : next
  }

  /** Keep the date inside [min, max]. */
  clamp(min: NeramInput, max: NeramInput): Neram {
    const lo = this.#coerce(min)
    const hi = this.#coerce(max)
    if (this.#ms < lo.#ms) return lo.tz(this.#zone)
    if (this.#ms > hi.#ms) return hi.tz(this.#zone)
    return this
  }

  // -- zones -----------------------------------------------------------------

  /**
   * The same instant in another zone, or (keepLocalTime) the same wall time in another zone.
   *   neram('2026-12-04T09:00Z').tz('Asia/Kolkata').format('HH:mm') → "14:30"
   */
  tz(zone: string, keepLocalTime = false): Neram {
    const z = normalizeZone(zone)
    if (!this.isValid()) return this.#make(NaN, z)
    if (keepLocalTime) return this.#make(wallToEpoch(this.#wall(), z), z)
    return this.#make(this.#ms, z)
  }

  utc(keepLocalTime = false): Neram {
    return this.tz('UTC', keepLocalTime)
  }

  local(keepLocalTime = false): Neram {
    return this.tz('local', keepLocalTime)
  }

  /** The IANA name (or "UTC" / "+05:30") of this instance's zone. */
  timezone(): string {
    return this.#zone === 'local' ? guessZone() : this.#zone
  }

  isUTC(): boolean {
    return this.#zone === 'UTC'
  }

  isLocal(): boolean {
    return this.#zone === 'local'
  }

  /**
   * Offset from UTC in minutes; with an argument, switch to that fixed offset. Whole minutes for every zone today;
   * before standard time, zones kept local mean time, so an offset can have seconds: -04:16:48 is -256.8.
   */
  utcOffset(): number
  utcOffset(offset: number | string, keepLocalTime?: boolean): Neram
  utcOffset(offset?: number | string, keepLocalTime = false): number | Neram {
    if (offset === undefined) return this.#offset()
    let mins: number
    if (typeof offset === 'string') {
      mins = normalizeZone(offset) === 'UTC' ? 0 : (parseOffset(offset) ?? Number.NaN)
    } else {
      mins = Math.abs(offset) < 16 ? offset * 60 : offset
    }
    if (Number.isNaN(mins)) throw new RangeError(`neram: invalid offset "${offset}"`)
    return this.tz(mins === 0 ? 'UTC' : formatOffset(mins), keepLocalTime)
  }

  /** True when daylight-saving time is in effect in this instance's zone. */
  isDST(): boolean {
    if (!this.isValid()) return false
    const y = this.year()
    const jan = offsetAt(Date.UTC(y, 0, 1), this.#zone)
    const jul = offsetAt(Date.UTC(y, 6, 1), this.#zone)
    return jan !== jul && this.#offset() === Math.max(jan, jul)
  }

  // -- locale ----------------------------------------------------------------

  /** Month and weekday names and week rules for this value's locale. Day.js-compatible. */
  localeData(): NeramLocaleData {
    return publicLocaleData(this.#locale)
  }

  locale(): string
  locale(locale: string): Neram
  locale(locale?: string): string | Neram {
    if (locale === undefined) return this.#locale
    return this.#make(this.#ms, this.#zone, canonicalLocale(locale))
  }

  /** Override the locale's first day of the week (0 = Sunday … 6 = Saturday). */
  weekStart(): number
  weekStart(day: number): Neram
  weekStart(day?: number): number | Neram {
    if (day === undefined) return this.#weekStartDay()
    return this.#make(this.#ms, this.#zone, this.#locale, day)
  }

  // -- display ---------------------------------------------------------------

  /**
   * Format with Day.js tokens, plus:
   *   W/WW ISO week · GGGG ISO week-year · E ISO weekday · Qo ordinal quarter
   *   z/zzz zone name · S…SSSSSSSSS fraction · L LL LLL LLLL LT LTS (via Intl)
   *
   * Digits are 0-9 by default, so a format such as 'YYYY-MM-DD' stays machine-readable in any locale.
   * `{ numerals: 'locale' }` (or neram.config({ numerals: 'locale' })) writes them as the locale does, as Intl and
   * the L… tokens already do: '٤ ديسمبر' in ar-EG. X and x stay 0-9.
   */
  format(fmt = 'YYYY-MM-DDTHH:mm:ssZ', opts: FormatOptions = {}): string {
    if (!this.isValid()) return 'Invalid Date'
    return formatDate(
      {
        wall: this.#wall(),
        ms: this.#ms,
        offset: this.#offset(),
        locale: this.#locale,
        weekStart: this.#weekStartDay(),
        intl: (o) => this.#intl(o),
        numerals: opts.numerals ?? config.numerals,
      },
      fmt,
    )
  }

  /** Format with Intl options: neram().toLocaleString({ dateStyle: 'full' }, 'ta') */
  toLocaleString(opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'medium' }, locale?: string): string {
    return this.#intl(opts, locale ? canonicalLocale(locale) : this.#locale)
  }

  /** "in 3 hours", "yesterday", "2 months ago" — relative to another date. */
  from(other: NeramInput, opts: RelativeTimeOptions = {}): string {
    if (!this.isValid()) return 'Invalid Date'
    const that = this.#coerce(other)
    if (!that.isValid()) return 'Invalid Date'
    const ms = this.#ms - that.#ms
    const { value, unit } = pickUnit(ms, this.diff(that, 'month', true))
    return formatRelative(value, unit, opts.locale ?? this.#locale, opts)
  }

  fromNow(opts: RelativeTimeOptions = {}): string {
    return this.from(this.#make(Date.now()), opts)
  }

  to(other: NeramInput, opts: RelativeTimeOptions = {}): string {
    if (!this.isValid()) return 'Invalid Date'
    return this.#coerce(other).locale(this.#locale).from(this, opts)
  }

  toNow(opts: RelativeTimeOptions = {}): string {
    return this.to(this.#make(Date.now()), opts)
  }

  /** "Today at 3:00 PM", "Tomorrow at 9:00 AM", "Last Friday at …", or a date. */
  calendar(reference?: NeramInput, opts: CalendarOptions = {}): string {
    if (!this.isValid()) return 'Invalid Date'
    const ref = (reference === undefined ? this.#make(Date.now()) : this.#coerce(reference)).tz(this.#zone)
    const days = this.startOf('day').diff(ref.startOf('day'), 'day')
    const en = this.#locale.toLowerCase().startsWith('en')
    const at = en ? ' at ' : ' '
    const time = this.format('LT')
    const cap = (s: string) => s.charAt(0).toLocaleUpperCase(this.#locale) + s.slice(1)
    if (Math.abs(days) <= 1) return cap(formatRelative(days, 'day', this.#locale)) + at + time
    const wd = localeData(this.#locale).weekdays[this.day()]
    if (days > 1 && days < 7) return cap(wd) + at + time
    if (days < -1 && days > -7) return (en ? `Last ${wd}` : cap(wd)) + at + time
    return this.format(opts.sameElse ?? 'L')
  }

  // -- comparison ------------------------------------------------------------

  #coerce(input: NeramInput): Neram {
    return input instanceof Neram ? input : neram(input, { zone: this.#zone, locale: this.#locale })
  }

  /**
   * Difference in a unit, truncated toward zero unless `float`.
   * Months and years are calendar-aware; days and weeks count local calendar days (DST-safe).
   */
  diff(other: NeramInput, unit: UnitInput = 'millisecond', float = false): number {
    const that = this.#coerce(other)
    if (!this.isValid() || !that.isValid()) return NaN
    const u = normalizeUnit(unit) as Unit
    const wallDelta = this.#ms + offsetMs(this.#offset()) - (that.#ms + offsetMs(that.#offset()))
    let r: number
    switch (u) {
      case 'year': r = monthDiff(this, that) / 12; break
      case 'quarter': r = monthDiff(this, that) / 3; break
      case 'month': r = monthDiff(this, that); break
      case 'week':
      case 'isoWeek': r = wallDelta / MS_WEEK; break
      case 'day':
      case 'date': r = wallDelta / MS_DAY; break
      default: r = (this.#ms - that.#ms) / (FIXED_MS[u] ?? 1)
    }
    return float ? r : Math.trunc(r) || 0
  }

  /** Whole Duration between two dates, calendar-correct: 1 year 2 months 3 days … */
  /** The interval from this date up to `end`, which isn't included: neram('09:00').until('17:00'). */
  until(end: NeramInput): Interval {
    return interval(this, end)
  }

  durationTo(other: NeramInput): Duration {
    const that = this.#coerce(other)
    if (!this.isValid() || !that.isValid()) return duration(NaN)
    const sign = that.#ms < this.#ms ? -1 : 1
    let [a, b] = sign > 0 ? [this, that] : [that, this]
    const months = Math.trunc(monthDiff(b, a))
    a = a.add(months, 'month')
    const days = Math.trunc(b.diff(a, 'day'))
    a = a.add(days, 'day')
    const rest = b.#ms - a.#ms
    return duration({ months: sign * months, days: sign * days, milliseconds: sign * rest }).normalize()
  }

  isBefore(other: NeramInput, unit?: UnitInput): boolean {
    const that = this.#coerce(other)
    return unit ? this.endOf(unit).#ms < that.#ms : this.#ms < that.#ms
  }

  isAfter(other: NeramInput, unit?: UnitInput): boolean {
    const that = this.#coerce(other)
    return unit ? this.startOf(unit).#ms > that.#ms : this.#ms > that.#ms
  }

  isSame(other: NeramInput, unit?: UnitInput): boolean {
    const that = this.#coerce(other)
    if (!unit) return this.#ms === that.#ms
    return this.startOf(unit).#ms <= that.#ms && that.#ms <= this.endOf(unit).#ms
  }

  isSameOrBefore(other: NeramInput, unit?: UnitInput): boolean {
    return this.isSame(other, unit) || this.isBefore(other, unit)
  }

  isSameOrAfter(other: NeramInput, unit?: UnitInput): boolean {
    return this.isSame(other, unit) || this.isAfter(other, unit)
  }

  isBetween(a: NeramInput, b: NeramInput, unit?: UnitInput, inclusivity: Inclusivity = '()'): boolean {
    const [lo, hi] = [this.#coerce(a), this.#coerce(b)].sort((x, y) => x.#ms - y.#ms)
    const left = inclusivity[0] === '[' ? this.isSameOrAfter(lo, unit) : this.isAfter(lo, unit)
    const right = inclusivity[1] === ']' ? this.isSameOrBefore(hi, unit) : this.isBefore(hi, unit)
    return left && right
  }

  isToday(): boolean {
    return this.isSame(this.#make(Date.now()), 'day')
  }

  isTomorrow(): boolean {
    return this.isSame(this.#make(Date.now()).add(1, 'day'), 'day')
  }

  isYesterday(): boolean {
    return this.isSame(this.#make(Date.now()).subtract(1, 'day'), 'day')
  }

  isPast(): boolean {
    return this.#ms < Date.now()
  }

  isFuture(): boolean {
    return this.#ms > Date.now()
  }

  // -- business days ---------------------------------------------------------

  isWeekend(weekend?: number[]): boolean {
    return (weekend === undefined ? localeData(this.#locale).week.weekend : checkWeekend(weekend)).includes(this.day())
  }

  isBusinessDay(opts: BusinessDayOptions = {}): boolean {
    if (this.isWeekend(opts.weekend)) return false
    if (!opts.holidays?.length) return true
    return !this.#holidaySet(opts).has(this.format('YYYY-MM-DD'))
  }

  /** Step over weekends and holidays. Negative n goes backwards. */
  addBusinessDays(n: number, opts: BusinessDayOptions = {}): Neram {
    if (!Number.isInteger(n)) throw new RangeError(`neram: business days must be a whole number, got ${n}`)
    if (opts.weekend !== undefined) checkWeekend(opts.weekend)
    const set = this.#holidaySet(opts)
    if (!this.isValid()) return this
    const step = n < 0 ? -1 : 1
    let left = Math.abs(n)
    let r: Neram = this
    while (left > 0) {
      r = r.#addDays(step)
      if (!r.isWeekend(opts.weekend) && !set.has(r.format('YYYY-MM-DD'))) left--
    }
    return r
  }

  subtractBusinessDays(n: number, opts: BusinessDayOptions = {}): Neram {
    return this.addBusinessDays(-n, opts)
  }

  /** Business days from this date (exclusive) to `other` (inclusive); negative if earlier. */
  businessDaysUntil(other: NeramInput, opts: BusinessDayOptions = {}): number {
    if (opts.weekend !== undefined) checkWeekend(opts.weekend)
    const target = this.#coerce(other)
    if (!this.isValid() || !target.isValid()) return NaN
    const that = target.tz(this.#zone).startOf('day')
    let cur = this.startOf('day')
    const step = that.#ms < cur.#ms ? -1 : 1
    const set = this.#holidaySet(opts)
    let count = 0
    while (step > 0 ? cur.#ms < that.#ms : cur.#ms > that.#ms) {
      cur = cur.#addDays(step)
      if (!cur.isWeekend(opts.weekend) && !set.has(cur.format('YYYY-MM-DD'))) count += step
    }
    return count
  }

  #holidaySet(opts: BusinessDayOptions): Set<string> {
    return new Set(
      (opts.holidays ?? []).map((h) => {
        const d = this.#coerce(h)
        if (!d.isValid()) throw new RangeError(`neram: invalid holiday ${JSON.stringify(h)}`)
        return d.tz(this.#zone).format('YYYY-MM-DD')
      }),
    )
  }

  // -- conversion ------------------------------------------------------------

  valueOf(): number {
    return this.#ms
  }

  /** Seconds since the epoch. */
  unix(): number {
    return Math.floor(this.#ms / 1000)
  }

  toDate(): Date {
    return new Date(this.#ms)
  }

  toISOString(): string {
    return new Date(this.#ms).toISOString()
  }

  /**
   * RFC 9557 / Temporal string with the zone kept:
   * "2026-12-04T14:30:00+05:30[Asia/Kolkata]"
   */
  toZonedISOString(): string {
    if (!this.isValid()) return 'Invalid Date'
    const frac = this.#wall().ms ? '.SSS' : ''
    return `${this.format(`YYYY-MM-DDTHH:mm:ss${frac}Z`)}[${this.timezone()}]`
  }

  /** A Temporal.ZonedDateTime, where the runtime has Temporal. */
  toTemporal(): unknown {
    const T = (globalThis as { Temporal?: { ZonedDateTime: { from(s: string): unknown } } }).Temporal
    if (!T) throw new Error('neram: Temporal is not available in this runtime')
    return T.ZonedDateTime.from(this.toZonedISOString())
  }

  toJSON(): string | null {
    return this.isValid() ? this.toISOString() : null
  }

  toString(): string {
    return this.isValid() ? new Date(this.#ms).toUTCString() : 'Invalid Date'
  }

  toObject(): Required<Omit<DateObject, 'day'>> {
    const w = this.#wall()
    return { year: w.y, month: w.M, date: w.D, hour: w.h, minute: w.m, second: w.s, millisecond: w.ms }
  }

  toArray(): number[] {
    const w = this.#wall()
    return [w.y, w.M, w.D, w.h, w.m, w.s, w.ms]
  }

  [Symbol.toPrimitive](hint: string): string | number {
    return hint === 'number' ? this.#ms : this.toString()
  }

  get [Symbol.toStringTag](): string {
    return 'Neram'
  }
}

function monthDiff(a: Neram, b: Neram): number {
  // Day.js algorithm: whole months, then the fraction of the month in progress.
  if (a.date() < b.date()) return -monthDiff(b, a)
  const whole = (b.year() - a.year()) * 12 + (b.month() - a.month())
  const anchor = a.add(whole, 'month').valueOf()
  const behind = b.valueOf() - anchor < 0
  const anchor2 = a.add(whole + (behind ? -1 : 1), 'month').valueOf()
  return -(whole + (b.valueOf() - anchor) / (behind ? anchor - anchor2 : anchor2 - anchor)) || 0
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

function resolve(
  parsed: Parsed,
  zone: string,
  zoneGiven: boolean,
  disambiguation: Disambiguation,
): { ms: number; zone: string } {
  if (parsed.kind === 'epoch') return { ms: parsed.ms, zone }
  let z = zone
  if (parsed.zone && !zoneGiven) z = normalizeZone(parsed.zone)
  if (parsed.offset !== undefined) return { ms: wallToUtcMs(parsed.wall) - offsetMs(parsed.offset), zone: z }
  return { ms: wallToEpoch(parsed.wall, z, disambiguation), zone: z }
}

function isEpochLike(x: unknown): x is EpochLike {
  return typeof x === 'object' && x !== null && typeof (x as EpochLike).epochMilliseconds === 'number'
}

/**
 * Create a date.
 *   neram()                                   now
 *   neram('2026-12-04')                       local midnight
 *   neram('2026-12-04T10:00+05:30')           exact instant
 *   neram('2026-12-04T10:00[Asia/Tokyo]')     RFC 9557 — wall time in that zone
 *   neram('04/12/2026', 'DD/MM/YYYY')         custom format
 *   neram('04/12/2026', 'DD/MM/YYYY', true)   strict
 *   neram({ year: 2026, month: 11, date: 4 }) fields
 *   neram(Temporal.Now.instant())             Temporal interop
 */
function create(
  input?: NeramInput,
  formatOrOpts?: string | string[] | ParseOptions,
  localeOrStrict?: string | boolean,
  strict?: boolean,
): Neram {
  let opts: ParseOptions = {}
  if (typeof formatOrOpts === 'string' || Array.isArray(formatOrOpts)) opts.format = formatOrOpts
  else if (formatOrOpts) opts = { ...formatOrOpts }
  if (typeof localeOrStrict === 'boolean') opts.strict = localeOrStrict
  else if (typeof localeOrStrict === 'string') opts.locale = localeOrStrict
  if (typeof strict === 'boolean') opts.strict = strict

  const locale = opts.locale ? canonicalLocale(opts.locale) : config.locale
  const zoneGiven = opts.utc === true || opts.zone !== undefined
  let zone = normalizeZone(opts.utc ? 'UTC' : (opts.zone ?? config.zone))
  const ws = opts.weekStart
  const dis = checkDisambiguation(opts.disambiguation)

  if (input instanceof Neram) {
    let r = input
    if (zoneGiven) r = r.tz(zone)
    if (opts.locale) r = r.locale(locale)
    if (ws !== undefined) r = r.weekStart(ws)
    return r
  }

  let ms: number
  if (input === undefined) ms = Date.now()
  else if (input === null) ms = NaN
  else if (input instanceof Date) ms = input.getTime()
  else if (typeof input === 'number') ms = input
  else if (typeof input === 'string') {
    const formats = opts.format === undefined ? undefined : Array.isArray(opts.format) ? opts.format : [opts.format]
    if (!formats) {
      ;({ ms, zone } = resolve(parseString(input, opts.fallback ?? config.fallback), zone, zoneGiven, dis))
    } else {
      ms = NaN
      for (const f of formats) {
        const r = resolve(parseFormat(input, f, locale, ws ?? config.weekStart), zone, zoneGiven, dis)
        if (Number.isNaN(r.ms)) continue
        if (opts.strict && new Neram(r.ms, r.zone, locale, ws).format(f) !== input.trim()) continue
        ;({ ms, zone } = r)
        break
      }
    }
  } else if (Array.isArray(input)) {
    const [y = new Date().getFullYear(), M = 0, D = 1, h = 0, m = 0, s = 0, mss = 0] = input
    const w = { y, M, D, h, m, s, ms: mss }
    ms = input.length >= 1 && input.length <= 7 && isValidWall(w) ? wallToEpoch(w, zone, dis) : NaN
  } else if (isEpochLike(input)) {
    ms = input.epochMilliseconds
    if (input.timeZoneId && !zoneGiven) zone = normalizeZone(input.timeZoneId)
  } else if (typeof input === 'object') {
    const o = objectFields(input as Record<string, unknown>)
    const w = o && {
      y: o.year ?? new Date().getFullYear(),
      M: o.month ?? 0,
      D: o.date ?? 1,
      h: o.hour ?? 0,
      m: o.minute ?? 0,
      s: o.second ?? 0,
      ms: o.millisecond ?? 0,
    }
    ms = w && isValidWall(w) ? wallToEpoch(w, zone, dis) : NaN
  } else {
    ms = NaN
  }
  return new Neram(ms, zone, locale, ws)
}


/** Round half away from zero, so add(1.5, 'month') and subtract(1.5, 'month') mirror each other. */
function roundCalendar(n: number): number {
  return n < 0 ? -Math.round(-n) : Math.round(n)
}

function checkWeekend(weekend: number[]): number[] {
  if (!Array.isArray(weekend) || weekend.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    throw new RangeError(`neram: weekend must list weekday numbers 0-6 (0 = Sunday), got ${JSON.stringify(weekend)}`)
  }
  if (new Set(weekend).size === 7) throw new RangeError('neram: weekend cannot include every day of the week')
  return weekend
}

const OBJECT_KEYS: Record<string, keyof DateObject> = {
  year: 'year', years: 'year', y: 'year',
  month: 'month', months: 'month', M: 'month',
  date: 'date', dates: 'date', D: 'date', d: 'date', day: 'date', days: 'date',
  hour: 'hour', hours: 'hour', h: 'hour',
  minute: 'minute', minutes: 'minute', m: 'minute',
  second: 'second', seconds: 'second', s: 'second',
  millisecond: 'millisecond', milliseconds: 'millisecond', ms: 'millisecond',
}

/** Fields of a date object, or undefined when it has no known field, an unknown field or a non-number. */
function objectFields(input: Record<string, unknown>): DateObject | undefined {
  const out: DateObject = {}
  let any = false
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue
    const key = OBJECT_KEYS[k]
    if (!key || typeof v !== 'number' || out[key] !== undefined) return undefined
    out[key] = v
    any = true
  }
  return any ? out : undefined
}

/** True when every field is a whole number inside its range (no rolling Feb 30 into March). */
function isValidWall(w: Wall): boolean {
  const ints = [w.y, w.M, w.D, w.h, w.m, w.s, w.ms]
  if (!ints.every(Number.isInteger)) return false
  return (
    w.M >= 0 && w.M <= 11 && w.D >= 1 && w.D <= daysInMonth(w.y, w.M) &&
    w.h >= 0 && w.h <= 23 && w.m >= 0 && w.m <= 59 && w.s >= 0 && w.s <= 59 && w.ms >= 0 && w.ms <= 999
  )
}

// ---------------------------------------------------------------------------
// Statics
// ---------------------------------------------------------------------------

export type Plugin<O = unknown> = (option: O, cls: typeof Neram, factory: typeof neram) => void
const installed = new Set<Plugin<never>>()

function toNerams(args: (NeramInput | NeramInput[])[]): Neram[] {
  return (args.length === 1 && Array.isArray(args[0]) && !(typeof args[0][0] === 'number') ? (args[0] as NeramInput[]) : (args as NeramInput[]))
    .map((a) => create(a))
    .filter((d) => d.isValid())
}

export const neram = Object.assign(create, {
  /**
   * A span of time, [start, end):
   *   neram.interval(start, end)
   *   neram.interval(start, 'PT2H')
   *   neram.interval('2026-12-10T09:00Z/2026-12-10T17:00Z')
   */
  interval,

  /** Parse in UTC: neram.utc('2026-12-04 10:00') */
  utc(input?: NeramInput, format?: string | string[], strict?: boolean): Neram {
    return create(input, { format, strict, utc: true })
  },

  /**
   * Parse a wall time in a zone, or convert an instant to it: neram.tz('2026-03-08 02:30', 'America/New_York').
   * The third argument is a format, or options: { format, strict, disambiguation }.
   */
  tz(input: NeramInput, zone: string, formatOrOpts?: string | string[] | TzOptions): Neram {
    const opts = typeof formatOrOpts === 'string' || Array.isArray(formatOrOpts) ? { format: formatOrOpts } : formatOrOpts
    return create(input, { ...opts, zone })
  },

  /** From seconds since the epoch. */
  unix(seconds: number): Neram {
    return create(seconds * 1000)
  },

  now(): Neram {
    return create()
  },

  duration,
  isDuration,
  Duration,
  Neram,

  isNeram(x: unknown): x is Neram {
    return x instanceof Neram
  },

  min(...dates: (NeramInput | NeramInput[])[]): Neram | null {
    const list = toNerams(dates)
    return list.length ? list.reduce((a, b) => (b.valueOf() < a.valueOf() ? b : a)) : null
  },

  max(...dates: (NeramInput | NeramInput[])[]): Neram | null {
    const list = toNerams(dates)
    return list.length ? list.reduce((a, b) => (b.valueOf() > a.valueOf() ? b : a)) : null
  },

  /** Sorted copy, earliest first. */
  sort(dates: NeramInput[]): Neram[] {
    return dates.map((d) => create(d)).sort((a, b) => a.valueOf() - b.valueOf())
  },

  /**
   * Every date from start to end (inclusive) in steps:
   * neram.range('2026-12-01', '2026-12-07')           — 7 days
   * neram.range(start, end, { unit: 'week', step: 2 })
   */
  range(
    start: NeramInput,
    end: NeramInput,
    opts: { unit?: UnitInput; step?: number; exclusive?: boolean; limit?: number } = {},
  ): Neram[] {
    const unit = normalizeUnit(opts.unit ?? 'day') as Unit
    const size = opts.step ?? 1
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      throw new RangeError(`neram: range step must be a positive number, got ${String(size)}`)
    }
    if (!(unit in FIXED_MS) && !Number.isInteger(size)) {
      throw new RangeError(`neram: range step must be a whole number of ${unit}s, got ${size}`)
    }
    const limit = opts.limit ?? 100000
    if (!Number.isInteger(limit) || limit < 0) throw new RangeError(`neram: range limit must be a whole number, got ${limit}`)
    const a = create(start)
    const b = create(end)
    if (!a.isValid() || !b.isValid()) return []
    const step = size * (b.valueOf() < a.valueOf() ? -1 : 1)
    const out: Neram[] = []
    for (let i = 0; ; i++) {
      const cur = a.add(step * i, unit)
      const past = step > 0 ? cur.valueOf() > b.valueOf() : cur.valueOf() < b.valueOf()
      if (past || (opts.exclusive && cur.valueOf() === b.valueOf())) break
      if (out.length === limit) {
        throw new RangeError(`neram: range has more than ${limit} dates; use a larger step or pass { limit }`)
      }
      out.push(cur)
    }
    return out
  },

  /** Get or set the default locale for new instances. */
  locale(locale?: string): string {
    if (locale !== undefined) config.locale = canonicalLocale(locale)
    return config.locale
  },

  /** Month and weekday names and week rules for a locale (the default locale if omitted). Day.js-compatible. */
  localeData(locale?: string): NeramLocaleData {
    return publicLocaleData(locale ? canonicalLocale(locale) : config.locale)
  },

  /**
   * Versions and features of this runtime's date data. Log it on the server and in the browser:
   * if icu/cldr/tzdata or the zone differ, localized text or future DST changes may differ too.
   */
  environment(): NeramEnvironment {
    const v = (globalThis as { process?: { versions?: Record<string, string> } }).process?.versions ?? {}
    const I = Intl as unknown as Record<string, unknown>
    let unitFormat = true
    try {
      new Intl.NumberFormat('en', { style: 'unit', unit: 'hour' })
    } catch {
      unitFormat = false
    }
    return {
      zone: guessZone(),
      defaultZone: config.zone === 'local' ? guessZone() : config.zone,
      locale: config.locale,
      runtimeLocale: new Intl.DateTimeFormat().resolvedOptions().locale,
      icu: v.icu,
      cldr: v.cldr,
      tzdata: v.tz,
      features: {
        relativeTimeFormat: typeof I.RelativeTimeFormat === 'function',
        listFormat: typeof I.ListFormat === 'function',
        durationFormat: typeof I.DurationFormat === 'function',
        supportedValuesOf: typeof I.supportedValuesOf === 'function',
        unitFormat,
      },
    }
  },

  /** The runtime's IANA time zone. */
  guess(): string {
    return guessZone()
  },

  /** Every IANA zone the runtime knows (where Intl.supportedValuesOf exists). */
  zones(): string[] {
    const sv = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
    return sv ? sv('timeZone') : []
  },

  /** Set defaults: neram.config({ locale: 'ta', zone: 'Asia/Kolkata', weekStart: 1 }) */
  config(next: Partial<NeramConfig> = {}): Readonly<NeramConfig> {
    if (next.locale !== undefined) config.locale = canonicalLocale(next.locale)
    if (next.zone !== undefined) config.zone = normalizeZone(next.zone)
    if ('weekStart' in next) config.weekStart = next.weekStart
    if (next.fallback !== undefined) config.fallback = next.fallback
    if (next.numerals !== undefined) {
      if (next.numerals !== 'latn' && next.numerals !== 'locale') {
        throw new RangeError(`neram: numerals must be 'latn' or 'locale', got ${String(next.numerals)}`)
      }
      config.numerals = next.numerals
    }
    if (next.normalizeSpaces !== undefined) intlSettings.normalizeSpaces = config.normalizeSpaces = next.normalizeSpaces
    return { ...config }
  },

  /** Day.js-style plugins: (option, NeramClass, neram) => void. Installed once. */
  extend<O>(plugin: Plugin<O>, option?: O): typeof neram {
    if (!installed.has(plugin as Plugin<never>)) {
      plugin(option as O, Neram, neram)
      installed.add(plugin as Plugin<never>)
    }
    return neram
  },
})
