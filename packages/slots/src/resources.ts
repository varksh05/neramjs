// createResourceEngine(): several resources (staff, rooms, courts, bays) and services of different lengths. Each
// resource is a slot engine of its own; a service fits where one that offers it is free for the whole service.
// Its own module, so apps with one schedule don't carry it.

import { neram } from 'neramjs'
import { Issues, isObject, join, MINUTE, parseMinutes, show, unknownKeys } from './config.ts'
import { build, hash, internals, SlotConfigError } from './engine.ts'
import type {
  As, EngineOptions, ResourceBooking, ResourceCheckResult, ResourceConfig, ResourceConfigJSON, ResourceEngine,
  ResourceQueryOptions, ResourceSlot, ResourceSlotsOptions, ResourceVerifyRequest, SlotEngine, TimeInput, ValidationResult,
} from './types.ts'

const TOP_KEYS = ['tz', 'step', 'minNotice', 'maxAdvance', 'salesOpen', 'holidays', 'services', 'resources', 'assign'] as const
const SERVICE_KEYS = ['duration', 'after', 'label'] as const
const RESOURCE_KEYS = ['id', 'label', 'services', 'hours', 'breaks', 'holidays', 'dates', 'periods', 'blocked', 'capacity', 'sessions', 'recurring'] as const
/** Keys a resource's own schedule takes; problems in them are reported under `resources[i]`. */
const OWN = new Set(['hours', 'breaks', 'dates', 'periods', 'blocked', 'capacity', 'sessions', 'recurring'])

interface Service { duration: number; after: number; label: string | null }

function compileResources(config: unknown, issues: Issues, options: EngineOptions) {
  if (!isObject(config)) return issues.add('', `must be an object with tz, services and resources, got ${show(config)}`)
  unknownKeys(config, TOP_KEYS, '', issues)
  const step = config.step ?? 15
  const assign = config.assign ?? 'first'
  if (assign !== 'first' && assign !== 'least-busy') issues.add('assign', `must be "first" or "least-busy", got ${show(assign)}`)

  const services = new Map<string, Service>()
  if (!isObject(config.services) || !Object.keys(config.services).length) issues.add('services', 'is required, such as { haircut: { duration: 45 } }')
  else {
    for (const [id, s] of Object.entries(config.services)) {
      const path = join('services', id)
      if (!isObject(s)) { issues.add(path, `must be { duration, after?, label? }, got ${show(s)}`); continue }
      unknownKeys(s, SERVICE_KEYS, path, issues)
      const duration = s.duration === undefined ? issues.add(join(path, 'duration'), 'is required, such as 45') : parseMinutes(s.duration, join(path, 'duration'), issues, 1)
      const after = parseMinutes(s.after ?? 0, join(path, 'after'), issues)
      if (s.label !== undefined && typeof s.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(s.label)}`)
      if (duration !== undefined && after !== undefined) services.set(id, { duration, after, label: typeof s.label === 'string' ? s.label : null })
    }
  }

  const top = Array.isArray(config.holidays) ? config.holidays : []
  if (config.holidays !== undefined && !Array.isArray(config.holidays)) issues.add('holidays', 'must be a list of dates like ["2027-01-14"]')
  const resources: { id: string; label: string | null; services: string[]; engine: SlotEngine }[] = []
  if (!Array.isArray(config.resources) || !config.resources.length) issues.add('resources', 'is required: a list like [{ id: "asha", services: ["haircut"], hours: { ... } }]')
  else {
    const seen = new Map<string, string>()
    config.resources.forEach((r: unknown, i: number) => {
      const path = join('resources', i)
      if (!isObject(r)) return issues.add(path, `must be { id, services, hours, ... }, got ${show(r)}`)
      unknownKeys(r, RESOURCE_KEYS, path, issues)
      const id = typeof r.id === 'string' && r.id ? r.id : issues.add(join(path, 'id'), `must be a non-empty string, got ${show(r.id)}`)
      if (id !== undefined) {
        if (seen.has(id)) issues.add(join(path, 'id'), `"${id}" is also the id of ${seen.get(id)}`)
        seen.set(id, path)
      }
      if (r.label !== undefined && typeof r.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(r.label)}`)
      const offers = Array.isArray(r.services) ? (r.services as unknown[]) : []
      if (!Array.isArray(r.services) || !offers.length) issues.add(join(path, 'services'), 'must list the services it offers, such as ["haircut"]')
      offers.forEach((s, k) => { if (typeof s !== 'string' || !isObject(config.services) || !Object.hasOwn(config.services, s)) issues.add(join(join(path, 'services'), k), `${show(s)} isn't one of the services`) })
      // The resource's own schedule, with the settings every resource shares.
      const own = Array.isArray(r.holidays) ? r.holidays : []
      const sub: Record<string, unknown> = { tz: config.tz, step }
      for (const k of ['minNotice', 'maxAdvance', 'salesOpen'] as const) if (config[k] !== undefined) sub[k] = config[k]
      for (const [k, v] of Object.entries(r)) if (OWN.has(k)) sub[k] = v
      if (r.holidays !== undefined && !Array.isArray(r.holidays)) issues.add(join(path, 'holidays'), 'must be a list of dates like ["2027-01-14"]')
      sub.holidays = [...top, ...own]
      const found = new Issues()
      const engine = build(sub, found, options)
      // Problems in the resource's own keys are reported under it; problems in shared keys at the top, once.
      for (const { path: p, message } of found.list) {
        const key = p.split(/[.[]/)[0]
        const k = key === 'holidays' ? Number(/^holidays\[(\d+)\]/.exec(p)?.[1] ?? 0) - top.length : -1
        issues.add(p === '(config)' ? path : OWN.has(key) ? join(path, p) : k >= 0 ? `${path}.holidays[${k}]${p.slice(p.indexOf(']') + 1)}` : p, message)
      }
      if (engine && id !== undefined) resources.push({ id, label: typeof r.label === 'string' ? r.label : null, services: offers as string[], engine })
    })
  }
  return { assign: assign as 'first' | 'least-busy', services, resources, step }
}

