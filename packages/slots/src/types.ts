import type { DurationInput, Neram } from 'neramjs'

/** `as: 'record'`: one slot time as plain JSON. The same shape as in @neramjs/recur and @neramjs/cron. */
export interface SlotRecord {
  /** UTC ISO time: "2026-12-08T11:30:00.000Z" */
  utc: string
  /** Wall time in the engine's zone: "2026-12-08T17:00:00" */
  local: string
  /** The engine's zone */
  tz: string
  /** Milliseconds since the epoch */
  epoch: number
  allDay: false
}

/** What each `as` name gives. The same formats as @neramjs/recur and @neramjs/cron. */
export interface OutputMap {
  neram: Neram
  date: Date
  epoch: number
  unix: number
  iso: string
  zoned: string
  local: string
  record: SlotRecord
}

export type OutputFormat = keyof OutputMap
/** How slot times are returned: a format name, or a function given each time as a neramjs value. */
export type As = OutputFormat | ((d: Neram) => unknown)
export type Out<A> = A extends OutputFormat ? OutputMap[A] : A extends (d: Neram) => infer R ? R : never

/** Weekday names, as in neramjs's English locale. Sunday is day 0, as `day()` returns. */
export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'

/**
 * Which days a key covers: `'mon'`, `'mon-fri'`, `'fri-mon'` (wraps over the weekend), `'daily'`, or a comma list
 * such as `'sat,sun'` or `'mon,wed-fri'`.
 */
export type DayKey = Weekday | `${Weekday}-${Weekday}` | 'daily' | `${string},${string}`

/** A wall-clock time, `'HH:mm'`, from `'00:00'` to `'24:00'`. */
export type Clock = `${number}:${number}`

/** A time range on one day, `'HH:mm-HH:mm'`. It must end after it starts: windows can't cross midnight yet. */
export type ClockRange = `${number}:${number}-${number}:${number}`

/** A calendar date, `'YYYY-MM-DD'`. */
export type DateString = `${number}-${number}-${number}`

/**
 * A length of time: whole minutes (`30`), an ISO 8601 duration (`'PT2H'`), a duration object (`{ hours: 2 }`) or a
 * neramjs Duration.
 */
export type Length = DurationInput

/**
 * A point in time: a wall time in the engine's zone (`'2026-12-08T09:40'`), an ISO string with an offset or `Z`, a
 * `Date`, epoch milliseconds, or a neramjs value.
 */
export type TimeInput = string | number | Date | Neram

/** An opening window with its own settings. */
export interface WindowObject {
  /** `'09:00-13:00'`. Or give `from` and `to`. */
  time?: ClockRange
  from?: Clock
  to?: Clock
  /** Slot length. Defaults to the config's (or period's) `duration`. */
  duration?: Length
  /** Time between one slot's end and the next one's start. */
  gap?: Length
  /** Time between slot starts. Overrides `duration + gap`. */
  step?: Length
  /** Returned with each slot from this window, such as `'Morning'`. */
  label?: string
  /** Breaks for this window only. */
  breaks?: ClockRange[]
}

/** An opening window: `'09:00-13:00'` to use the defaults, or an object with its own settings. */
export type WindowSpec = ClockRange | WindowObject

/** Opening hours per group of days. When two keys cover the same day, the later key wins. */
export type Hours = { [key in DayKey]?: WindowSpec[] }

/** Breaks per group of days. Every key that covers a day adds its breaks to that day. */
export type Breaks = { [key in DayKey]?: ClockRange[] }

/** What a config and a period share: weekly hours, breaks and slot defaults. */
export interface ScheduleSpec {
  hours: Hours
  breaks?: Breaks
  /** Default slot length for windows that don't set their own. */
  duration?: Length
  /** Default gap between slots. */
  gap?: Length
  /** Default distance between slot starts. Overrides `duration + gap`. */
  step?: Length
}

