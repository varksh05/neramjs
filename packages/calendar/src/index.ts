/**
 * @neramjs/calendar: month grids for calendar UIs, and facts about time zones (offsets, daylight saving and the
 * next clock change), built on neramjs.
 *
 * ```js
 * import { monthGrid, zoneInfo } from '@neramjs/calendar'
 *
 * monthGrid('2026-12-10', { locale: 'en-GB' }).weeks       // 5 rows of 7 days, Monday first
 * zoneInfo('America/New_York', '2026-12-10').next?.at      // when the clocks next change
 * ```
 *
 * Uses only neramjs's public API, so it works with any copy of neramjs 0.5 or later.
 */
import { neram, type Interval, type Neram, type NeramInput } from 'neramjs'

// ---------------------------------------------------------------------------
// Month grid
// ---------------------------------------------------------------------------

export interface MonthGridOptions {
  /** Zone the days are in. Default: the date's zone if it is a Neram, otherwise neram's default zone. */
  zone?: string
  /** Locale for the week start, the weekend and the weekday names. Default: the date's locale. */
  locale?: string
  /** First column, 0 = Sunday … 6 = Saturday. Default: the locale's first day of the week. */
  weekStart?: number
  /** Always 6 rows, so the grid doesn't change height from month to month. Default false. */
  fixedWeeks?: boolean
  /** Weekend days, 0 = Sunday … 6 = Saturday. Default: the locale's weekend. */
  weekend?: number[]
  /** What "today" is. Default: now. */
  now?: NeramInput
}

export interface CalendarDay {
  /** Start of the day, in the grid's zone and locale. */
  readonly date: Neram
  /** The whole day, [start of day, start of next day). 23 or 25 hours long on a DST day. */
  readonly interval: Interval
  /** "2026-12-10": stable, for React keys and lookups. */
  readonly key: string
  /** Day of the month, 1-31. */
  readonly day: number
  /** 0 = Sunday … 6 = Saturday. */
  readonly weekday: number
  /** False for the leading and trailing days from the months before and after. */
  readonly inMonth: boolean
  readonly isToday: boolean
  readonly isWeekend: boolean
}

export interface WeekdayHeader {
  /** 0 = Sunday … 6 = Saturday. */
  readonly day: number
  /** "Monday" */
  readonly name: string
  /** "Mon" */
  readonly short: string
  /** "Mo" */
  readonly min: string
}

export interface MonthGrid {
  readonly year: number
  /** 0-11, as in neramjs. */
  readonly month: number
  /** The month itself, [first day, first day of the next month). */
  readonly interval: Interval
  /** Every day shown, from the first cell to the last. */
  readonly range: Interval
  readonly zone: string
  readonly locale: string
  readonly weekStart: number
  /** Column headers, in column order. */
  readonly weekdays: readonly WeekdayHeader[]
  /** Rows of 7 days. */
  readonly weeks: readonly (readonly CalendarDay[])[]
  /** The locale's week number of each row (of the row's first day that is in the month). */
  readonly weekNumbers: readonly number[]
  /** Every cell, row by row. */
  readonly days: readonly CalendarDay[]
  /** The same grid for the month before. */
  previous(): MonthGrid
  /** The same grid for the month after. */
  next(): MonthGrid
}

const checkDay = (d: number, what: string): number => {
  if (!Number.isInteger(d) || d < 0 || d > 6) throw new RangeError(`@neramjs/calendar: ${what} must be 0 (Sunday) to 6 (Saturday), got ${d}`)
  return d
}

/**
 * The days of a month laid out as weeks × days for a calendar UI, each day an Interval.
 *
 *   monthGrid('2026-12', { locale: 'en-GB' }).weeks[0].map((d) => d.day) // [30, 1, 2, 3, 4, 5, 6]
 */
