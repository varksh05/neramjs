// Booking lifecycle: hold a slot while the customer pays, confirm it, cancel it, move it. Plain functions on plain
// records: nothing is stored here. Save what they return; pass every record back in as `bookings`.

import { Issues, MINUTE, parseMinutes } from './config.ts'
import type {
  BookingRecord, HoldOptions, HoldRequest, LifecycleResult, Length, ResourceEngine, SlotEngine, TimeInput,
} from './types.ts'

type Engine = SlotEngine | ResourceEngine
type Records = readonly Record<string, unknown>[] | null | undefined

/**
 * `now` as epoch milliseconds. With an engine, as the engine reads it (text without an offset is in its zone);
 * without one, text must have an offset, so the machine's zone never decides.
 */
function instant(t: TimeInput | undefined, engine?: Engine): number {
  const ms = t === undefined ? Date.now()
    : engine ? engine.toInstant(t)
    : typeof t === 'string' ? (/(?:Z|[+-]\d\d:?\d\d)$/i.test(t) ? Date.parse(t) : NaN) : Number(t)
  if (Number.isNaN(ms)) throw new RangeError(`@neramjs/slots: now must be epoch milliseconds, a Date or ISO text with an offset, got ${JSON.stringify(t)}`)
  return ms
}

const isResources = (engine: Engine): engine is ResourceEngine => 'engineFor' in engine

/**
 * The records that still take their place: confirmed ones, ones with no status (from before the lifecycle helpers),
 * and holds that haven't lapsed. Pass these as `bookings` to any engine.
 */
export function active<T extends Record<string, unknown>>(records: readonly T[] | null | undefined, { now }: { now?: TimeInput } = {}): T[] {
  const at = instant(now)
  return (records ?? []).filter((r) => r && (r.status === undefined || r.status === 'confirmed' || (r.status === 'held' && Number(r.heldUntil) > at)))
}

/**
 * Hold a slot for a few minutes while the customer pays. Checks it with `verify()` against the active bookings, so
 * two customers can't hold the same place.
 */
export function hold(engine: Engine, request: HoldRequest, { now, bookings, ttl = 'PT10M', id }: HoldOptions = {}): LifecycleResult {
  const at = instant(now, engine)
  const issues = new Issues()
  const minutes = parseMinutes(ttl, 'ttl', issues, 1)
  if (minutes === undefined) throw new RangeError(`@neramjs/slots: ${issues.list[0].path} ${issues.list[0].message}`)
  const live = active(bookings, { now: at })
  const r = isResources(engine)
    ? engine.verify(request as Parameters<ResourceEngine['verify']>[0], { now: at, bookings: live as never })
    : engine.verify(request, { now: at, bookings: live as never })
  if (!r.ok) return { ok: false, reason: r.reason }
  const booking: BookingRecord = { ...(id !== undefined ? { id } : {}), start: r.start, end: r.end, status: 'held', heldUntil: at + minutes * MINUTE }
  const got = r as unknown as Record<string, string | undefined>
  for (const key of ['service', 'resource', 'session'] as const) if (got[key] !== undefined) booking[key] = got[key]
  if (request.seats !== undefined) booking.seats = request.seats
  if (request.type !== undefined) booking.type = request.type
  return { ok: true, booking }
}

/** Why a booking can't change any more: it was cancelled, or it was a hold that lapsed. */
function closed(booking: BookingRecord, at: number) {
  if (booking.status === 'cancelled') return 'cancelled' as const
  if (booking.status === 'held' && !(Number(booking.heldUntil) > at)) return 'expired' as const
  return null
}

/** Confirm a hold, once paid. A lapsed hold gives `'expired'`: hold again. Confirming twice is fine. */
export function confirm(booking: BookingRecord, { now }: { now?: TimeInput } = {}): LifecycleResult {
  const at = instant(now)
  const reason = closed(booking, at)
  if (reason) return { ok: false, reason }
  if (booking.status === 'confirmed') return { ok: true, booking }
  const { heldUntil: _, ...rest } = booking
  return { ok: true, booking: { ...rest, status: 'confirmed', confirmedAt: at } }
}

/** Cancel a hold or a booking: it stops counting at once. Cancelling twice is fine. */
export function cancel(booking: BookingRecord, { now }: { now?: TimeInput } = {}): LifecycleResult {
  if (booking.status === 'cancelled') return { ok: true, booking }
  const { heldUntil: _, ...rest } = booking
  return { ok: true, booking: { ...rest, status: 'cancelled', cancelledAt: instant(now) } }
}

/**
 * Move a booking to a new start. Checks the new time against every other active booking (not this one), keeps the
 * service, seats and type, and records where it was in `rescheduledFrom`. Pass `resource` to move it to someone else.
 */
export function reschedule(
  engine: Engine, booking: BookingRecord, start: TimeInput,
  { now, bookings, resource, duration }: { now?: TimeInput; bookings?: Records; resource?: string; duration?: Length } = {},
): LifecycleResult {
  const at = instant(now, engine)
  const reason = closed(booking, at)
  if (reason) return { ok: false, reason }
  const others = active(bookings, { now: at }).filter((b) => b !== booking && (booking.id === undefined || b.id !== booking.id))
  const { seats, type } = booking
  const r = isResources(engine)
    ? engine.verify({ service: booking.service as string, start, resource: resource ?? booking.resource, seats, type }, { now: at, bookings: others as never })
    : engine.verify({ start, seats, type, ...(duration !== undefined ? { duration } : {}) }, { now: at, bookings: others as never })
  if (!r.ok) return { ok: false, reason: r.reason }
  const moved: BookingRecord = { ...booking, start: r.start, end: r.end, rescheduledFrom: booking.rescheduledFrom ?? booking.start }
  for (const key of ['resource', 'session'] as const) {
    const v = (r as Record<string, unknown>)[key]
    if (v !== undefined) moved[key] = v as string
    else if (key === 'session') delete moved.session
  }
  return { ok: true, booking: moved }
}