/**
 * Several resources, each with its own hours, and services of different lengths. A booking blocks only its own
 * resource, whatever service it was for; a service's `after` (clean-up) time blocks the resource too.
 *
 * ```js
 * const salon = createResourceEngine({
 *   tz: 'Asia/Kolkata', step: 15,
 *   services: { haircut: { duration: 45, after: 10 }, colour: { duration: 120 } },
 *   resources: [{ id: 'asha', services: ['haircut', 'colour'], hours: { 'tue-sat': ['10:00-18:00'] } }],
 * })
 * salon.slots('haircut', '2027-03-16', '2027-03-17', { bookings })   // [{ start, end, resources: ['asha'] }, ...]
 * ```
 */
export function createResourceEngine(config: ResourceConfig | ResourceConfigJSON, options: EngineOptions = {}): ResourceEngine {
  const issues = new Issues()
  const c = compileResources(config, issues, options)
  if (issues.list.length || !c) throw new SlotConfigError(issues.list)
  const { services, resources, assign } = c
  const first = resources[0].engine
  const [, , , , , , , , , , , , checkAs, output] = internals.get(first)!
  const tz = first.tz
  const toMs = (t: unknown) => (typeof t === 'number' ? t : first.toInstant(t as TimeInput))

  const shared = first.config
  const normalised: ResourceConfigJSON = {
    tz, minNotice: shared.minNotice, maxAdvance: shared.maxAdvance, assign,
    services: Object.fromEntries([...services].map(([id, s]) => [id, { duration: s.duration, ...(s.after ? { after: s.after } : {}), ...(s.label ? { label: s.label } : {}) }])),
    resources: resources.map((r) => {
      const { tz: _tz, minNotice: _n, maxAdvance: _a, ...schedule } = r.engine.config
      return { id: r.id, ...(r.label ? { label: r.label } : {}), services: r.services, ...schedule }
    }),
  }
  const version = hash(JSON.stringify(normalised))

  const serviceOf = (id: unknown) => {
    const s = typeof id === 'string' ? services.get(id) : undefined
    if (!s) throw new RangeError(`@neramjs/slots: unknown service ${show(id)}; the services are ${[...services.keys()].join(', ')}`)
    return s
  }
  /** The resources that offer a service: all of them, or the one asked for (none if it doesn't offer it). */
  const doing = (service: string, resource: string = 'any') =>
    resources.filter((r) => r.services.includes(service) && (resource === 'any' || r.id === resource))
  /** A resource's bookings, each running on for its service's clean-up time. */
  const theirs = (bookings: readonly ResourceBooking[] | null | undefined, id: string) => {
    if (bookings != null && !Array.isArray(bookings)) throw new RangeError('@neramjs/slots: bookings must be a list of { resource, start, end }')
    return (bookings ?? []).filter((b) => b && b.resource === id).map((b) => {
      const after = typeof b.service === 'string' ? services.get(b.service)?.after : 0
      return after ? { ...b, end: toMs(b.end) + after * MINUTE } : b
    })
  }

  function slots(service: string, from: TimeInput, to?: TimeInput | ResourceSlotsOptions<As>, opts?: ResourceSlotsOptions<As>) {
    const open = to === undefined || (isObject(to) && !(to instanceof Date) && !neram.isNeram(to))
    if (open) opts = to as ResourceSlotsOptions<As> | undefined
    const { now = Date.now(), bookings, resource, as, limit, seats, type } = opts ?? {}
    const s = serviceOf(service)
    checkAs(as)
    const found = new Map<number, string[]>()
    for (const r of doing(service, resource)) {
      const q = { now, bookings: theirs(bookings, r.id), duration: s.duration + s.after, seats, type, as: 'epoch' as const }
      const list = open ? r.engine.slots(from, { ...q, limit: limit as number }) : r.engine.slots(from, to as TimeInput, { ...q, limit })
      for (const slot of list) {
        const ids = found.get(slot.start)
        if (ids) ids.push(r.id)
        else found.set(slot.start, [r.id])
      }
    }
    const starts = [...found.keys()].sort((a, b) => a - b).slice(0, limit ?? Infinity)
    return starts.map((t): ResourceSlot<unknown> => ({
      start: output(t, as as As | undefined), end: output(t + s.duration * MINUTE, as as As | undefined), service, label: s.label, resources: found.get(t)!,
    }))
  }

  function check(service: string, time: TimeInput, { now = Date.now(), bookings, resource, seats, type }: ResourceQueryOptions = {}): ResourceCheckResult {
    const s = typeof service === 'string' ? services.get(service) : undefined
    const able = s ? doing(service, resource) : []
    if (!able.length) return { ok: false, reason: 'invalid', start: null, end: null, duration: null, label: null }
    const free: string[] = []
    let failed: ResourceCheckResult | null = null
    let start = 0
    for (const r of able) {
      const got = r.engine.check(time, { now, bookings: theirs(bookings, r.id), duration: s!.duration + s!.after, seats, type })
      if (got.ok) { free.push(r.id); start = got.start }
      else failed ??= got as ResourceCheckResult
    }
    if (!free.length) return failed!
    return { ok: true, reason: null, start, end: start + s!.duration * MINUTE, duration: s!.duration, label: s!.label, service, resources: free }
  }

  /** Who takes a booking when several are free: config order, or the one with the fewest booked minutes that day. */
  function pick(free: string[], start: number, bookings: readonly ResourceBooking[] | null | undefined) {
    if (assign === 'first' || free.length === 1) return free[0]
    const day = neram(start, { zone: tz }).startOf('day')
    const [from, to] = [day.valueOf(), day.add(1, 'day').valueOf()]
    const load = (id: string) => theirs(bookings, id).reduce((n, b) => n + Math.max(0, Math.min(toMs(b.end), to) - Math.max(toMs(b.start), from)), 0)
    return free.map((id) => [id, load(id)] as const).sort((a, b) => a[1] - b[1])[0][0]
  }

  function verify(request: ResourceVerifyRequest, { now = Date.now(), bookings }: { now?: TimeInput; bookings?: readonly ResourceBooking[] | null } = {}) {
    if (request.version !== undefined && request.version !== version) return { ok: false, reason: 'stale-config', start: null, end: null, duration: null, label: null }
    const r = check(request.service, request.start, { now, bookings, resource: request.resource, seats: request.seats, type: request.type })
    if (!r.ok) return r
    if (request.end !== undefined && toMs(request.end) !== r.end) return { ok: false, reason: 'mismatch', start: null, end: null, duration: null, label: null }
    const { resources: free, ...rest } = r
    return { ...rest, resource: pick(free, r.start, bookings) }
  }

  const engine = {
    tz,
    version,
    config: normalised,
    toJSON: () => normalised,
    resources: resources.map((r) => r.id),
    services: [...services.keys()],
    slots,
    next: (service: string, time: TimeInput, opts: ResourceQueryOptions & { as?: As } = {}) => slots(service, time, { ...opts, limit: 1 })[0] ?? null,
    check,
    verify,
    hoursOn: (resource: string, date: string) => resources.find((r) => r.id === resource)?.engine.hoursOn(date) ?? null,
    engineFor: (resource: string) => resources.find((r) => r.id === resource)?.engine ?? null,
    toInstant: (t: TimeInput) => first.toInstant(t),
  }
  return Object.freeze(engine) as unknown as ResourceEngine
}

/** Every problem in a resource config, with its path, without throwing. */
export function validateResourceConfig(config: unknown, options: EngineOptions = {}): ValidationResult {
  const issues = new Issues()
  compileResources(config, issues, options)
  return issues.list.length ? { ok: false, issues: issues.list } : { ok: true, issues: [] }
}