/** Other hours for a stretch of dates. With `until` it's temporary; without, it lasts from `from` onwards. */
export interface Period extends ScheduleSpec {
  /** First day, included. */
  from: DateString
  /** Last day, included. Leave it out (or `null`) for a permanent change. */
  until?: DateString | null
  /** Returned by `hoursOn()` as `period`. */
  label?: string
  /** Without its own breaks, a period keeps the config's. `{}` removes them. */
  breaks?: Breaks
}

/** A range of time, such as a booking or a blocked hour. `[start, end]` works too. */
export type TimeRange = { start: TimeInput; end: TimeInput } | readonly [TimeInput, TimeInput]

export interface SlotConfig extends ScheduleSpec {
  /** The zone the opening hours are in, such as `'Asia/Kolkata'`. Required: always name the zone. */
  tz: string
  /** Dates that are closed all day. A holiday wins over `dates` and `periods`. */
  holidays?: DateString[]
  /** Special hours for one date. `[]` closes it. */
  dates?: { [date: DateString]: WindowSpec[] }
  /** Other hours between two dates, or from a date onwards. When periods overlap, the one that starts later wins. */
  periods?: Period[]
  /** One-off ranges that can't be booked. */
  blocked?: TimeRange[]
  /** How soon people can book: `now + minNotice` is the earliest slot. */
  minNotice?: Length
  /** How far ahead people can book. `null` or left out for no limit. */
  maxAdvance?: Length | null
}

/** A window in the normalised config: breaks already cut out, lengths in minutes. */
export interface WindowJSON {
  time: string
  duration: number
  step: number
  label?: string
}

/** Every weekday spelled out. */
export type WeekJSON = Record<Weekday, WindowJSON[]>

/**
 * The normalised config, from `engine.config`: plain JSON with every weekday spelled out, breaks cut out, lengths in
 * minutes and periods flattened. Building an engine from it gives the same engine and the same `version`.
 */
export interface SlotConfigJSON {
  tz: string
  minNotice: number
  maxAdvance: number | null
  hours: WeekJSON
  periods?: { from: string; until: string | null; label?: string; hours: WeekJSON }[]
  dates: Record<string, WindowJSON[]>
  blocked: { start: string; end: string }[]
}

/** Why a time can't be booked. */
export type Reason =
  /** Not a time, or a wall time the clocks skip. */
  | 'invalid'
  /** No opening hours that day. */
  | 'closed'
  /** Not inside a window, or the slot would run past the window's end. */
  | 'outside-hours'
  /** Inside a window but not at a slot start. */
  | 'off-grid'
  /** Earlier than `now + minNotice`. */
  | 'too-soon'
  /** Later than `now + maxAdvance`. */
  | 'too-far'
  /** Overlaps a `blocked` range. */
  | 'blocked'
  /** Overlaps a booking. */
  | 'booked'

/** Reasons only `verify()` gives. */
export type VerifyReason =
  | Reason
  /** The request was made with a different config version. */
  | 'stale-config'
  /** The request's end time isn't this slot's end. */
  | 'mismatch'

export type CheckResult<R extends string = Reason> =
  | { ok: true; reason: null; start: number; end: number; duration: number; label: string | null }
  | { ok: false; reason: R; start: null; end: null; duration: null; label: null }

export interface Slot<T> {
  start: T
  end: T
  label: string | null
  /** Only with `includeTaken`: the slot overlaps a booking. */
  taken?: true
}

/** Bookings and busy times, sorted and merged once by `engine.prepare()`. */
export interface PreparedBookings {
  readonly size: number
}

/** Bookings as a list of ranges, or prepared once with `engine.prepare()`. */
export type Bookings = readonly TimeRange[] | PreparedBookings

export interface QueryOptions {
  /** The current time. Defaults to `Date.now()`. */
  now?: TimeInput
  /** Bookings and busy times. Slots that overlap them are taken. */
  bookings?: Bookings | null
}

