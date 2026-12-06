// The slot engine. neramjs does the calendar work (zones, startOf, add, daylight saving); this file holds the slot rules.
// Conventions follow neramjs (https://neramjs-website.vercel.app/docs/rules/): the zone is always named, bad dates give
// a reason or null, bad settings throw RangeError, and `as` takes the same formats as @neramjs/recur.

import { neram, type Neram } from 'neramjs'
import { compile, DAY, DAY_NAMES, Issues, MINUTE, parseMinutes, type Compiled, type RRuleFn, type Schedule, type Window } from './config.ts'
import type {
  As, Bookings, CheckResult, DayHours, EngineOptions, RecurringSpec, NextOptions, PreparedBookings, QueryOptions, Reason, Slot, SlotConfig,
  SessionJSON, SlotConfigIssue, SlotConfigJSON, SlotEngine, SlotsOptions, TimeInput, TimeRange, ValidationResult, VerifyRequest,
  WeekJSON, WindowJSON,
} from './types.ts'

const WALL = 'YYYY-MM-DDTHH:mm:ss.SSS'
const LOCAL = 'YYYY-MM-DDTHH:mm:ss' // the 'local' format of @neramjs/recur
const OUTPUTS = new Set(['neram', 'epoch', 'unix', 'iso', 'zoned', 'local', 'record', 'date'])
/** How far an open-ended search (slots(from, { limit }), next()) looks when there's no maxAdvance. */
const SEARCH_DAYS = 400
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
/** A time on the clock: past midnight it's the next day's ("06:00"); the end of a day is "24:00". For hoursOn(). */
const wallFrom = (m: number) => clock(m >= 1440 ? m - 1440 : m)
const wallTo = (m: number) => clock(m > 1440 ? m - 1440 : m)
const DAY_MINUTES = 1440

/** A config that can't be used. `issues` lists every problem with its path, such as `hours.mon[0].duration`. */
export class SlotConfigError extends RangeError {
  readonly issues: SlotConfigIssue[]
  constructor(issues: SlotConfigIssue[]) {
    const lines = issues.map((i) => `  ${i.path}: ${i.message}`).join('\n')
    super(`@neramjs/slots: the config has ${issues.length === 1 ? 'a problem' : `${issues.length} problems`}\n${lines}`)
    this.name = 'SlotConfigError'
    this.issues = issues
  }
}

