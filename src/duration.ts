import { clean, formatList, formatUnit } from './intl.ts'
import { formatRelative, pickUnit, type RelativeTimeOptions } from './relative.ts'
import { MS_DAY, MS_HOUR, MS_MINUTE, MS_MONTH, MS_SECOND, MS_WEEK, MS_YEAR, normalizeUnit, type UnitInput } from './units.ts'

export const DURATION_UNITS = [
  'years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds',
] as const

export type DurationUnit = (typeof DURATION_UNITS)[number]
export type DurationObject = Partial<Record<DurationUnit, number>>
export type DurationInput = Duration | DurationObject | string | number

const INVALID = 'Invalid Duration'

const UNIT_MS: Record<DurationUnit, number> = {
  years: MS_YEAR,
  months: MS_MONTH,
  weeks: MS_WEEK,
  days: MS_DAY,
  hours: MS_HOUR,
  minutes: MS_MINUTE,
  seconds: MS_SECOND,
  milliseconds: 1,
}

const ISO_DURATION =
  /^([+-])?P(?:(-?[\d.,]+)Y)?(?:(-?[\d.,]+)M)?(?:(-?[\d.,]+)W)?(?:(-?[\d.,]+)D)?(?:T(?:(-?[\d.,]+)H)?(?:(-?[\d.,]+)M)?(?:(-?[\d.,]+)S)?)?$/i

function toDurationUnit(u: UnitInput | DurationUnit): DurationUnit {
  if ((DURATION_UNITS as readonly string[]).includes(u)) return u as DurationUnit
  const n = normalizeUnit(u)
  switch (n) {
    case 'year': return 'years'
    case 'quarter': throw new RangeError('neram: use months for quarter durations')
    case 'month': return 'months'
    case 'week':
    case 'isoWeek': return 'weeks'
    case 'day':
    case 'date': return 'days'
    case 'hour': return 'hours'
    case 'minute': return 'minutes'
    case 'second': return 'seconds'
    default: return 'milliseconds'
  }
}

/**
 * An immutable length of time. Calendar units (years, months) are kept apart from exact
 * units so `neram().add(duration)` stays calendar-correct; conversions like `asDays()`
 * use average lengths.
 */
export class Duration {
  readonly #v: Record<DurationUnit, number>

  constructor(input?: DurationInput, unit: UnitInput | DurationUnit = 'milliseconds') {
    const v: Record<DurationUnit, number> = {
      years: 0, months: 0, weeks: 0, days: 0, hours: 0, minutes: 0, seconds: 0, milliseconds: 0,
    }
    if (input instanceof Duration) {
      Object.assign(v, input.toObject())
    } else if (typeof input === 'number') {
      v[toDurationUnit(unit)] = input
    } else if (typeof input === 'string') {
      const m = ISO_DURATION.exec(input.trim())
      if (!m || input.trim().toUpperCase() === 'P' || /T$/i.test(input.trim())) {
        throw new RangeError(`neram: invalid ISO 8601 duration "${input}"`)
      }
      const sign = m[1] === '-' ? -1 : 1
      DURATION_UNITS.forEach((u, i) => {
        if (u === 'milliseconds') return
        const raw = m[i + 2]
        if (raw) v[u] = sign * Number(raw.replace(',', '.'))
      })
      // move fractional seconds into milliseconds
      const whole = Math.trunc(v.seconds)
      v.milliseconds = Math.round((v.seconds - whole) * 1000)
      v.seconds = whole
    } else if (input) {
      for (const [k, n] of Object.entries(input)) {
        if (n != null) v[toDurationUnit(k as DurationUnit)] += n
      }
    }
    this.#v = v
  }

