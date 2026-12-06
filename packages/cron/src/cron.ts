import { neram, type NeramInput } from 'neramjs'
import { daysInMonth, normalizeZone, Schedule, utcFromParts, wallOfMs, wallToEpoch } from 'neramjs/internal'

export interface CronOptions {
  /** Zone the expression is read in. Default: neram's default zone (local). */
  tz?: string
  /** Ignore occurrences before this. Also where all() starts (default: now). */
  start?: NeramInput
  /** Last allowed occurrence (inclusive). */
  end?: NeramInput
}

const MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

interface Field {
  values: Set<number>
  any: boolean
}

interface DomSpecial {
  last: number[] // L, L-3 → offsets from the last day
  nearestWeekday: number[] // 15W
  lastWeekday: boolean // LW
}

interface DowSpecial {
  nth: [number, number][] // 5#3 → [weekday, n]
  last: number[] // 5L → last Friday
}

function parseField(src: string, name: string, min: number, max: number, names?: string[]): Field {
  const values = new Set<number>()
  // Like Vixie cron, a field starting with * (including */2) counts as unrestricted.
  const any = src.startsWith('*') || src === '?'
  const toNum = (s: string) => {
    const up = s.toUpperCase()
    const i = names ? names.indexOf(up) : -1
    const n = i >= 0 ? i + (names === MONTHS ? 1 : 0) : Number(s)
    if (!/^\d+$/.test(s) && i < 0) throw new RangeError(`neram: invalid cron ${name} "${s}"`)
    return n
  }
  for (const part of src.split(',')) {
    if (!part) throw new RangeError(`neram: empty item in cron ${name}`)
    const [range, stepStr] = part.split('/')
    const step = stepStr === undefined ? 1 : Number(stepStr)
    if (!Number.isInteger(step) || step < 1) throw new RangeError(`neram: invalid cron step "${part}"`)
    let lo: number, hi: number
    if (range === '*' || range === '?') {
      lo = min
      hi = max
    } else if (range.includes('-')) {
      const [a, b] = range.split('-')
      lo = toNum(a)
      hi = toNum(b)
    } else {
      lo = toNum(range)
      hi = stepStr === undefined ? lo : max
    }
    const span = (v: number) => {
      if (v < min || v > max) throw new RangeError(`neram: cron ${name} value ${v} is out of range ${min}-${max}`)
    }
    span(lo)
    span(hi)
    if (lo <= hi) {
      for (let v = lo; v <= hi; v += step) values.add(v)
    } else {
      // wrap-around range such as FRI-MON or 22-2
      const size = max - min + 1
      const len = (hi - lo + size) % size
      for (let i = 0; i <= len; i += step) values.add(min + ((lo - min + i) % size))
    }
  }
  return { values, any }
}

/**
 * A cron schedule. 5 fields (minute hour day-of-month month day-of-week) or 6 with seconds first.
 * Supports * , - / names (JAN, MON), 7 = Sunday, @daily-style macros, and Quartz extras:
 * L (last day), L-2, 15W (nearest weekday), LW, 5L (last Friday), 5#3 (third Friday).
 * When both day-of-month and day-of-week are set, either may match (standard cron).
 *
 * Times are wall-clock times in `tz`: a time skipped by DST runs at the shifted time
 * (02:30 → 03:30), and a time repeated by DST runs once.
 */
export class Cron extends Schedule {
  readonly tz: string
  readonly allDay = false
  readonly expression: string
  readonly hasSeconds: boolean
  readonly #sec: Field
  readonly #min: Field
  readonly #hour: Field
  readonly #dom: Field
  readonly #month: Field
  readonly #dow: Field
  readonly #domX: DomSpecial = { last: [], nearestWeekday: [], lastWeekday: false }
  readonly #dowX: DowSpecial = { nth: [], last: [] }
  readonly #startMs: number | undefined
  readonly #endMs: number | undefined