export function monthGrid(date: NeramInput, opts: MonthGridOptions = {}): MonthGrid {
  const isN = neram.isNeram(date)
  const zone = opts.zone ?? (isN ? (date as Neram).timezone() : undefined)
  let d = zone === undefined ? neram(date) : isN ? (date as Neram).tz(zone) : neram(date, { zone })
  if (!d.isValid()) throw new RangeError(`@neramjs/calendar: invalid date ${String(date)}`)
  if (opts.locale !== undefined) d = d.locale(opts.locale)
  const ld = d.localeData()
  const weekStart = checkDay(opts.weekStart ?? ld.firstDayOfWeek(), 'weekStart')
  const weekend = (opts.weekend ?? ld.week().weekend).map((w) => checkDay(w, 'weekend days'))
  const first = d.startOf('month')
  const lead = (first.day() - weekStart + 7) % 7
  const rows = opts.fixedWeeks ? 6 : Math.ceil((lead + first.daysInMonth()) / 7)
  const gridStart = first.subtract(lead, 'day')
  const now = opts.now === undefined ? neram().tz(first.timezone()) : neram(opts.now, { zone: first.timezone() })
  const today = now.format('YYYY-MM-DD')
  const month = first.month()

  const days: CalendarDay[] = []
  for (let i = 0; i < rows * 7; i++) {
    const start = gridStart.add(i, 'day').startOf('day')
    const key = start.format('YYYY-MM-DD')
    days.push(Object.freeze({
      date: start,
      interval: start.until(start.add(1, 'day').startOf('day')),
      key,
      day: start.date(),
      weekday: start.day(),
      inMonth: start.month() === month,
      isToday: key === today,
      isWeekend: weekend.includes(start.day()),
    }))
  }
  const weeks = Array.from({ length: rows }, (_, r) => Object.freeze(days.slice(r * 7, r * 7 + 7)))
  const names = ld.weekdays()
  const short = ld.weekdaysShort()
  const min = ld.weekdaysMin()
  const order = Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7)
  const again = (m: Neram): MonthGrid => monthGrid(m, { ...opts, zone: first.timezone(), locale: first.locale() })

  return Object.freeze({
    year: first.year(),
    month,
    interval: first.until(first.add(1, 'month')),
    range: gridStart.until(days[days.length - 1].interval.end),
    zone: first.timezone(),
    locale: first.locale(),
    weekStart,
    weekdays: Object.freeze(order.map((day) => Object.freeze({ day, name: names[day], short: short[day], min: min[day] }))),
    weeks: Object.freeze(weeks),
    weekNumbers: Object.freeze(weeks.map((w) => (w.find((x) => x.inMonth) ?? w[0]).date.weekStart(weekStart).week())),
    days: Object.freeze(days),
    previous: () => again(first.subtract(1, 'month')),
    next: () => again(first.add(1, 'month')),
  })
}

// ---------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------

/** A change of a zone's UTC offset: daylight saving starting or ending, or a change of standard time. */
export interface Transition {
  /** The first instant at the new offset, in the zone. */
  readonly at: Neram
  /** Minutes east of UTC before and after. */
  readonly offsetBefore: number
  readonly offsetAfter: number
  /** "forward" when clocks jump ahead (a wall-time gap), "back" when they repeat an hour. */
  readonly direction: 'forward' | 'back'
  /** The clock reading the change happens at, by the old offset: "2026-03-08T02:00:00". */
  readonly wallBefore: string
  /** The clock reading right after it, by the new offset: "2026-03-08T03:00:00". */
  readonly wallAfter: string
}

export interface ZoneInfo {
  /** The canonical zone name: "Asia/Kolkata" for "Asia/Calcutta". */
  readonly zone: string
  /** The instant asked about, in the zone. */
  readonly at: Neram
  /** Minutes east of UTC at `at`. */
  readonly offset: number
  /** "+05:30" */
  readonly offsetText: string
  /** "IST", "EST" or "GMT+5:30", as the runtime's Intl names it. */
  readonly abbreviation: string
  /** "India Standard Time" */
  readonly name: string
  readonly isDST: boolean
  /** Whether the zone has daylight saving in the year of `at`. */
  readonly usesDST: boolean
  readonly standardOffset: number
  /** null when the zone has no daylight saving that year. */
  readonly daylightOffset: number | null
  /** The last offset change at or before `at`, within the search window, or null. */
  readonly previous: Transition | null
  /** The next offset change after `at`, within the search window, or null. */
  readonly next: Transition | null
}

export interface ZoneInfoOptions {
  /** How far to look for the previous and next offset change, in years. Default 2. */
  searchYears?: number
}

const DAY = 86_400_000
const MAX_RANGE = 1000 * 366 * DAY

const offsetAt = (ms: number, zone: string): number => neram(ms, { zone }).utcOffset()
const wall = (ms: number, offset: number): string => neram(ms + offset * 60_000, { zone: 'UTC' }).format('YYYY-MM-DDTHH:mm:ss')

function zoneName(zone: string): string {
  if (typeof zone !== 'string' || !isValidZone(zone)) throw new RangeError(`@neramjs/calendar: unknown time zone "${String(zone)}"`)
  return neram(0, { zone }).timezone()
}

function transition(atMs: number, zone: string, before: number, after: number): Transition {
  return Object.freeze({
    at: neram(atMs, { zone }),
    offsetBefore: before,
    offsetAfter: after,
    direction: after > before ? 'forward' : 'back',
    wallBefore: wall(atMs, before),
    wallAfter: wall(atMs, after),
  })
}

