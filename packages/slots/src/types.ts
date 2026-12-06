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

/**
 * A time range, `'HH:mm-HH:mm'`. One that ends before it starts ends the next day (`'22:00-06:00'`), and belongs to the
 * day it opens. `'24:00'` is the end of the day.
 */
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

/**
 * How many bookings a slot holds: a whole number from 1 (the default is 1), or places per ticket type, such as
 * `{ standard: 150, recliner: 24 }`. Bookings take places with `seats` (default 1) and, for types, `type`.
 */
export type Capacity = number | { [type: string]: number }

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
  /** How many bookings each slot from this window holds. Defaults to the config's (or period's) `capacity`. */
  capacity?: Capacity
  /** When booking opens for this window's slots. Defaults to the config's (or period's) `salesOpen`. */
  salesOpen?: TimeInput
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
  /** Default slot length for windows that don't set their own. Left out, slots are one `step` long. */
  duration?: Length
  /** Default gap between slots. */
  gap?: Length
  /** Default distance between slot starts. Overrides `duration + gap`. */
  step?: Length
  /** How many bookings each slot holds: 1 by default. A number, or places per ticket type. */
  capacity?: Capacity
  /**
   * When booking opens, in the config's zone: `'2027-03-01T10:00'`. Before it, `check()` gives `'not-on-sale'` and
   * slots are left out. Sales close with `minNotice`.
   */
  salesOpen?: TimeInput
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

/**
 * A range of time, such as a booking or a blocked hour. `[start, end]` works too. A booking can also say how many
 * places it takes (`seats`, 1 by default) and its ticket type (`type`), for slots that hold more than one booking.
 */
export type TimeRange =
  | { start: TimeInput; end: TimeInput; seats?: number; type?: string }
  /** A booking in one session, by its id: it counts in that session only, whatever its times. */
  | { session: string; start?: TimeInput; end?: TimeInput; seats?: number; type?: string }
  | readonly [TimeInput, TimeInput]

/** One show, class or event at a set time: one slot. */
export interface SessionSpec {
  /** When it starts, in the config's zone: `'2027-04-09T19:15'`. */
  start: TimeInput
  /** How long it is. Defaults to the config's `duration`. */
  duration?: Length
  label?: string
  /** Comes back on the slot as `session`, so bookings can name the session they're for. */
  id?: string
  /** Places in the session. Defaults to the config's `capacity`. */
  capacity?: Capacity
  /** When booking opens for this session. Defaults to the config's `salesOpen`. */
  salesOpen?: TimeInput
}

export interface SessionJSON {
  /** Local time with its offset, such as `'2027-04-09T19:15+05:30'`. */
  start: string
  duration: number
  label?: string
  id?: string
  capacity?: Capacity
  /** Local time with its offset. */
  salesOpen?: string
}

/** A config: weekly `hours`, `sessions`, or both. */
export type SlotConfig = SlotConfigBase & (
  | { hours: Hours; sessions?: SessionSpec[] }
  /** Shows, classes or events at set times: one slot each, next to (or instead of) weekly hours. */
  | { hours?: Hours; sessions: SessionSpec[] }
)

export interface SlotConfigBase extends Omit<ScheduleSpec, 'hours'> {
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
  /** Left out when it's 1. */
  capacity?: Capacity
  /** Local time with its offset. Left out when not set. */
  salesOpen?: string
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
  /** Left out when there are none, so configs without sessions keep their version. */
  sessions?: SessionJSON[]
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
  /** Booking hasn't opened yet: `now` is before the slot's `salesOpen`. */
  | 'not-on-sale'
  /** Overlaps a `blocked` range. */
  | 'blocked'
  /** Overlaps a booking, or (with `capacity`) not enough places are left. */
  | 'booked'

/** Reasons only `verify()` gives. */
export type VerifyReason =
  | Reason
  /** The request was made with a different config version. */
  | 'stale-config'
  /** The request's end time isn't this slot's end. */
  | 'mismatch'

export type CheckResult<R extends string = Reason> =
  | {
    ok: true; reason: null; start: number; end: number; duration: number; label: string | null
    /** Only when the config uses `capacity`: the slot's capacity, and the places left before this booking. */
    capacity?: Capacity
    remaining?: Capacity
    /** For a session with an `id`: which one. */
    session?: string
  }
  | { ok: false; reason: R; start: null; end: null; duration: null; label: null }

export interface Slot<T> {
  start: T
  end: T
  label: string | null
  /** Only with `includeTaken`: the slot overlaps a booking, or (with `capacity`) has too few places left. */
  taken?: true
  /** Only with `includeTaken`: booking for the slot hasn't opened yet (see `salesOpen`). */
  notOnSale?: true
  /** Only when the config uses `capacity`: how many bookings the slot holds, as a number or per type. */
  capacity?: Capacity
  /** Only when the config uses `capacity`: places left, as a number or per type. */
  remaining?: Capacity
  /** For a session with an `id`: which one. */
  session?: string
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
  /** Bookings and busy times. Slots that overlap them are taken, or with `capacity`, lose places. */
  bookings?: Bookings | null
  /** Places this booking needs. 1 by default. */
  seats?: number
  /** For check() and verify(): the id of the session meant, when several start at the same time. */
  session?: string
  /** The ticket type, for slots with places per type. Left out, any type with room will do. */
  type?: string
  /**
   * How long this booking is: minutes, an ISO duration ('PT90M') or { minutes: 90 }. Overrides the window's
   * `duration`; start times stay on the window's `step`. A slot never runs past its window or into a break.
   */
  duration?: Length
}

export interface SlotsOptions<A extends As = 'neram'> extends QueryOptions {
  /** Also return booked slots, marked `taken: true`, and slots not on sale yet, marked `notOnSale: true`. */
  includeTaken?: boolean
  /** How to return times, as in @neramjs/recur. Leave it out for neramjs values. */
  as?: A
  /** Return at most this many slots. */
  limit?: number
}

/** Options for freeTime(). */
export interface FreeOptions<A extends As = 'neram'> {
  /** The current time. Defaults to `Date.now()`. */
  now?: TimeInput
  /** Bookings and busy times. */
  bookings?: Bookings | null
  /** Places needed: time is free while this many are left. 1 by default. */
  seats?: number
  /** The ticket type, for slots with places per type. Left out, any type with room will do. */
  type?: string
  /** How to return times, as in @neramjs/recur. Leave it out for neramjs values. */
  as?: A
}

/** A range of free time from freeTime(). */
export interface FreeRange<T> {
  start: T
  end: T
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
  /** Places the booking needs. Overrides the options' `seats`. */
  seats?: number
  /** The ticket type. Overrides the options' `type`. */
  type?: string
  /** How long the booking is. Overrides the options' `duration`. */
  duration?: Length
  /** The session meant, by id. Overrides the options' `session`. */
  session?: string
}

export interface DayHours {
  date: string
  /** The label of the period in force that day, or `null`. */
  period: string | null
  closed: boolean
  /** Windows that open this day. `nextDay` marks one that ends after midnight, at `to` on the next day. */
  open: { from: string; to: string; nextDay?: true; duration: number; step: number; label?: string; capacity?: Capacity; salesOpen?: string }[]
  breaks: { from: string; to: string }[]
  /** Sessions that start this day. Left out when there are none. */
  sessions?: { from: string; to: string; duration: number; label?: string; id?: string; capacity?: Capacity; salesOpen?: string }[]
  /** The parts of yesterday's overnight windows that run into this day. Left out when there are none. */
  carriedOver?: { from: string; to: string; label?: string }[]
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