export interface SlotsOptions<A extends As = 'neram'> extends QueryOptions {
  /** Also return booked slots, marked `taken: true`. */
  includeTaken?: boolean
  /** How to return times, as in @neramjs/recur. Leave it out for neramjs values. */
  as?: A
  /** Return at most this many slots. */
  limit?: number
}

export interface NextOptions<A extends As = 'neram'> extends QueryOptions {
  as?: A
}

/** What a slot time looks like for a given `as`: a neramjs value by default. */
export type SlotTime<A extends As> = Out<A>

/** Options with `as` set to a function: each slot time is what the function returns. */
export type SlotsOptionsWith<R> = Omit<SlotsOptions, 'as'> & { as: (d: Neram) => R }
export type NextOptionsWith<R> = Omit<NextOptions, 'as'> & { as: (d: Neram) => R }

export interface VerifyRequest {
  start: TimeInput
  end?: TimeInput
  version?: string
}

export interface DayHours {
  date: string
  /** The label of the period in force that day, or `null`. */
  period: string | null
  closed: boolean
  open: { from: string; to: string; duration: number; step: number; label?: string }[]
  breaks: { from: string; to: string }[]
}

/** A problem with a config, and where it is, such as `hours.mon[0].duration`. */
export interface SlotConfigIssue {
  path: string
  message: string
}

export type ValidationResult = { ok: true; issues: [] } | { ok: false; issues: SlotConfigIssue[] }

export interface SlotEngine {
  /** The zone the opening hours are in. */
  readonly tz: string
  /** The normalised config: store it, send it to the browser, build the same engine anywhere. */
  readonly config: SlotConfigJSON
  /** A hash of `config`. The same rules give the same version on any machine. */
  readonly version: string
  toJSON(): SlotConfigJSON

  /** Whether a time can be booked, and if not, why not. `start` and `end` are epoch milliseconds. */
  check(time: TimeInput, options?: QueryOptions): CheckResult
  /** `check(time).ok`. */
  isSlot(time: TimeInput, options?: QueryOptions): boolean
  /** Check a booking request again on the server: also rejects an old config version and a changed end time. */
  verify(request: VerifyRequest, options?: QueryOptions): CheckResult<VerifyReason>

  /** Slots starting in `[from, to)`, at most `limit` of them. */
  slots<R>(from: TimeInput, to: TimeInput, options: SlotsOptionsWith<R>): Slot<R>[]
  slots<A extends OutputFormat = 'neram'>(from: TimeInput, to: TimeInput, options?: SlotsOptions<A>): Slot<SlotTime<A>>[]
  /** The next `limit` slots from `from`, searching up to `maxAdvance` (or 400 days). */
  slots<R>(from: TimeInput, options: SlotsOptionsWith<R> & { limit: number }): Slot<R>[]
  slots<A extends OutputFormat = 'neram'>(from: TimeInput, options: SlotsOptions<A> & { limit: number }): Slot<SlotTime<A>>[]
  /** The number of free slots starting in `[from, to)`. */
  count(from: TimeInput, to: TimeInput, options?: QueryOptions): number
  /** The first free slot at or after `time`, or `null`. Searches up to `maxAdvance` (or 400 days). */
  next<R>(time: TimeInput, options: NextOptionsWith<R>): Slot<R> | null
  next<A extends OutputFormat = 'neram'>(time: TimeInput, options?: NextOptions<A>): Slot<SlotTime<A>> | null

  /** Opening windows and breaks for one date, to draw a day. `null` for a date that doesn't exist. */
  hoursOn(date: string): DayHours | null
  /** Sort and merge bookings once, to reuse across many calls. */
  prepare(bookings: readonly TimeRange[]): PreparedBookings
  /** Any time input as epoch milliseconds, or `NaN` when it isn't valid. */
  toInstant(time: TimeInput): number
}
