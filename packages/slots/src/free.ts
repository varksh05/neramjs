// freeTime(): free time as ranges, ignoring the slot grid. Its own module, so apps that don't use it don't carry it.

import { neram, type Neram } from 'neramjs'
import type { Window } from './config.ts'
import { after, internals, type Intervals } from './engine.ts'
import type { As, FreeOptions, FreeRange, OutputFormat, SlotEngine, SlotTime, TimeInput } from './types.ts'

const DAY_MINUTES = 1440

/**
 * Free time between `from` and `to`: opening hours and sessions, minus breaks, blocked ranges and bookings, from
 * `now + minNotice` to `now + maxAdvance`. With capacity, time is free while `seats` places (of `type`) are left.
 * Touching ranges are merged, such as two windows that meet or an overnight window and the next day's.
 *
 * ```js
 * freeTime(shop, '2027-03-15', '2027-03-16', { bookings, as: 'local' })
 * // [{ start: '2027-03-15T09:00:00', end: '2027-03-15T10:30:00' }, ...]
 * ```
 */
export function freeTime<R>(engine: SlotEngine, from: TimeInput, to: TimeInput, options: FreeOptions<(d: Neram) => R>): FreeRange<R>[]
export function freeTime<A extends OutputFormat = 'neram'>(engine: SlotEngine, from: TimeInput, to: TimeInput, options?: FreeOptions<A>): FreeRange<SlotTime<A>>[]
export function freeTime(engine: SlotEngine, from: TimeInput, to: TimeInput, options: FreeOptions<As> = {}): FreeRange<unknown>[] {
  const got = internals.get(engine)
  if (!got) throw new TypeError('@neramjs/slots: freeTime() takes an engine from createSlotEngine()')
  const [windowsOn, dayNumberOf, sessions, blocked, onSaleAt, room, counting, nowOf, range, asIntervals, seatsOf, typeOf, checkAs, output] = got
  const { now = Date.now(), bookings, as } = options
  checkAs(as)
  const seats = seatsOf(options.seats), type = typeOf(options.type)
  const ms = nowOf(now)
  const [lo, hi] = range(from, to, ms)
  if (!(lo < hi)) return []
  const booked = asIntervals(bookings)
  const tz = engine.tz

  // Where free time can change: every blocked range and booking edge, sorted.
  const edges = Float64Array.from([
    ...blocked.starts, ...blocked.ends,
    ...(booked ? (counting ? booked.items.flatMap((it) => [it.s, it.e]) : [...booked.starts, ...booked.ends]) : []),
  ]).sort()

  /** Whether [a, b) is free in window `w`, when nothing changes inside it. */
  const freeIn = (w: Window, a: number, b: number, booked: Intervals | null) => {
    if (blocked.overlaps(a, b)) return false
    if (counting) return room(w, a, b, booked, seats, type).fits
    return seats === 1 && !(booked && (booked.overlaps(a, b) || (w.session && booked.held.has(w.session))))
  }

  const out: [number, number][] = []
  const add = (s: number, e: number, w: Window) => {
    s = Math.max(s, lo)
    e = Math.min(e, hi)
    if (!(s < e) || onSaleAt(w) > ms) return
    const cuts = [s]
    for (let i = after(edges, s); i < edges.length && edges[i] < e; i++) if (edges[i] !== cuts[cuts.length - 1]) cuts.push(edges[i])
    cuts.push(e)
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k], b = cuts[k + 1]
      if (freeIn(w, a, b, booked)) out.push([a, b])
    }
  }

  // Windows, day by day from the day before (for overnight windows). Wall times the clocks skip move forward.
  const wall = (day: Neram, next: Neram, m: number) => {
    const [y, M, D] = (m >= DAY_MINUTES ? next : day).toArray()
    const mm = m % DAY_MINUTES
    return neram([y, M, D, Math.floor(mm / 60), mm % 60], { zone: tz }).valueOf()
  }
  for (let day = neram(lo, { zone: tz }).startOf('day').subtract(1, 'day'), next: Neram; day.valueOf() < hi; day = next) {
    next = day.add(1, 'day')
    for (const w of windowsOn(dayNumberOf(day), day.day())) add(wall(day, next, w.start), wall(day, next, w.end), w)
  }
  for (const s of sessions) if (s.s < hi && s.e > lo) add(s.s, s.e, s.w)

  // In time order, touching and overlapping ranges merged.
  out.sort((p, q) => p[0] - q[0])
  const merged: [number, number][] = []
  for (const [s, e] of out) {
    const last = merged[merged.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else merged.push([s, e])
  }
  return merged.map(([s, e]) => ({ start: output(s, as), end: output(e, as) }))
}