  /** False when any part is NaN or infinite, e.g. neram.duration(NaN) or the durationTo() of an invalid date. */
  isValid(): boolean {
    return DURATION_UNITS.every((u) => Number.isFinite(this.#v[u]))
  }

  get years() { return this.#v.years }
  get months() { return this.#v.months }
  get weeks() { return this.#v.weeks }
  get days() { return this.#v.days }
  get hours() { return this.#v.hours }
  get minutes() { return this.#v.minutes }
  get seconds() { return this.#v.seconds }
  get milliseconds() { return this.#v.milliseconds }

  get(unit: UnitInput | DurationUnit): number {
    return this.#v[toDurationUnit(unit)]
  }

  /** Total length expressed in one unit (years/months use average lengths). */
  as(unit: UnitInput | DurationUnit): number {
    return this.valueOf() / UNIT_MS[toDurationUnit(unit)]
  }

  asMilliseconds() { return this.as('milliseconds') }
  asSeconds() { return this.as('seconds') }
  asMinutes() { return this.as('minutes') }
  asHours() { return this.as('hours') }
  asDays() { return this.as('days') }
  asWeeks() { return this.as('weeks') }
  asMonths() { return this.as('months') }
  asYears() { return this.as('years') }

  /** Approximate total in milliseconds. */
  valueOf(): number {
    if (!this.isValid()) return NaN
    let total = 0
    for (const u of DURATION_UNITS) total += this.#v[u] * UNIT_MS[u]
    return total
  }

  add(input: DurationInput, unit?: UnitInput | DurationUnit): Duration {
    const other = input instanceof Duration ? input : new Duration(input, unit)
    const out: DurationObject = {}
    for (const u of DURATION_UNITS) out[u] = this.#v[u] + other.get(u)
    return new Duration(out)
  }

  subtract(input: DurationInput, unit?: UnitInput | DurationUnit): Duration {
    const other = input instanceof Duration ? input : new Duration(input, unit)
    return this.add(other.negate())
  }

  negate(): Duration {
    const out: DurationObject = {}
    for (const u of DURATION_UNITS) out[u] = -this.#v[u] || 0
    return new Duration(out)
  }

  abs(): Duration {
    return this.valueOf() < 0 ? this.negate() : this
  }

  sign(): -1 | 0 | 1 {
    const v = this.valueOf()
    return v === 0 ? 0 : v < 0 ? -1 : 1
  }

  isZero(): boolean {
    return DURATION_UNITS.every((u) => this.#v[u] === 0)
  }

  /**
   * Balance overflowing units: 90 minutes → 1 h 30 min, 14 months → 1 y 2 mo.
   * Exact units roll up to days; months roll up to years. Weeks fold into days.
   */
  normalize(): Duration {
    if (!this.isValid()) return this
    const v = this.#v
    const exact =
      v.weeks * MS_WEEK + v.days * MS_DAY + v.hours * MS_HOUR + v.minutes * MS_MINUTE + v.seconds * MS_SECOND + v.milliseconds
    const totalMonths = v.years * 12 + v.months
    const sign = exact < 0 ? -1 : 1
    let rest = Math.abs(exact)
    const take = (size: number) => {
      const n = Math.floor(rest / size)
      rest -= n * size
      return sign * n || 0
    }
    const days = take(MS_DAY)
    const hours = take(MS_HOUR)
    const minutes = take(MS_MINUTE)
    const seconds = take(MS_SECOND)
    const milliseconds = sign * Math.round(rest) || 0
    return new Duration({
      years: Math.trunc(totalMonths / 12) || 0,
      months: totalMonths % 12 || 0,
      days, hours, minutes, seconds, milliseconds,
    })
  }

  /** "2 hours", or with suffix "in 2 hours" / "2 hours ago". Locale-aware via Intl. */
  humanize(withSuffix: boolean | RelativeTimeOptions = false, locale = 'en'): string {
    if (!this.isValid()) return INVALID
    const opts: RelativeTimeOptions = typeof withSuffix === 'object' ? withSuffix : { withoutSuffix: !withSuffix }
    const months = this.#v.years * 12 + this.#v.months
    const exact = this.valueOf() - months * MS_MONTH
    const { value, unit } = pickUnit(this.valueOf(), exact === 0 && months !== 0 ? months : undefined)
    return formatRelative(value, unit, opts.locale ?? locale, { numeric: 'always', ...opts })
  }

  /**
   * Every non-zero unit, written out the way the locale lists them:
   * "1 hour, 30 minutes" / "1 Stunde und 30 Minuten". Uses Intl.DurationFormat when present.
   */
  toLocaleString(locale = 'en', style: 'long' | 'short' | 'narrow' | 'digital' = 'long'): string {
    if (!this.isValid()) return INVALID
    const DF = (Intl as unknown as { DurationFormat?: new (l: string, o: object) => { format(d: object): string } }).DurationFormat
    if (DF) return clean(new DF(locale, { style }).format(this.toObject()))
    const display = style === 'digital' ? 'narrow' : style
    const parts = DURATION_UNITS.filter((u) => this.#v[u] !== 0).map((u) => formatUnit(this.#v[u], u.slice(0, -1), locale, display))
    if (!parts.length) return formatUnit(0, 'second', locale, display)
    return formatList(parts, locale, 'unit', display)
  }

  /**
   * Format with tokens: Y YYYY M MM D DD H HH m mm s ss SSS (the units of the normalized duration, where weeks
   * are folded into days, so there is no week token: `W` is printed as written).
   * `[text]` is literal. Example: neram.duration(5025000).format('H[h] mm[m]') → "1h 23m".
   */
  format(fmt = 'HH:mm:ss'): string {
    if (!this.isValid()) return INVALID
    const n = this.abs().normalize()
    const pad = (x: number, l = 2) => String(x).padStart(l, '0')
    const out = fmt.replace(/\[([^\]]*)\]|YYYY|Y|MM|M|DD|D|HH|H|mm|m|ss|s|SSS/g, (tok, lit) => {
      if (lit !== undefined) return lit
      switch (tok) {
        case 'Y': return String(n.years)
        case 'YYYY': return pad(n.years, 4)
        case 'M': return String(n.months)
        case 'MM': return pad(n.months)
        case 'D': return String(n.days)
        case 'DD': return pad(n.days)
        case 'H': return String(n.hours)
        case 'HH': return pad(n.hours)
        case 'm': return String(n.minutes)
        case 'mm': return pad(n.minutes)
        case 's': return String(n.seconds)
        case 'ss': return pad(n.seconds)
        default: return pad(n.milliseconds, 3)
      }
    })
    return this.sign() < 0 ? `-${out}` : out
  }

  /** ISO 8601, e.g. "P1Y2M3DT4H5M6.5S". Weeks are folded into days. */
  toISOString(): string {
    if (!this.isValid()) throw new RangeError('neram: invalid duration')
    const v = { ...this.#v }
    v.days += v.weeks * 7
    const values = [v.years, v.months, v.days, v.hours, v.minutes, v.seconds + v.milliseconds / 1000]
    const allNeg = values.every((x) => x <= 0) && values.some((x) => x < 0)
    const s = allNeg ? -1 : 1
    const n = (x: number) => String(Math.round(s * x * 1000) / 1000)
    let date = ''
    if (v.years) date += `${n(v.years)}Y`
    if (v.months) date += `${n(v.months)}M`
    if (v.days) date += `${n(v.days)}D`
    let time = ''
    if (v.hours) time += `${n(v.hours)}H`
    if (v.minutes) time += `${n(v.minutes)}M`
    if (v.seconds || v.milliseconds) time += `${n(v.seconds + v.milliseconds / 1000)}S`
    if (!date && !time) return 'PT0S'
    return `${allNeg ? '-' : ''}P${date}${time ? `T${time}` : ''}`
  }

  /** ISO string, or null when invalid (like an invalid date). */
  toJSON(): string | null {
    return this.isValid() ? this.toISOString() : null
  }

  toString(): string {
    return this.isValid() ? this.toISOString() : INVALID
  }

  toObject(): Record<DurationUnit, number> {
    return { ...this.#v }
  }
}

export function duration(input?: DurationInput, unit?: UnitInput | DurationUnit): Duration {
  return new Duration(input, unit)
}

export function isDuration(x: unknown): x is Duration {
  return x instanceof Duration
}