/** The first index whose value is above `x`, in a sorted array. */
export function after(a: ArrayLike<number>, x: number) {
  let lo = 0, hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (a[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Whether a slot has room: `remaining` only when counting places; `wrongType` when the slot has no such type. */
interface Room { fits: boolean; remaining?: number | Record<string, number>; wrongType?: boolean }

/** One booking as given: its range, how many places it takes, and its ticket type. */
interface Item {
  s: number
  e: number
  seats: number
  type: string | null
}

/** Places in use over time: `levels[i]` places from `times[i]` until the next change. */
export interface Profile {
  times: Float64Array
  levels: Float64Array
  /** Where the last peak() started: slots come in time order, so the next search usually starts here. */
  at: number
}

function profileOf(items: Item[]): Profile {
  const points: [number, number][] = []
  for (const it of items) points.push([it.s, it.seats], [it.e, -it.seats])
  points.sort((x, y) => x[0] - y[0] || x[1] - y[1]) // ends before starts at the same moment: ranges are half-open
  const times: number[] = [], levels: number[] = []
  let level = 0
  for (const [t, d] of points) {
    level += d
    if (times.length && times[times.length - 1] === t) levels[levels.length - 1] = level
    else { times.push(t); levels.push(level) }
  }
  return { times: Float64Array.from(times), levels: Float64Array.from(levels), at: 0 }
}

/** The most places in use at any moment of [s, e). */
function peak(p: Profile, s: number, e: number) {
  // The first change after s: a few steps on from the last search, else a binary search.
  const t = p.times
  let lo = p.at
  if (t[lo - 1] > s || t[lo + 4] <= s) lo = after(t, s) // index -1 or past the end is undefined: false
  else while (t[lo] <= s) lo++
  p.at = lo
  let most = p.levels[lo - 1] ?? 0 // index -1 is undefined
  for (let i = lo; i < t.length && t[i] < e; i++) if (p.levels[i] > most) most = p.levels[i]
  return most
}

/**
 * Sorted, merged ranges in typed arrays: an overlap test is a binary search. The bookings as given are kept too, for
 * counting places when slots hold more than one booking; those counts are built on first use and cached.
 */
/** Places taken in one session by bookings that name it: in all, without a type, and per type. */
export interface Held {
  total: number
  untyped: number
  types: Record<string, number>
}

export class Intervals implements PreparedBookings {
  readonly starts: Float64Array
  readonly ends: Float64Array
  readonly items: Item[]
  /** Bookings that name a session (`{ session: 'ss-0915', seats: 2 }`), per session id. */
  readonly held: Map<string, Held>
  private profiles: Map<string | null, Profile> | null
  constructor(starts: Float64Array, ends: Float64Array, items: Item[], held: Map<string, Held>) {
    this.starts = starts
    this.ends = ends
    this.items = items
    this.held = held
    this.profiles = null // made on first use: most engines never count places
  }
  get size() {
    return this.starts.length
  }
  /** Places in use: of every booking (`null`), or of one ticket type plus the bookings that have no type. */
  profile(type: string | null) {
    const cache = (this.profiles ??= new Map())
    let p = cache.get(type)
    if (!p) {
      p = profileOf(type === null ? this.items : this.items.filter((it) => it.type === type || it.type === null))
      cache.set(type, p)
    }
    return p
  }
  /** True when [s, e) overlaps any range. */
  overlaps(s: number, e: number) {
    const lo = after(this.ends, s) // the first range that ends after s
    return lo < this.starts.length && this.starts[lo] < e
  }
}

function merge(items: Item[], held: Map<string, Held> = new Map()): Intervals {
  const pairs = items.map((it) => [it.s, it.e] as [number, number]).sort((x, y) => x[0] - y[0])
  const starts: number[] = [], ends: number[] = []
  for (const [s, e] of pairs) {
    const last = ends.length - 1
    if (last >= 0 && s <= ends[last]) { if (e > ends[last]) ends[last] = e } // overlapping or touching
    else { starts.push(s); ends.push(e) }
  }
  return new Intervals(Float64Array.from(starts), Float64Array.from(ends), items, held)
}

/** Builds the engine, recording problems. Returns undefined only when there's too little to build anything. */
export function build(config: unknown, issues: Issues, options: EngineOptions = {}): SlotEngine | undefined {
  const c: Compiled | undefined = compile(config, issues, options.rrule as RRuleFn | undefined)
  if (!c || !c.tz) return undefined
  const { tz, base, runs, special } = c

  /** Any input -> neramjs value in tz. A wall time the clocks skip is invalid; one they repeat is its first pass. */
  const at = (input: unknown): Neram => {
    if (typeof input !== 'string') return neram((input ?? NaN) as never, { zone: tz })
    const exact = neram.tz(input, tz, { disambiguation: 'reject' })
    if (exact.isValid()) return exact
    const first = neram.tz(input, tz, { disambiguation: 'earlier' })
    const second = neram.tz(input, tz, { disambiguation: 'later' })
    return first.format(WALL) === second.format(WALL) ? first : neram(NaN)
  }
  const toInstant = (input: unknown) => at(input).valueOf()

  const rangeOf = (item: TimeRange): [number, number] =>
    Array.isArray(item) ? [toInstant(item[0]), toInstant(item[1])] : [toInstant((item as { start: unknown }).start), toInstant((item as { end: unknown }).end)]

  // Blocked ranges from the config: a bad one is a config problem.
  const blockedPairs: Item[] = []
  c.blocked.forEach(([start, end], i) => {
    const s = toInstant(start), e = toInstant(end)
    if (!Number.isFinite(s) || !Number.isFinite(e)) issues.add(`blocked[${i}]`, 'start and end must be times, such as "2026-12-09T15:00"')
    else if (e <= s) issues.add(`blocked[${i}]`, 'must end after it starts')
    else blockedPairs.push({ s, e, seats: 1, type: null })
  })
  const blocked = merge(blockedPairs)

  /** A time from the config, on a whole minute, or null (and a problem at `path`). */
  const timeAt = (value: unknown, path: string) => {
    const d = at(value)
    if (d.isValid() && !d.second() && !d.millisecond()) return d
    issues.add(path, `must be a time in ${tz}, such as "2027-04-09T19:15", got ${JSON.stringify(value)}`)
    return null
  }

  // salesOpen: when booking opens, read in tz. A slot whose window or session has one isn't on sale before it.
  const salesAt = new Map<unknown, number>()
  for (const [value, path] of c.sales) {
    const d = timeAt(value, path)
    if (d) salesAt.set(value, d.valueOf())
  }
  const hasSales = salesAt.size > 0
  const onSaleAt = (w: Window) => (w.salesOpen === undefined ? -Infinity : salesAt.get(w.salesOpen) ?? -Infinity)
  /** `{ salesOpen }` for JSON and hoursOn(): local time with its offset. Left out when not set. */
  const salesJSON = (w: Window) => {
    const ms = onSaleAt(w)
    return ms > -Infinity ? { salesOpen: neram(ms, { zone: tz }).format('YYYY-MM-DDTHH:mmZ') } : {}
  }

  // Sessions: one slot each, in time order (then config order). A session on a closed day (a holiday, or dates: [])
  // isn't offered, but stays in the normalised config.
  interface Session { s: number; e: number; w: Window; json: SessionJSON }
  const allSessions: Session[] = []
  for (const x of c.sessions) {
    const d = timeAt(x.start, `${x.path}.start`)
    if (!d) continue
    const w: Window = Object.freeze({
      start: 0, end: 0, duration: x.duration, step: x.duration, label: x.label, capacity: x.capacity, types: x.types, session: x.id,
      ...(x.salesOpen !== undefined ? { salesOpen: x.salesOpen } : {}),
    })
    const json = {
      start: d.format('YYYY-MM-DDTHH:mmZ'), duration: x.duration,
      ...(x.label ? { label: x.label } : {}), ...(x.id ? { id: x.id } : {}), ...(x.capacity !== 1 || x.types ? { capacity: x.types ?? x.capacity } : {}),
      ...salesJSON(w),
    }
    allSessions.push({ s: d.valueOf(), e: d.valueOf() + x.duration * MINUTE, w, json })
  }
  allSessions.sort((a, b) => a.s - b.s)

  /**
   * Bookings given to a query: a bad range is skipped, as a bad time gives a reason rather than an error. So is a
   * bad `seats` (a whole number from 1; 1 when left out). `type` is the ticket type, for slots with places per type.
   */
  const prepare = (list: readonly TimeRange[]): Intervals => {
    if (!Array.isArray(list)) throw new RangeError('@neramjs/slots: bookings must be a list of { start, end } ranges')
    const items: Item[] = []
    const held = new Map<string, Held>()
    for (const item of list) {
      if (item == null) continue
      const { seats = 1, type, session } = (Array.isArray(item) ? {} : item) as { seats?: number; type?: unknown; session?: unknown }
      if (!(Number.isInteger(seats) && seats >= 1)) continue
      if (typeof session === 'string') { // counts in that session only, whatever its times
        let h = held.get(session)
        if (!h) held.set(session, (h = { total: 0, untyped: 0, types: {} }))
        h.total += seats
        if (typeof type === 'string') h.types[type] = (h.types[type] ?? 0) + seats
        else h.untyped += seats
        continue
      }
      const [s, e] = rangeOf(item)
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) items.push({ s, e, seats, type: typeof type === 'string' ? type : null })
    }
    return merge(items, held)
  }
  const asIntervals = (b: Bookings | null | undefined) => (b == null ? null : b instanceof Intervals ? b : prepare(b as readonly TimeRange[]))

  // Periods, found by binary search over their first days.
  const runStarts = Float64Array.from(runs, (r) => r.from)
  const runOn = (day: number) => {
    const lo = after(runStarts, day)
    return lo > 0 && day < runs[lo - 1].until ? runs[lo - 1] : null
  }
  const hasRuns = runs.length > 0
  const hasSpecial = special.size > 0
  const scheduleOn = (day: number): Schedule => (hasRuns && runOn(day)?.schedule) || base
  const sessions = allSessions.filter((x) => special.get(Math.floor((x.s + neram(x.s, { zone: tz }).utcOffset() * MINUTE) / DAY))?.length !== 0)
  const sessionStarts = Float64Array.from(sessions, (x) => x.s)
  const hasSessions = sessions.length > 0

  /** The local calendar day of a neramjs value, as a day number. */
  const dayNumberOf = (d: Neram) => Math.floor((d.valueOf() + d.utcOffset() * MINUTE) / DAY)
  // Recurring rules, expanded a block of days at a time on first use: day number -> the rule that wins that day.
  const { recurring } = c
  const hasRecurring = recurring.length > 0
  const ruleDays = new Map<number, Map<number, number>>()
  const ruleOn = (day: number) => {
    const block = Math.floor(day / 366)
    let hit = ruleDays.get(block)
    if (!hit) {
      ruleDays.set(block, (hit = new Map()))
      recurring.forEach((rule, i) => { for (const d of rule.days(block * 366, block * 366 + 366)) hit!.set(d, i) })
    }
    return hit.get(day)
  }
  const recurOn = (day: number, weekday: number) => {
    const i = ruleOn(day)
    if (i === undefined) return
    const s = scheduleOn(day)
    return recurring[i].apply(s.weekly[weekday], s, weekday)
  }
  const windowsOn = (day: number, weekday: number): readonly Window[] =>
    (hasSpecial && special.get(day)) || (hasRecurring && recurOn(day, weekday)) || scheduleOn(day).weekly[weekday]

  /**
   * True when a day has no daylight-saving change: it starts at 00:00 and the next day starts with the same offset.
   * Then a wall time is midnight plus its minutes, and only the rare changeover days need neramjs for each slot.
   */
  const steadyDays = new Map<number, boolean>()
  const isSteady = (start: Neram, next: Neram) => start.hour() === 0 && start.minute() === 0 && start.utcOffset() === next.utcOffset()
  const steadyOn = (day: number, d: Neram) => {
    let steady = steadyDays.get(day)
    if (steady === undefined) {
      const start = d.startOf('day')
      steady = isSteady(start, start.add(1, 'day'))
      if (steadyDays.size >= 10_000) steadyDays.clear()
      steadyDays.set(day, steady)
    }
    return steady
  }

  /** A slot's wall time on a calendar day; null when the clocks skip it. */
  const wallAt = (y: number, M: number, D: number, minute: number) => {
    const h = Math.floor(minute / 60), m = minute % 60
    const d = neram([y, M, D, h, m], { zone: tz, disambiguation: 'earlier' })
    return d.hour() === h && d.minute() === m ? d : null
  }

  // Capacity: when every slot holds one booking (the default), bookings are only tested for overlap, as in 0.1.
  const allWindows = [...base.weekly, ...runs.flatMap((r) => r.schedule.weekly), ...special.values(), ...recurring.map((r) => r.sample)].flat()
  const counting = [...allWindows, ...sessions.map((x) => x.w)].some((w) => w.capacity !== 1 || w.types !== null)
  // Overnight windows run past midnight into the next day. Configs without them never look at yesterday.
  const overnight = allWindows.some((w) => w.end > DAY_MINUTES)
  /** Windows on a day number, for checks across days: 1970-01-01 was a Thursday. */
  const windowsOnDay = (n: number) => windowsOn(n, (((n + 4) % 7) + 7) % 7)
  const lastEnd = (ws: readonly Window[]) => (ws.length ? ws[ws.length - 1].end : 0)
  /** A window that runs past midnight into the next day's first window is a config problem. */
  const checkNight = (today: readonly Window[], tomorrow: readonly Window[], path: string, when: string) => {
    const end = lastEnd(today) - DAY_MINUTES
    if (end > 0 && tomorrow.length && tomorrow[0].start < end) {
      const w = today[today.length - 1]
      issues.add(path, `the window ${when} at ${wallFrom(w.start)} runs until ${wallTo(w.end)} the next day, past that day's ${clock(tomorrow[0].start)} opening`)
    }
  }
  if (overnight) {
    const weekCheck = (weekly: (readonly Window[])[], path: string) =>
      weekly.forEach((ws, d) => checkNight(ws, weekly[(d + 1) % 7], `${path}.${DAY_NAMES[d]}`, 'that opens'))
    weekCheck(base.weekly, 'hours')
    for (const r of runs) {
      weekCheck(r.schedule.weekly, `${r.path}.hours`)
      checkNight(windowsOnDay(r.from - 1), windowsOnDay(r.from), r.path, `the day before ${neram.utc(r.from * DAY).format('YYYY-MM-DD')}`)
      if (r.until !== Infinity) checkNight(windowsOnDay(r.until - 1), windowsOnDay(r.until), r.path, `on ${neram.utc((r.until - 1) * DAY).format('YYYY-MM-DD')}`)
    }
    for (const n of special.keys()) {
      const date = neram.utc(n * DAY).format('YYYY-MM-DD')
      checkNight(windowsOnDay(n - 1), windowsOnDay(n), `dates.${date}`, 'the day before')
      checkNight(windowsOnDay(n), windowsOnDay(n + 1), `dates.${date}`, `on ${date}`)
    }
  }
  const capacityOf = (w: Window) => w.types ?? w.capacity
  /** `{ capacity }` for JSON and hoursOn(), left out when it's 1 so configs that don't use it keep their 0.1 version. */
  const capacityJSON = (w: Window) => (w.capacity !== 1 || w.types ? { capacity: capacityOf(w) } : {})

  /**
   * Places left in a slot, and whether `seats` places of `type` fit. A booking takes its `seats` from its own type,
   * or from every type when it has none; a type the slot doesn't have takes nothing from it.
   */
  function room(w: Window, s: number, e: number, booked: Intervals | null, seats: number, type: string | undefined) {
    const held = w.session && booked?.held.get(w.session)
    if (!w.types) {
      const n = Math.max(0, w.capacity - (held ? held.total : 0) - (booked ? peak(booked.profile(null), s, e) : 0))
      return { fits: n >= seats, remaining: n } as Room
    }
    const left: Record<string, number> = {}
    let fits = false
    for (const t in w.types) {
      const n = Math.max(0, w.types[t] - (held ? (held.types[t] ?? 0) + held.untyped : 0) - (booked ? peak(booked.profile(t), s, e) : 0))
      left[t] = n
      if (n >= seats && (type === undefined || type === t)) fits = true
    }
    return { fits, remaining: left, wrongType: type !== undefined && !(type in w.types) } as Room
  }




  /** `seats` and `type` from query options. Bad ones are bad settings, so they throw. */
  const seatsOf = (seats: unknown = 1) => {
    if (!Number.isInteger(seats) || (seats as number) < 1) throw new RangeError(`@neramjs/slots: seats must be a whole number from 1, got ${JSON.stringify(seats)}`)
    return seats as number
  }
  /** A query's `duration` in minutes, or 0 to use each window's own. */
  const durationOf = (duration: unknown) => {
    if (duration === undefined) return 0
    const problems = new Issues()
    const n = parseMinutes(duration, 'duration', problems, 1)
    if (n === undefined) throw new RangeError(`@neramjs/slots: ${problems.list[0].path} ${problems.list[0].message}`)
    return n
  }
  const typeOf = (type: unknown) => {
    if (type !== undefined && typeof type !== 'string') throw new RangeError(`@neramjs/slots: type must be a string, got ${JSON.stringify(type)}`)
    return type as string | undefined
  }

  const noticeMs = c.noticeMinutes * MINUTE
  const advanceMs = c.advanceMinutes * MINUTE // Infinity stays Infinity

  // The normalised config: plain JSON. Building an engine from it gives the same engine and the same version.
  const windowJSON = (w: Window): WindowJSON => ({
    time: `${clock(w.start)}-${clock(w.end)}`, duration: w.duration, step: w.step, ...(w.label ? { label: w.label } : {}), ...capacityJSON(w), ...salesJSON(w),
  })
  const weekJSON = (weekly: (readonly Window[])[]) => Object.fromEntries(DAY_NAMES.map((name, d) => [name, weekly[d].map(windowJSON)])) as WeekJSON
  const dateJSON = (day: number) => neram.utc(day * DAY).format('YYYY-MM-DD')
  // With recurring rules, breaks are written too: a rule's hours take the day's breaks. (Weekly hours already have
  // them cut out, so cutting again changes nothing.)
  const breaksJSON = (sch: Schedule) => (hasRecurring
    ? { breaks: Object.fromEntries(DAY_NAMES.map((name, d) => [name, sch.dayBreaks[d].map(([a, b]) => `${clock(a)}-${clock(b)}`)]).filter(([, l]) => l.length)) }
    : {})
  const normalised: SlotConfigJSON = {
    tz,
    minNotice: c.noticeMinutes,
    maxAdvance: c.advanceMinutes === Infinity ? null : c.advanceMinutes,
    hours: weekJSON(base.weekly),
    ...breaksJSON(base),
    // Left out when there are none, so configs without periods keep their version.
    ...(hasRuns ? {
      periods: runs.map((r) => ({
        from: dateJSON(r.from),
        until: r.until === Infinity ? null : dateJSON(r.until - 1),
        ...(r.label ? { label: r.label } : {}),
        hours: weekJSON(r.schedule.weekly),
        ...breaksJSON(r.schedule),
      })),
    } : {}),
    ...(allSessions.length ? { sessions: allSessions.map((x) => x.json) } : {}),
    ...(hasRecurring ? { recurring: recurring.map((r) => (r.json.hours ? { ...r.json, hours: r.sample.map(windowJSON) } : r.json)) as unknown as RecurringSpec[] } : {}),
    dates: Object.fromEntries([...special.keys()].sort((a, b) => a - b).map((n) => [dateJSON(n), special.get(n)!.map(windowJSON)])),
    blocked: Array.from(blocked.starts, (s, i) => ({ start: new Date(s).toISOString(), end: new Date(blocked.ends[i]).toISOString() })),
  }
  deepFreeze(normalised)
  const version = hash(JSON.stringify(normalised))

  /** The window a time falls in, or why it doesn't. */
  function placeOf(d: Neram, length: number): { reason: Reason; window?: undefined } | { reason?: undefined; window: Window } {
    if (!d.isValid()) return { reason: 'invalid' }
    if (d.second() || d.millisecond()) return { reason: 'off-grid' }
    const day = dayNumberOf(d)
    const windows = windowsOn(day, d.day())
    let minute = d.hour() * 60 + d.minute()
    let w: Window | null = null
    for (const x of windows) if (minute >= x.start && minute < x.end) { w = x; break }
    if (!w && overnight) {
      // the part of yesterday's overnight window that runs into today
      const late = minute + DAY_MINUTES
      for (const x of windowsOn(day - 1, (d.day() + 6) % 7)) if (late >= x.start && late < x.end) { w = x; minute = late; break }
    }
    if (!w) return { reason: windows.length ? 'outside-hours' : 'closed' }
    if ((minute - w.start) % w.step !== 0) return { reason: 'off-grid' }
    if (minute + (length || w.duration) > w.end) return { reason: 'outside-hours' }
    // The second pass of a repeated hour (clocks went back) is only possible on a changeover day.
    if (!steadyOn(day, d) && !neram(d.toArray(), { zone: tz, disambiguation: 'earlier' }).isSame(d)) return { reason: 'off-grid' }
    return { window: w }
  }

  /** Whether a slot is taken: places left with capacity, else any overlapping booking (or one naming its session). */
  const takenIn = (w: Window, s: number, e: number, booked: Intervals | null, seats: number, type: string | undefined) => {
    if (counting) return room(w, s, e, booked, seats, type)
    const fits = seats === 1 && !(booked && (booked.overlaps(s, e) || (w.session && booked.held.has(w.session))))
    return { fits } as Room
  }

  const okAt = (w: Window, start: number, end: number, duration: number, remaining: unknown) => ({
    ok: true, reason: null, start, end, duration, label: w.label,
    ...(counting ? { capacity: capacityOf(w), remaining } : {}), ...(w.session ? { session: w.session } : {}),
  }) as CheckResult

  /**
   * The slot at a time: the sessions that start then, or the window's slot. With several sessions, the first that
   * fits wins; otherwise the reason is the first session's.
   */
  function check(time: TimeInput, { now = Date.now(), bookings, seats: seatsIn, type: typeIn, duration: durationIn, session }: QueryOptions = {}): CheckResult {
    const ms = nowOf(now)
    const seats = seatsOf(seatsIn), type = typeOf(typeIn), length = durationOf(durationIn)
    const booked = asIntervals(bookings)
    const d = at(time)
    let found: { s: number; e: number; w: Window }[] = []
    if (hasSessions || session !== undefined) {
      const t = d.valueOf()
      for (let i = after(sessionStarts, t - 1); i < sessions.length && sessions[i].s === t; i++) {
        if (session === undefined || sessions[i].w.session === session) found.push(sessions[i])
      }
      if (!found.length && session !== undefined) return fail('invalid') // no such session at that time
    }
    if (!found.length) {
      const { reason, window: w } = placeOf(d, length)
      // On a day with only sessions, any other time is off the grid rather than closed.
      if (reason === 'closed' && hasSessions) {
        const i = after(sessionStarts, d.startOf('day').valueOf() - 1)
        if (i < sessions.length && sessions[i].s < d.add(1, 'day').startOf('day').valueOf()) return fail('off-grid')
      }
      if (reason) return fail(reason)
      found = [{ s: d.valueOf(), e: d.valueOf() + (length || w!.duration) * MINUTE, w: w! }]
    }
    if (found[0].s < ms + noticeMs) return fail('too-soon')
    if (hasSales && !(found = found.filter((x) => onSaleAt(x.w) <= ms)).length) return fail('not-on-sale')
    if (found[0].s > ms + advanceMs) return fail('too-far')
    let reason: Reason | null = null
    for (const x of found) {
      if (blocked.overlaps(x.s, x.e)) { reason ??= 'blocked'; continue }
      const r = takenIn(x.w, x.s, x.e, booked, seats, type)
      if (r.wrongType || !r.fits) { reason ??= r.wrongType ? 'invalid' : 'booked'; continue }
      return okAt(x.w, x.s, x.e, (x.e - x.s) / MINUTE, r.remaining)
    }
    return fail(reason!)
  }

  /**
   * Each day from the one holding `lo`, each window, each slot, in time order. On a steady day a slot is midnight plus
   * its minutes; on a changeover day neramjs places each wall time. `visit` returns false to stop.
   */
  function walk(lo: number, hi: number, booked: Intervals | null, seats: number, type: string | undefined, length: number, now: number,
    visit: (s: number, e: number, taken: boolean, w: Window, remaining: number | Record<string, number> | undefined, notOnSale: boolean) => boolean | void) {
    if (!(lo < hi)) return
    let bi = 0, ki = 0
    const tooMany = seats > 1 // with one place per slot, asking for more never fits
    // Sessions come in time order between the window slots. They're tested with a binary search, so the moving
    // pointers below stay valid for the windows.
    let si = hasSessions ? after(sessionStarts, lo - 1) : 0
    const flush = (until: number) => {
      for (; si < sessions.length && sessions[si].s < until; si++) {
        const x = sessions[si]
        if (blocked.overlaps(x.s, x.e)) continue
        const r = takenIn(x.w, x.s, x.e, booked, seats, type)
        if (visit(x.s, x.e, !r.fits, x.w, r.remaining, hasSales && onSaleAt(x.w) > now) === false) return true
      }
      return false
    }
    const first = neram(lo, { zone: tz }).startOf('day')
    let known: boolean | undefined // whether today is steady, when yesterday's overnight window already found out
    days: for (let day = overnight ? first.subtract(1, 'day') : first, next: Neram; day.valueOf() < hi; day = next) {
      next = day.add(1, 'day')
      const steady = known
      known = undefined
      const windows = windowsOn(dayNumberOf(day), day.day())
      if (windows.length === 0) continue
      // Where a wall time lands: on a steady day it's midnight plus its minutes; on a changeover day neramjs places it.
      // Minutes past 1440 are the next day's, in an overnight window.
      const midnight = (steady ?? isSteady(day, next)) ? day.valueOf() : NaN
      const [y, M, D] = midnight === midnight ? [0, 0, 0] : day.toArray()
      let midnight2 = 0, ymd2: number[] | null = null
      if (lastEnd(windows) > DAY_MINUTES) {
        known = isSteady(next, next.add(1, 'day'))
        midnight2 = known ? next.valueOf() : NaN
        if (!known) ymd2 = next.toArray()
      }
      for (const w of windows) {
        const minutes = length || w.duration
        const notOnSale = hasSales && onSaleAt(w) > now
        for (let m = w.start; m + minutes <= w.end; m += w.step) {
          const late = m >= DAY_MINUTES
          let start = late ? midnight2 + (m - DAY_MINUTES) * MINUTE : midnight + m * MINUTE
          if (start !== start) { // changeover day
            const d = late ? wallAt(ymd2![0], ymd2![1], ymd2![2], m - DAY_MINUTES) : wallAt(y, M, D, m)
            if (d === null) continue
            start = d.valueOf()
          }
          if (start < lo) continue
          if (start >= hi) break days
          if (hasSessions && flush(start)) return
          const end = start + minutes * MINUTE
          while (bi < blocked.starts.length && blocked.ends[bi] <= start) bi++
          if (bi < blocked.starts.length && blocked.starts[bi] < end) continue
          let taken: boolean, left: number | Record<string, number> | undefined
          if (counting) {
            const r = room(w, start, end, booked, seats, type)
            taken = !r.fits
            left = r.remaining
          } else {
            while (booked && ki < booked.starts.length && booked.ends[ki] <= start) ki++
            taken = tooMany || (!!booked && ki < booked.starts.length && booked.starts[ki] < end)
          }
          if (visit(start, end, taken, w, left, notOnSale) === false) return
        }
      }
    }
    if (hasSessions) flush(hi)
  }

  const checkAs = (as: unknown) => {
    if (as !== undefined && typeof as !== 'function' && !OUTPUTS.has(as as string)) {
      throw new RangeError(`@neramjs/slots: as must be one of ${[...OUTPUTS].join(', ')} or a function, got ${JSON.stringify(as)}`)
    }
  }
  const output = (ms: number, as: As | undefined): unknown => {
    if (as === 'epoch') return ms
    const d = neram(ms, { zone: tz })
    if (as === undefined || as === 'neram') return d
    if (typeof as === 'function') return as(d)
    if (as === 'unix') return d.unix()
    if (as === 'iso') return d.toISOString()
    if (as === 'zoned') return d.toZonedISOString()
    if (as === 'local') return d.format(LOCAL)
    if (as === 'date') return d.toDate()
    return { utc: d.toISOString(), local: d.format(LOCAL), tz, epoch: ms, allDay: false } // 'record'
  }
  // Chosen once, not per slot: this runs for every slot listed.
  type Shape = (start: number, end: number, as: As | undefined, w: Window, remaining?: number | Record<string, number>) => Slot<unknown>
  const plain: Shape = counting
    ? (start, end, as, w, remaining) => ({ start: output(start, as), end: output(end, as), label: w.label, capacity: capacityOf(w), remaining })
    : (start, end, as, w) => ({ start: output(start, as), end: output(end, as), label: w.label })
  const shape: Shape = hasSessions
    ? (start, end, as, w, remaining) => (w.session ? { ...plain(start, end, as, w, remaining), session: w.session } : plain(start, end, as, w, remaining))
    : plain

  /** `now` takes any time input. A bad one is a bad setting, so it throws. */
  const nowOf = (now: TimeInput) => {
    const ms = typeof now === 'number' ? now : toInstant(now)
    if (!Number.isFinite(ms)) throw new RangeError(`@neramjs/slots: now must be a time, got ${JSON.stringify(now)}`)
    return ms
  }
  const range = (from: TimeInput, to: TimeInput | number, now: number): [number, number] =>
    [Math.max(toInstant(from), now + noticeMs), Math.min(typeof to === 'number' ? to : toInstant(to), now + advanceMs)]
  /** An open-ended search from `from`: up to maxAdvance, never more than SEARCH_DAYS. */
  const searchFrom = (from: TimeInput, now: number): [number, number] => {
    const [lo] = range(from, Infinity, now)
    return [lo, Math.min(now + advanceMs, lo + SEARCH_DAYS * DAY)]
  }
  /** The options of slots(from, { ... }): a plain object, not a Date or a neramjs value. */
  const isOptions = (x: unknown) => x !== null && typeof x === 'object' && !(x instanceof Date) && !neram.isNeram(x)

  function slots(from: TimeInput, to?: TimeInput | SlotsOptions<As>, opts?: SlotsOptions<As>) {
    const open = to === undefined || isOptions(to)
    if (open) opts = to as SlotsOptions<As> | undefined
    const { now = Date.now(), bookings, includeTaken = false, as, limit, seats, type, duration } = opts ?? {}
    checkAs(as)
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new RangeError(`@neramjs/slots: limit must be a whole number above 0, got ${JSON.stringify(limit)}`)
    if (open && limit === undefined) throw new RangeError('@neramjs/slots: give slots() an end, slots(from, to), or a limit, slots(from, { limit: 10 })')
    const max = limit ?? Infinity
    const ms = nowOf(now)
    const [lo, hi] = open ? searchFrom(from, ms) : range(from, to as TimeInput, ms)
    const out: Slot<unknown>[] = []
    walk(lo, hi, asIntervals(bookings), seatsOf(seats), typeOf(type), durationOf(duration), ms, (s, e, taken, w, left, notOnSale) => {
      if (!taken && !notOnSale) out.push(shape(s, e, as, w, left))
      else if (includeTaken) out.push({ ...shape(s, e, as, w, left), ...(taken ? { taken: true } : {}), ...(notOnSale ? { notOnSale: true } : {}) })
      else return
      if (out.length >= max) return false
    })
    return out
  }

  const engine: SlotEngine = {
    tz,
    config: normalised,
    version,
    toJSON: () => normalised,
    check,
    isSlot: (time, options) => check(time, options).ok,
    verify(request: VerifyRequest, options: QueryOptions = {}) {
      if (request.version !== undefined && request.version !== version) return fail('stale-config')
      const r = check(request.start, {
        ...options, seats: request.seats ?? options.seats, type: request.type ?? options.type, duration: request.duration ?? options.duration,
        session: request.session ?? options.session,
      })
      if (r.ok && request.end !== undefined && toInstant(request.end) !== r.end) return fail('mismatch')
      return r
    },
    slots: slots as SlotEngine['slots'],
    count(from, to, { now = Date.now(), bookings, seats, type, duration }: QueryOptions = {}) {
      let n = 0
      const ms = nowOf(now)
      walk(...range(from, to, ms), asIntervals(bookings), seatsOf(seats), typeOf(type), durationOf(duration), ms, (_s, _e, taken, _w, _l, notOnSale) => { if (!taken && !notOnSale) n++ })
      return n
    },
    next(time: TimeInput, { now = Date.now(), bookings, as, seats, type, duration }: NextOptions<As> = {}) {
      checkAs(as)
      let found: Slot<unknown> | null = null
      const ms = nowOf(now)
      walk(...searchFrom(time, ms), asIntervals(bookings), seatsOf(seats), typeOf(type), durationOf(duration), ms, (s, e, taken, w, left, notOnSale) => {
        if (taken || notOnSale) return true
        found = shape(s, e, as, w, left)
        return false
      })
      return found
    },
    hoursOn(date: string): DayHours | null {
      const day = typeof date === 'string' ? neram.tz(date, tz, { format: 'YYYY-MM-DD', strict: true }) : null
      if (!day?.isValid()) return null
      const n = dayNumberOf(day)
      const windows = windowsOn(n, day.day())
      const hhmm = (ms: number) => neram(ms, { zone: tz }).format('HH:mm')
      const midnight = day.valueOf(), nextMidnight = day.add(1, 'day').valueOf()
      const daySessions = sessions.filter((x) => x.s >= midnight && x.s < nextMidnight).map((x) => ({
        from: hhmm(x.s), to: hhmm(x.e), duration: x.w.duration, ...(x.w.label ? { label: x.w.label } : {}), ...(x.w.session ? { id: x.w.session } : {}),
        ...capacityJSON(x.w), ...salesJSON(x.w),
      }))
      // The parts of yesterday's overnight windows that run into today, in today's clock.
      const carried = overnight
        ? windowsOn(n - 1, (day.day() + 6) % 7).filter((w) => w.end > DAY_MINUTES)
          .map((w) => ({ from: clock(Math.max(w.start - DAY_MINUTES, 0)), to: clock(w.end - DAY_MINUTES), ...(w.label ? { label: w.label } : {}) }))
        : []
      return {
        date,
        period: (hasRuns && runOn(n)?.label) || null,
        ...(hasRecurring && !(hasSpecial && special.has(n)) && ruleOn(n) !== undefined ? { recurring: recurring[ruleOn(n)!].label ?? (recurring[ruleOn(n)!].json.rule as string) } : {}),
        closed: windows.length === 0 && daySessions.length === 0,
        open: windows.map((w) => ({
          from: wallFrom(w.start), to: wallTo(w.end), ...(w.end > DAY_MINUTES ? { nextDay: true } : {}),
          duration: w.duration, step: w.step, ...(w.label ? { label: w.label } : {}), ...capacityJSON(w), ...salesJSON(w),
        })),
        breaks: windows.slice(1).map((w, i) => ({ from: wallTo(windows[i].end), to: wallFrom(w.start) })).filter((b) => b.from !== b.to),
        ...(carried.length ? { carriedOver: carried } : {}),
        ...(daySessions.length ? { sessions: daySessions } : {}),
      }
    },
    prepare,
    toInstant,
  } as SlotEngine
  // What freeTime() needs, kept off the engine's own API. It lives in its own module so apps that don't use it don't
  // carry it.
  // A list, not an object: its names minify away. The order is Internals'.
  internals.set(engine, [windowsOn, dayNumberOf, sessions, blocked, onSaleAt, room, counting, nowOf, range, asIntervals, seatsOf, typeOf, checkAs, output])
  return Object.freeze(engine)
}

/** What freeTime() reads from an engine, in this order. */
export type Internals = [
  windowsOn: (day: number, weekday: number) => readonly Window[],
  dayNumberOf: (d: Neram) => number,
  sessions: readonly { s: number; e: number; w: Window }[],
  blocked: Intervals,
  onSaleAt: (w: Window) => number,
  room: (w: Window, s: number, e: number, booked: Intervals | null, seats: number, type: string | undefined) => Room,
  counting: boolean,
  nowOf: (now: TimeInput) => number,
  range: (from: TimeInput, to: TimeInput, now: number) => [number, number],
  asIntervals: (b: Bookings | null | undefined) => Intervals | null,
  seatsOf: (seats: unknown) => number,
  typeOf: (type: unknown) => string | undefined,
  checkAs: (as: unknown) => void,
  output: (ms: number, as: As | undefined) => unknown,
]
/** Engine internals for freeTime(), by engine. */
export const internals = new WeakMap<object, Internals>()

const fail = <R extends string>(reason: R) => ({ ok: false as const, reason, start: null, end: null, duration: null, label: null })

/** FNV-1a: a short, stable hash of the normalised config. */
export function hash(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object') {
    Object.freeze(x)
    for (const v of Object.values(x)) deepFreeze(v)
  }
  return x
}

/**
 * Build a slot engine from a config. Throws SlotConfigError (a RangeError) listing every problem.
 *
 * ```js
 * const shop = createSlotEngine({ tz: 'Asia/Kolkata', duration: 30, hours: { 'mon-fri': ['09:00-17:00'] } })
 * shop.slots('2026-12-08', '2026-12-09', { as: 'local' })
 * ```
 */
export function createSlotEngine(config: SlotConfig | SlotConfigJSON, options?: EngineOptions): SlotEngine {
  const issues = new Issues()
  const engine = build(config, issues, options)
  if (issues.list.length || !engine) throw new SlotConfigError(issues.list)
  return engine
}

/** Check a config without building an engine: every problem with its path, for an admin form. Never throws. */
export function validateConfig(config: unknown, options?: EngineOptions): ValidationResult {
  const issues = new Issues()
  build(config, issues, options)
  return issues.list.length ? { ok: false, issues: issues.list } : { ok: true, issues: [] }
}
