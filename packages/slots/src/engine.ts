// The slot engine. neramjs does the calendar work (zones, startOf, add, daylight saving); this file holds the slot rules.
// Conventions follow neramjs (https://neramjs-website.vercel.app/docs/rules/): the zone is always named, bad dates give
// a reason or null, bad settings throw RangeError, and `as` takes the same formats as @neramjs/recur.

import { neram, type Neram } from 'neramjs'
import { compile, DAY, DAY_NAMES, Issues, MINUTE, type Compiled, type Schedule, type Window } from './config.ts'
import type {
  As, Bookings, CheckResult, DayHours, NextOptions, PreparedBookings, QueryOptions, Reason, Slot, SlotConfig,
  SlotConfigIssue, SlotConfigJSON, SlotEngine, SlotsOptions, TimeInput, TimeRange, ValidationResult, VerifyRequest,
  WeekJSON, WindowJSON,
} from './types.ts'

const WALL = 'YYYY-MM-DDTHH:mm:ss.SSS'
const LOCAL = 'YYYY-MM-DDTHH:mm:ss' // the 'local' format of @neramjs/recur
const OUTPUTS = new Set(['neram', 'epoch', 'unix', 'iso', 'zoned', 'local', 'record', 'date'])
/** How far an open-ended search (slots(from, { limit }), next()) looks when there's no maxAdvance. */
const SEARCH_DAYS = 400
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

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

/** Sorted, merged ranges in typed arrays: an overlap test is a binary search. */
class Intervals implements PreparedBookings {
  readonly starts: Float64Array
  readonly ends: Float64Array
  constructor(starts: Float64Array, ends: Float64Array) {
    this.starts = starts
    this.ends = ends
  }
  get size() {
    return this.starts.length
  }
  /** True when [s, e) overlaps any range. */
  overlaps(s: number, e: number) {
    let lo = 0, hi = this.starts.length
    while (lo < hi) { // first range that ends after s
      const mid = (lo + hi) >>> 1
      if (this.ends[mid] <= s) lo = mid + 1
      else hi = mid
    }
    return lo < this.starts.length && this.starts[lo] < e
  }
}

function merge(pairs: [number, number][]): Intervals {
  pairs.sort((x, y) => x[0] - y[0])
  const starts: number[] = [], ends: number[] = []
  for (const [s, e] of pairs) {
    const last = ends.length - 1
    if (last >= 0 && s <= ends[last]) { if (e > ends[last]) ends[last] = e } // overlapping or touching
    else { starts.push(s); ends.push(e) }
  }
  return new Intervals(Float64Array.from(starts), Float64Array.from(ends))
}