  constructor(expression: string, opts: CronOptions = {}) {
    super()
    this.expression = expression.trim()
    this.tz = normalizeZone(opts.tz ?? neram().timezone())
    const expanded = MACROS[this.expression.toLowerCase()] ?? this.expression
    const parts = expanded.split(/\s+/)
    if (parts.length !== 5 && parts.length !== 6) {
      throw new RangeError(`neram: cron needs 5 or 6 fields, got ${parts.length} in "${expression}"`)
    }
    this.hasSeconds = parts.length === 6
    const [sec, min, hour, dom, month, dow] = this.hasSeconds ? parts : ['0', ...parts]

    this.#sec = parseField(sec, 'second', 0, 59)
    this.#min = parseField(min, 'minute', 0, 59)
    this.#hour = parseField(hour, 'hour', 0, 23)
    this.#month = parseField(month, 'month', 1, 12, MONTHS)

    // Day of month: pull out L / L-n / nW / LW before the generic parser.
    const domPlain: string[] = []
    for (const item of dom.split(',')) {
      const up = item.toUpperCase()
      let m: RegExpExecArray | null
      if (up === 'L') this.#domX.last.push(0)
      else if ((m = /^L-(\d+)$/.exec(up))) {
        if (Number(m[1]) > 30) throw new RangeError(`neram: invalid cron day of month "${item}" (L-n needs n from 0 to 30)`)
        this.#domX.last.push(Number(m[1]))
      }
      else if (up === 'LW') this.#domX.lastWeekday = true
      else if ((m = /^(\d+)W$/.exec(up))) {
        const n = Number(m[1])
        if (n < 1 || n > 31) throw new RangeError(`neram: invalid cron day of month "${item}" (nW needs n from 1 to 31)`)
        this.#domX.nearestWeekday.push(n)
      }
      else domPlain.push(item)
    }
    this.#dom = domPlain.length ? parseField(domPlain.join(','), 'day of month', 1, 31) : { values: new Set(), any: false }
    if (domPlain.length !== dom.split(',').length) this.#dom.any = false

    // Day of week: 5#3, 5L, and 7 as Sunday.
    const dowPlain: string[] = []
    for (const item of dow.split(',')) {
      const up = item.toUpperCase()
      const dayNum = (s: string) => {
        const i = DAYS.indexOf(s)
        const n = i >= 0 ? i : Number(s)
        if (!Number.isInteger(n) || n < 0 || n > 7) throw new RangeError(`neram: invalid cron weekday "${s}"`)
        return n % 7
      }
      let m: RegExpExecArray | null
      if ((m = /^(\w+)#([1-5])$/.exec(up))) this.#dowX.nth.push([dayNum(m[1]), Number(m[2])])
      else if ((m = /^(\w+)L$/.exec(up))) this.#dowX.last.push(dayNum(m[1]))
      else dowPlain.push(item)
    }
    this.#dow = dowPlain.length ? parseField(dowPlain.join(','), 'day of week', 0, 7, DAYS) : { values: new Set(), any: false }
    if (dowPlain.length !== dow.split(',').length) this.#dow.any = false
    if (this.#dow.values.delete(7)) this.#dow.values.add(0)

    this.#startMs = opts.start === undefined ? undefined : this.coerce(opts.start)
    this.#endMs = opts.end === undefined ? undefined : this.coerce(opts.end)
  }

  isInfinite(): boolean {
    return this.#endMs === undefined
  }

  protected startMs(): number {
    return this.#startMs ?? Date.now()
  }

  #dayMatches(y: number, M: number, D: number): boolean {
    const dow = (((Math.floor(utcFromParts(y, M, D) / 86400000) % 7) + 11) % 7)
    const dim = daysInMonth(y, M)
    const domOk = () => {
      if (this.#dom.values.has(D)) return true
      if (this.#domX.last.some((off) => D === dim - off)) return true
      const weekdayNear = (target: number) => {
        let t = Math.min(target, dim)
        const wd = new Date(utcFromParts(y, M, t)).getUTCDay()
        if (wd === 6) t = t === 1 ? 3 : t - 1
        else if (wd === 0) t = t === dim ? t - 2 : t + 1
        return t
      }
      if (this.#domX.nearestWeekday.some((n) => D === weekdayNear(n))) return true
      if (this.#domX.lastWeekday) {
        let t = dim
        while ([0, 6].includes(new Date(utcFromParts(y, M, t)).getUTCDay())) t--
        if (D === t) return true
      }
      return false
    }
    const dowOk = () =>
      this.#dow.values.has(dow) ||
      this.#dowX.nth.some(([w, n]) => w === dow && Math.floor((D - 1) / 7) + 1 === n) ||
      this.#dowX.last.some((w) => w === dow && D + 7 > dim)

    // Standard cron: if either field is unrestricted both must match, otherwise either may.
    if (this.#dom.any || this.#dow.any) return domOk() && dowOk()
    return domOk() || dowOk()
  }

  /** Next matching wall time (UTC-ms of the wall clock) at or after `cur`, or null. */
  #nextWall(cur: number): number | null {
    const limitYear = new Date(cur).getUTCFullYear() + 400
    for (;;) {
      const { y, M, D, h, m, s } = wallOfMs(cur)
      if (y > limitYear || y > 9999) return null
      if (!this.#month.values.has(M + 1)) { cur = utcFromParts(y, M + 1, 1); continue }
      if (!this.#dayMatches(y, M, D)) { cur = utcFromParts(y, M, D + 1); continue }
      if (!this.#hour.values.has(h)) { cur = utcFromParts(y, M, D, h + 1); continue }
      if (!this.#min.values.has(m)) { cur = utcFromParts(y, M, D, h, m + 1); continue }
      if (!this.#sec.values.has(s)) { cur = utcFromParts(y, M, D, h, m, s + 1); continue }
      return cur
    }
  }

  protected *iterate(fromMs: number): Generator<number> {
    let from = fromMs
    if (this.#startMs !== undefined) from = Math.max(from, this.#startMs)
    if (!Number.isFinite(from)) from = Date.now()
    const unit = this.hasSeconds ? 1000 : 60000
    const w = neram(from, { zone: this.tz })
    const [y, M, D, h, m, s, ms] = w.toArray()
    // Start at the first whole unit at or after `from`.
    let cur = utcFromParts(y, M, D, h, m, this.hasSeconds ? s : 0)
    if (ms > 0 || (!this.hasSeconds && (s > 0 || ms > 0))) cur += unit
    let last = -Infinity
    for (;;) {
      const next = this.#nextWall(cur)
      if (next === null) return
      const inst = wallToEpoch(wallOfMs(next), this.tz)
      cur = next + unit
      if (inst < from || inst <= last) continue
      if (this.#endMs !== undefined && inst > this.#endMs) return
      last = inst
      yield inst
    }
  }

  toString(): string {
    return this.expression
  }

  toJSON(): { expression: string; tz: string } {
    return { expression: this.expression, tz: this.tz }
  }
}

/**
 * Create a cron schedule.
 *   cron('0 9 * * MON-FRI', { tz: 'Asia/Kolkata' }).take(5, { as: 'iso' })
 *   cron('0 0 L * *', { tz: 'Europe/London' }).after()
 */
export function cron(expression: string, opts: CronOptions = {}): Cron {
  return new Cron(expression, opts)
}
