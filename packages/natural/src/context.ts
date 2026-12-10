// What every language shares: the reference date, and turning "next friday" or "3pm" into dates.
import { neram, type Interval, type Neram } from 'neramjs'

export type Grain = 'instant' | 'time' | 'day' | 'week' | 'month' | 'year'

/** One date or range found in the text. */
export interface NaturalResult {
  /** The words matched, as written: "tomorrow at 3pm". */
  readonly text: string
  /** Where they start in the input. */
  readonly index: number
  /** For a moment or a day. Exactly one of `date` and `interval` is set. */
  readonly date?: Neram
  /** For a range: "fri 2–4pm", "next week", "mon to wed". End is exclusive. */
  readonly interval?: Interval
  /** How precise it is: "day" for "tomorrow", "time" for "tomorrow at 3pm", "week" for "next week". */
  readonly grain: Grain
  /** True when the words have another common reading: "next friday", "at 9" (am or pm?), "03/04". */
  readonly ambiguous: boolean
}

/** A language: finds dates in text, using the Context to turn words into dates. */
export interface Language {
  /** BCP 47 code, e.g. "en". */
  readonly code: string
  find(text: string, ctx: Context): NaturalResult[]
}

export type Meridiem = 'am' | 'pm'

/** Resolution helpers a language uses. Every date is in the reference's zone. */
export class Context {
  readonly ref: Neram
  /** Times and days already past read as the next one ("3pm" at 5pm is tomorrow). */
  readonly forward: boolean
  /** "MDY" for en-US-style numeric dates, "DMY" otherwise. */
  readonly dateOrder: 'MDY' | 'DMY'

  constructor(ref: Neram, forward: boolean, dateOrder: 'MDY' | 'DMY') {
    this.ref = ref
    this.forward = forward
    this.dateOrder = dateOrder
  }

  get weekStart(): number {
    return this.ref.weekStart()
  }

  get weekend(): number[] {
    return this.ref.localeData().week().weekend
  }

  /** Start of today plus `n` days. */
  day(n = 0): Neram {
    return this.ref.startOf('day').add(n, 'day').startOf('day')
  }

  /**
   * A weekday, 0 = Sunday.
   * - "coming": the next one, today included ("friday")
   * - "after": the next one, today excluded ("coming friday")
   * - "next": the one in next week ("next friday"); ambiguous when the coming one is still this week
   * - "last": the most recent one before today
   */
  weekday(dow: number, mode: 'coming' | 'after' | 'next' | 'last'): { date: Neram; ambiguous: boolean } {
    const today = this.day()
    const diff = (dow - today.day() + 7) % 7
    if (mode === 'coming') return { date: this.day(diff), ambiguous: false }
    if (mode === 'after') return { date: this.day(diff || 7), ambiguous: false }
    if (mode === 'last') return { date: this.day(-(((today.day() - dow + 7) % 7) || 7)), ambiguous: false }
    const nextWeek = this.period('week', 1).start
    const date = nextWeek.add((dow - nextWeek.day() + 7) % 7, 'day').startOf('day')
    const coming = this.day(diff || 7)
    return { date, ambiguous: coming.valueOf() !== date.valueOf() }
  }

  /** This (0), next (1) or last (-1) week, month or year. */
  period(unit: 'week' | 'month' | 'year', offset: number): Interval {
    const base = unit === 'week' ? this.day().weekStart(this.weekStart) : this.day()
    const start = base.startOf(unit).add(offset, unit).startOf(unit === 'week' ? 'day' : unit)
    return start.until(start.add(1, unit))
  }

  /** The weekend days of this (0, the current or coming one) or next (1) week, as one range. */
  weekendRange(offset: number): Interval {
    const days = this.weekend
    // The day that starts the run: Saturday of Sat-Sun, Friday of Fri-Sat, even when the week starts mid-weekend.
    const first = days.find((d) => !days.includes((d + 6) % 7)) ?? days[0] ?? 6
    let start = this.weekday(first, 'coming').date
    const ongoing = days.includes(this.day().day())
    if (ongoing) {
      // Saturday of a Sat-Sun weekend when it's Sunday: still this weekend.
      const back = (this.day().day() - first + 7) % 7
      start = this.day(-back)
    }
    start = start.add(offset * 7, 'day').startOf('day')
    return start.until(start.add(Math.max(days.length, 1), 'day').startOf('day'))
  }

  /** A calendar date. Without a year, the next one on or after today when `forward` is on. */
  date(month: number, day: number, year?: number): Neram | undefined {
    const y = year ?? this.ref.year()
    let d = neram(`${String(y).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`, { zone: this.ref.timezone() }).locale(this.ref.locale())
    if (!d.isValid() || d.date() !== day) return undefined
    if (year === undefined && this.forward && d.valueOf() < this.day().valueOf()) {
      const next = this.date(month, day, y + 1)
      if (next) d = next
    }
    return d
  }

  /** A clock time on a day. Hours 0-24; 24 is midnight at the end of the day. */
  at(day: Neram, hour: number, minute = 0): Neram {
    if (hour === 24) return day.startOf('day').add(1, 'day').startOf('day')
    return day.startOf('day').hour(hour).minute(minute)
  }

  /** A time with no day: today, or tomorrow when it has passed and `forward` is on. */
  nextTime(hour: number, minute = 0): Neram {
    const today = this.at(this.day(), hour, minute)
    return this.forward && today.valueOf() < this.ref.valueOf() ? this.at(this.day(1), hour, minute) : today
  }
}

/**
 * The 24-hour clock hour for a spoken one. Without am or pm, 1-7 read as pm and 8-11 as am (office hours), and the
 * reading is ambiguous.
 */
export function hour24(h: number, mer: Meridiem | undefined): { hour: number; ambiguous: boolean } {
  if (mer === 'am') return { hour: h === 12 ? 0 : h, ambiguous: false }
  if (mer === 'pm') return { hour: h === 12 ? 12 : h + 12, ambiguous: false }
  if (h === 0 || h >= 13) return { hour: h, ambiguous: false }
  return { hour: h <= 7 ? h + 12 : h, ambiguous: h !== 12 }
}