/** Builds the engine, recording problems. Returns undefined only when there's too little to build anything. */
function build(config: unknown, issues: Issues): SlotEngine | undefined {
  const c: Compiled | undefined = compile(config, issues)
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
  const blockedPairs: [number, number][] = []
  c.blocked.forEach(([start, end], i) => {
    const s = toInstant(start), e = toInstant(end)
    if (!Number.isFinite(s) || !Number.isFinite(e)) issues.add(`blocked[${i}]`, 'start and end must be times, such as "2026-12-09T15:00"')
    else if (e <= s) issues.add(`blocked[${i}]`, 'must end after it starts')
    else blockedPairs.push([s, e])
  })
  const blocked = merge(blockedPairs)

  /** Bookings given to a query: a bad range is skipped, as a bad time gives a reason rather than an error. */
  const prepare = (list: readonly TimeRange[]): Intervals => {
    if (!Array.isArray(list)) throw new RangeError('@neramjs/slots: bookings must be a list of { start, end } ranges')
    const pairs: [number, number][] = []
    for (const item of list) {
      if (item == null) continue
      const [s, e] = rangeOf(item)
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) pairs.push([s, e])
    }
    return merge(pairs)
  }
  const asIntervals = (b: Bookings | null | undefined) => (b == null ? null : b instanceof Intervals ? b : prepare(b as readonly TimeRange[]))

  // Periods, found by binary search over their first days.
  const runStarts = Float64Array.from(runs, (r) => r.from)
  const runOn = (day: number) => {
    let lo = 0, hi = runs.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (runStarts[mid] <= day) lo = mid + 1
      else hi = mid
    }
    return lo > 0 && day < runs[lo - 1].until ? runs[lo - 1] : null
  }
  const hasRuns = runs.length > 0
  const hasSpecial = special.size > 0
  const scheduleOn = (day: number): Schedule => (hasRuns && runOn(day)?.schedule) || base

  /** The local calendar day of a neramjs value, as a day number. */
  const dayNumberOf = (d: Neram) => Math.floor((d.valueOf() + d.utcOffset() * MINUTE) / DAY)
  const windowsOn = (day: number, weekday: number): readonly Window[] => (hasSpecial && special.get(day)) || scheduleOn(day).weekly[weekday]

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

  const noticeMs = c.noticeMinutes * MINUTE
  const advanceMs = c.advanceMinutes * MINUTE // Infinity stays Infinity

  // The normalised config: plain JSON. Building an engine from it gives the same engine and the same version.
  const windowJSON = (w: Window): WindowJSON => ({ time: `${clock(w.start)}-${clock(w.end)}`, duration: w.duration, step: w.step, ...(w.label ? { label: w.label } : {}) })
  const weekJSON = (weekly: (readonly Window[])[]) => Object.fromEntries(DAY_NAMES.map((name, d) => [name, weekly[d].map(windowJSON)])) as WeekJSON
  const dateJSON = (day: number) => neram.utc(day * DAY).format('YYYY-MM-DD')
  const normalised: SlotConfigJSON = {
    tz,
    minNotice: c.noticeMinutes,
    maxAdvance: c.advanceMinutes === Infinity ? null : c.advanceMinutes,
    hours: weekJSON(base.weekly),
    // Left out when there are none, so configs without periods keep their version.
    ...(hasRuns ? {
      periods: runs.map((r) => ({
        from: dateJSON(r.from),
        until: r.until === Infinity ? null : dateJSON(r.until - 1),
        ...(r.label ? { label: r.label } : {}),
        hours: weekJSON(r.schedule.weekly),
      })),
    } : {}),
    dates: Object.fromEntries([...special.keys()].sort((a, b) => a - b).map((n) => [dateJSON(n), special.get(n)!.map(windowJSON)])),
    blocked: Array.from(blocked.starts, (s, i) => ({ start: new Date(s).toISOString(), end: new Date(blocked.ends[i]).toISOString() })),
  }
  deepFreeze(normalised)
  const version = hash(JSON.stringify(normalised))

  /** The window a time falls in, or why it doesn't. */
  function placeOf(d: Neram): { reason: Reason; window?: undefined } | { reason?: undefined; window: Window } {
    if (!d.isValid()) return { reason: 'invalid' }
    if (d.second() || d.millisecond()) return { reason: 'off-grid' }
    const day = dayNumberOf(d)
    const windows = windowsOn(day, d.day())
    if (windows.length === 0) return { reason: 'closed' }
    const minute = d.hour() * 60 + d.minute()
    let w: Window | null = null
    for (const x of windows) if (minute >= x.start && minute < x.end) { w = x; break }
    if (!w) return { reason: 'outside-hours' }
    if ((minute - w.start) % w.step !== 0) return { reason: 'off-grid' }
    if (minute + w.duration > w.end) return { reason: 'outside-hours' }
    // The second pass of a repeated hour (clocks went back) is only possible on a changeover day.
    if (!steadyOn(day, d) && !neram(d.toArray(), { zone: tz, disambiguation: 'earlier' }).isSame(d)) return { reason: 'off-grid' }
    return { window: w }
  }

  function check(time: TimeInput, { now = Date.now(), bookings }: QueryOptions = {}): CheckResult {
    const ms = nowOf(now)
    const booked = asIntervals(bookings)
    const d = at(time)
    const { reason, window: w } = placeOf(d)
    if (reason) return fail(reason)
    const start = d.valueOf()
    const end = start + w!.duration * MINUTE
    if (start < ms + noticeMs) return fail('too-soon')
    if (start > ms + advanceMs) return fail('too-far')
    if (blocked.overlaps(start, end)) return fail('blocked')
    if (booked?.overlaps(start, end)) return fail('booked')
    return { ok: true, reason: null, start, end, duration: w!.duration, label: w!.label }
  }

  /**
   * Each day from the one holding `lo`, each window, each slot, in time order. On a steady day a slot is midnight plus
   * its minutes; on a changeover day neramjs places each wall time. `visit` returns false to stop.
   */
  function walk(lo: number, hi: number, booked: Intervals | null, visit: (s: number, e: number, taken: boolean, w: Window) => boolean | void) {
    if (!(lo < hi)) return
    let bi = 0, ki = 0
    for (let day = neram(lo, { zone: tz }).startOf('day'), next: Neram; day.valueOf() < hi; day = next) {
      next = day.add(1, 'day')
      const windows = windowsOn(dayNumberOf(day), day.day())
      if (windows.length === 0) continue
      const midnight = isSteady(day, next) ? day.valueOf() : NaN
      const [y, M, D] = midnight === midnight ? [0, 0, 0] : day.toArray()
      for (const w of windows) {
        for (let m = w.start; m + w.duration <= w.end; m += w.step) {
          let start = midnight + m * MINUTE
          if (start !== start) { // changeover day
            const d = wallAt(y, M, D, m)
            if (d === null) continue
            start = d.valueOf()
          }
          if (start < lo) continue
          if (start >= hi) return
          const end = start + w.duration * MINUTE
          while (bi < blocked.starts.length && blocked.ends[bi] <= start) bi++
          if (bi < blocked.starts.length && blocked.starts[bi] < end) continue
          while (booked && ki < booked.starts.length && booked.ends[ki] <= start) ki++
          const taken = !!booked && ki < booked.starts.length && booked.starts[ki] < end
          if (visit(start, end, taken, w) === false) return
        }
      }
    }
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
  const shape = (start: number, end: number, as: As | undefined, w: Window): Slot<unknown> => ({ start: output(start, as), end: output(end, as), label: w.label })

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
    const { now = Date.now(), bookings, includeTaken = false, as, limit } = opts ?? {}
    checkAs(as)
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new RangeError(`@neramjs/slots: limit must be a whole number above 0, got ${JSON.stringify(limit)}`)
    if (open && limit === undefined) throw new RangeError('@neramjs/slots: give slots() an end, slots(from, to), or a limit, slots(from, { limit: 10 })')
    const max = limit ?? Infinity
    const ms = nowOf(now)
    const [lo, hi] = open ? searchFrom(from, ms) : range(from, to as TimeInput, ms)
    const out: Slot<unknown>[] = []
    walk(lo, hi, asIntervals(bookings), (s, e, taken, w) => {
      if (!taken) out.push(shape(s, e, as, w))
      else if (includeTaken) out.push({ ...shape(s, e, as, w), taken: true })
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
      const r = check(request.start, options)
      if (r.ok && request.end !== undefined && toInstant(request.end) !== r.end) return fail('mismatch')
      return r
    },
    slots: slots as SlotEngine['slots'],
    count(from, to, { now = Date.now(), bookings }: QueryOptions = {}) {
      let n = 0
      walk(...range(from, to, nowOf(now)), asIntervals(bookings), (_s, _e, taken) => { if (!taken) n++ })
      return n
    },
    next(time: TimeInput, { now = Date.now(), bookings, as }: NextOptions<As> = {}) {
      checkAs(as)
      let found: Slot<unknown> | null = null
      walk(...searchFrom(time, nowOf(now)), asIntervals(bookings), (s, e, taken, w) => {
        if (taken) return true
        found = shape(s, e, as, w)
        return false
      })
      return found
    },
    hoursOn(date: string): DayHours | null {
      const day = typeof date === 'string' ? neram.tz(date, tz, { format: 'YYYY-MM-DD', strict: true }) : null
      if (!day?.isValid()) return null
      const n = dayNumberOf(day)
      const windows = windowsOn(n, day.day())
      return {
        date,
        period: (hasRuns && runOn(n)?.label) || null,
        closed: windows.length === 0,
        open: windows.map((w) => ({ from: clock(w.start), to: clock(w.end), duration: w.duration, step: w.step, ...(w.label ? { label: w.label } : {}) })),
        breaks: windows.slice(1).map((w, i) => ({ from: clock(windows[i].end), to: clock(w.start) })).filter((b) => b.from !== b.to),
      }
    },
    prepare,
    toInstant,
  } as SlotEngine
  return Object.freeze(engine)
}

const fail = <R extends string>(reason: R) => ({ ok: false as const, reason, start: null, end: null, duration: null, label: null })

/** FNV-1a: a short, stable hash of the normalised config. */
function hash(text: string) {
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
export function createSlotEngine(config: SlotConfig | SlotConfigJSON): SlotEngine {
  const issues = new Issues()
  const engine = build(config, issues)
  if (issues.list.length || !engine) throw new SlotConfigError(issues.list)
  return engine
}

/** Check a config without building an engine: every problem with its path, for an admin form. Never throws. */
export function validateConfig(config: unknown): ValidationResult {
  const issues = new Issues()
  build(config, issues)
  return issues.list.length ? { ok: false, issues: issues.list } : { ok: true, issues: [] }
}
