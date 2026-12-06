// Several resources (staff, rooms, trainers, courts) with their own hours, and services of different lengths.
// Built on @neramjs/slots as it is today: one engine per resource, on a grid of short blocks. A service fits where
// enough free blocks follow each other with no gap. Runs the same in the browser and on the server.
//
//   const team = createTeam(config)
//   team.slots('haircut', '2027-03-16', '2027-03-17', { bookings })   → [{ start, end, resources: ['asha', 'ravi'] }]
//   team.check('haircut', '2027-03-16T12:00', { bookings })           → { ok: true, start, end, resources: [...] }
//   team.verify({ service, start, resource, version }, { bookings })  → { ok: true, resource: 'asha', start, end }
//
// Bookings are { resource, start, end }: each one blocks only its own resource, whatever service it was for.

import { neram } from 'neramjs'
import { createSlotEngine } from '@neramjs/slots'

const MINUTE = 60_000

export function createTeam(config) {
  const { tz, grid = 15, services, resources, holidays = [], minNotice, maxAdvance } = config
  const problems = []
  for (const [id, s] of Object.entries(services)) {
    if (!(s.duration > 0 && s.duration % grid === 0)) problems.push(`services.${id}.duration must be a multiple of grid (${grid} minutes)`)
  }
  for (const r of resources) {
    for (const id of r.services) if (!services[id]) problems.push(`resources.${r.id}: unknown service "${id}"`)
  }
  if (problems.length) throw new RangeError(`team config:\n  ${problems.join('\n  ')}`)

  // One engine per resource: the team's rules plus the resource's own hours, breaks, leave and dates.
  const engines = new Map(resources.map((r) => [r.id, createSlotEngine({
    tz, minNotice, maxAdvance, ...r.schedule,
    duration: grid,
    holidays: [...holidays, ...(r.schedule.holidays ?? [])],
  })]))

  // A version for the whole team: it changes when any resource's hours, any service or the grid changes.
  const version = hash(JSON.stringify({ grid, services, resources: resources.map((r) => [r.id, r.services, engines.get(r.id).version]) }))

  const doing = (serviceId, resource = 'any') => {
    if (!services[serviceId]) throw new RangeError(`unknown service "${serviceId}"`)
    const able = resources.filter((r) => r.services.includes(serviceId)).map((r) => r.id)
    if (resource === 'any') return able
    if (!engines.has(resource)) throw new RangeError(`unknown resource "${resource}"`)
    return able.includes(resource) ? [resource] : []
  }
  const blocksFor = (serviceId) => services[serviceId].duration / grid
  const theirs = (bookings, id) => engines.get(id).prepare(bookings.filter((b) => b.resource === id))

  /** Start times in [from, to) where at least one resource that does the service is free for the whole service. */
  function slots(serviceId, from, to, { bookings = [], now = Date.now(), resource = 'any' } = {}) {
    const need = blocksFor(serviceId)
    const length = services[serviceId].duration * MINUTE
    const end = engines.size ? [...engines.values()][0].toInstant(to) : NaN
    const found = new Map() // start -> resource ids
    for (const id of doing(serviceId, resource)) {
      // Blocks up to `to + length`, so a service that starts just before `to` can still be checked to its end.
      const blocks = engines.get(id).slots(from, end + length, { now, bookings: theirs(bookings, id), as: 'epoch' })
      for (let i = 0; blocks[i] && blocks[i].start < end; i++) {
        if (blocks[i + need - 1]?.start !== blocks[i].start + (need - 1) * grid * MINUTE) continue
        const start = blocks[i].start
        if (!found.has(start)) found.set(start, [])
        found.get(start).push(id)
      }
    }
    return [...found].sort(([a], [b]) => a - b).map(([start, ids]) => ({ start, end: start + length, resources: ids }))
  }

  /** Can this service start at this time, and with whom? If not, the reason the first resource gave. */
  function check(serviceId, time, { bookings = [], now = Date.now(), resource = 'any' } = {}) {
    const need = blocksFor(serviceId)
    const free = []
    let reason = 'closed'
    for (const id of doing(serviceId, resource)) {
      const engine = engines.get(id)
      const busy = theirs(bookings, id)
      const first = engine.check(time, { now, bookings: busy })
      let ok = first.ok
      if (!ok) { reason = first.reason; continue }
      for (let k = 1; k < need && ok; k++) {
        const next = engine.check(first.start + k * grid * MINUTE, { now, bookings: busy })
        if (!next.ok) { ok = false; reason = next.reason === 'off-grid' || next.reason === 'closed' ? 'outside-hours' : next.reason }
      }
      if (ok) free.push(id)
    }
    if (!free.length) return { ok: false, reason }
    const start = engines.get(free[0]).toInstant(time)
    return { ok: true, start, end: start + services[serviceId].duration * MINUTE, resources: free }
  }

  /** Who takes a booking when several are free: the one with the fewest bookings that day, then config order. */
  function pick(free, start, bookings) {
    const day = neram(start, { zone: tz }).startOf('day')
    const [from, to] = [day.valueOf(), day.add(1, 'day').valueOf()]
    const load = (id) => bookings.filter((b) => b.resource === id && toMs(b.start) < to && toMs(b.end) > from).length
    return [...free].sort((a, b) => load(a) - load(b))[0]
  }
  const toMs = (t) => [...engines.values()][0].toInstant(t)

  /** The server's check before saving a booking: config version, the time, and who takes it. */
  function verify({ service, start, resource = 'any', version: v }, { bookings = [], now = Date.now() } = {}) {
    if (v !== undefined && v !== version) return { ok: false, reason: 'stale-config' }
    const r = check(service, start, { bookings, now, resource })
    if (!r.ok) return r
    return { ok: true, resource: pick(r.resources, r.start, bookings), start: r.start, end: r.end }
  }

  /** What a browser needs to build the same team: the config, as given. */
  return Object.freeze({ tz, grid, version, config, slots, check, verify, resources: resources.map((r) => r.id) })
}

/** FNV-1a: a short, stable hash. */
function hash(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}