// The first whole second in (lo, hi] with a different offset than lo. Offsets change on whole seconds.
function pinpoint(lo: number, hi: number, zone: string, before: number): number {
  lo = Math.floor(lo / 1000) * 1000
  hi = Math.ceil(hi / 1000) * 1000
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000
    if (offsetAt(mid, zone) === before) lo = mid
    else hi = mid
  }
  return hi
}

// Day-sized steps find every change except two that cancel out within one day, which no zone has had.
function scan(fromMs: number, toMs: number, zone: string, limit = Infinity): Transition[] {
  const out: Transition[] = []
  let t = fromMs
  let off = offsetAt(t, zone)
  while (t < toMs && out.length < limit) {
    const next = Math.min(t + DAY, toMs)
    const o = offsetAt(next, zone)
    if (o !== off) {
      const at = pinpoint(t, next, zone, off)
      const after = offsetAt(at, zone)
      if (at > fromMs && at <= toMs) out.push(transition(at, zone, offsetAt(at - 1000, zone), after))
      t = at
      off = after
    } else {
      t = next
    }
  }
  return out
}

function scanBack(atMs: number, untilMs: number, zone: string): Transition | null {
  let t = atMs
  let off = offsetAt(t, zone)
  while (t > untilMs) {
    const prev = Math.max(t - DAY, untilMs)
    const o = offsetAt(prev, zone)
    if (o !== off) {
      const at = pinpoint(prev, t, zone, o)
      return transition(at, zone, o, offsetAt(at, zone))
    }
    t = prev
  }
  return null
}

const ms = (input: NeramInput, zone: string, what: string): number => {
  const d = neram(input, { zone })
  if (!d.isValid()) throw new RangeError(`@neramjs/calendar: invalid ${what} ${String(input)}`)
  return d.valueOf()
}

/**
 * Every change of the zone's UTC offset in [from, to): daylight saving starts and ends, and changes of standard time.
 *
 *   transitions('Europe/London', '2026-01-01', '2027-01-01').map((t) => t.wallBefore)
 *   // ['2026-03-29T01:00:00', '2026-10-25T02:00:00']
 */
export function transitions(zone: string, from: NeramInput, to: NeramInput): Transition[] {
  const z = zoneName(zone)
  const a = ms(from, z, 'start')
  const b = ms(to, z, 'end')
  if (b - a > MAX_RANGE) throw new RangeError('@neramjs/calendar: transitions() covers at most 1000 years at a time')
  // scan() reports changes in (a, b]; the range is [a, b).
  return b <= a ? [] : scan(a - 1, b - 1, z)
}

/**
 * Facts about a zone at an instant: its offset, whether daylight saving is on, and the previous and next
 * clock changes.
 *
 *   zoneInfo('Europe/Paris', '2026-12-10').next?.wallBefore // '2027-03-28T02:00:00'
 */
export function zoneInfo(zone: string, at?: NeramInput, opts: ZoneInfoOptions = {}): ZoneInfo {
  const z = zoneName(zone)
  const years = opts.searchYears ?? 2
  if (!(years >= 0) || years > 100) throw new RangeError('@neramjs/calendar: searchYears must be 0 to 100')
  const t = at === undefined ? Date.now() : ms(at, z, 'date')
  const d = neram(t, { zone: z })
  const span = Math.round(years * 365.25 * DAY)
  const jan = offsetAt(Date.UTC(d.year(), 0, 1), z)
  const jul = offsetAt(Date.UTC(d.year(), 6, 1), z)
  const usesDST = jan !== jul
  return Object.freeze({
    zone: z,
    at: d,
    offset: d.utcOffset(),
    offsetText: d.format('Z'),
    abbreviation: d.format('z'),
    name: d.format('zzz'),
    isDST: d.isDST(),
    usesDST,
    standardOffset: Math.min(jan, jul),
    daylightOffset: usesDST ? Math.max(jan, jul) : null,
    previous: scanBack(t, t - span, z),
    next: scan(t, t + span, z, 1)[0] ?? null,
  })
}

/** Whether neramjs accepts the zone: an IANA name, "UTC", "local" or a fixed offset like "+05:30". Never throws. */
export function isValidZone(zone: unknown): boolean {
  if (typeof zone !== 'string' || zone === '') return false
  try {
    neram(0, { zone })
    return true
  } catch {
    return false
  }
}

/** Whether neramjs accepts the locale (a well-formed BCP 47 tag such as "en-GB" or "ta"). Never throws. */
export function isValidLocale(locale: unknown): boolean {
  if (typeof locale !== 'string' || locale === '') return false
  try {
    neram(0).locale(locale)
    return true
  } catch {
    return false
  }
}
