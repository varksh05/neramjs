import { civilFromDays } from './calendar.ts'
/**
 * Time-zone math. Every zone is handled the same way: find the UTC offset in force at an
 * instant, then read wall-clock fields from (instant + offset) with UTC getters.
 *
 * Zone ids:  'local'  — the runtime's zone
 *            'UTC'
 *            '+05:30' — a fixed offset
 *            any IANA name ('Asia/Kolkata', 'America/New_York', ...)
 */

export interface Wall {
  y: number
  M: number // 0-11
  D: number
  h: number
  m: number
  s: number
  ms: number
}

/** Epoch ms for a proleptic-Gregorian wall time read as UTC. Handles years 0-99 and overflow. */
export function utcFromParts(y: number, M: number, D: number, h = 0, m = 0, s = 0, ms = 0): number {
  // Fast path: Date.UTC normalises overflow itself; it only misreads years 0-99 as 1900-1999.
  if (y >= 100) return Date.UTC(y, M, D, h, m, s, ms)
  const d = new Date(0)
  d.setUTCFullYear(y, M, D)
  d.setUTCHours(h, m, s, ms)
  return d.getTime()
}

export function wallToUtcMs(w: Wall): number {
  return utcFromParts(w.y, w.M, w.D, w.h, w.m, w.s, w.ms)
}

// ±HH:MM, ±HHMM, and with seconds (±HH:MM:SS, ±HHMMSS) for the local mean time offsets zones used before
// standard time, such as -04:16:48.
const FIXED_RE = /^([+-])(\d{2}):?(\d{2})(?::?(\d{2}))?$/

/** An offset in minutes: whole for every zone today, with a fraction for an offset with seconds (-04:16:48 → -256.8). */
export function parseOffset(str: string): number | undefined {
  if (str === 'Z' || str === 'z') return 0
  const m = FIXED_RE.exec(str) ?? /^([+-])(\d{2})$/.exec(str)
  if (!m) return undefined
  const h = Number(m[2])
  const min = Number(m[3] ?? 0)
  const sec = Number(m[4] ?? 0)
  if (h > 23 || min > 59 || sec > 59) return undefined // RFC 9557 / Temporal limit: ±23:59:59
  const secs = h * 3600 + min * 60 + sec
  return (m[1] === '-' ? -secs : secs) / 60
}

/** '+05:30', or '-04:16:48' for an offset with seconds. */
export function formatOffset(mins: number, sep = ':'): string {
  const sign = mins < 0 ? '-' : '+'
  const secs = Math.round(Math.abs(mins) * 60)
  const h = Math.floor(secs / 3600)
  const m = Math.floor(secs / 60) % 60
  const s = secs % 60
  const p = (n: number) => String(n).padStart(2, '0')
  return `${sign}${p(h)}${sep}${p(m)}${s ? `${sep}${p(s)}` : ''}`
}

/** An offset in minutes as milliseconds, rounded so a fractional offset never leaves a stray fraction of a ms. */
export function offsetMs(mins: number): number {
  return Math.round(mins * 60000)
}

export function isFixedZone(zone: string): boolean {
  return FIXED_RE.test(zone)
}

/**
 * Old zone names some runtimes still report (V8 and ICU say "Asia/Calcutta", Firefox says "Asia/Kolkata").
 * neram always uses the current IANA name, so a server and a browser store the same string.
 */
// prettier-ignore
const MODERN: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv', 'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk', 'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei', 'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba', 'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza', 'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
}

function zoneExists(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The current IANA name for a zone, if this runtime knows it (older runtimes may not know "Europe/Kyiv"). */
export function modernZoneName(zone: string): string {
  const m = MODERN[zone]
  return m && zoneExists(m) ? m : zone
}

const validZones = new Map<string, string>()

/** Canonicalise a zone id, throwing RangeError for unknown zones. */
export function normalizeZone(zone: string | undefined | null): string {
  if (zone == null || zone === 'local') return 'local'
  if (typeof zone !== 'string' || zone.trim() === '') throw new RangeError(`neram: unknown time zone ${JSON.stringify(zone)}`)
  const cached = validZones.get(zone)
  if (cached) return cached
  let out: string
  const upper = zone.toUpperCase()
  if (upper === 'UTC' || upper === 'Z' || upper === 'GMT' || upper === 'ETC/UTC' || upper === 'ETC/GMT') {
    out = 'UTC'
  } else {
    const off = parseOffset(zone)
    if (off !== undefined) {
      out = off === 0 ? 'UTC' : formatOffset(off)
    } else {
      try {
        // Validate, but keep the caller's spelling: V8 resolves "Asia/Kolkata" to the
        // legacy "Asia/Calcutta". Only fix casing ("asia/tokyo" → "Asia/Tokyo").
        const resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone
        out = modernZoneName(resolved.toLowerCase() === zone.toLowerCase() ? resolved : zone)
      } catch {
        throw new RangeError(`neram: unknown time zone "${zone}"`)
      }
    }
  }
  validZones.set(zone, out)
  return out
}

const dtfCache = new Map<string, Intl.DateTimeFormat>()

function zoneFormatter(zone: string): Intl.DateTimeFormat {
  let f = dtfCache.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    dtfCache.set(zone, f)
  }
  return f
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat | null>()

/** A formatter that writes only the offset ('GMT-05:00'), or null where the engine has no 'longOffset'. */
function offsetFormatter(zone: string): Intl.DateTimeFormat | null {
  let f = offsetFormatters.get(zone)
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
      if (!/GMT/.test(f.format(0))) f = null
    } catch {
      f = null
    }
    offsetFormatters.set(zone, f)
  }
  return f
}

const LONG_OFFSET = /GMT(?:([+-])(\d\d):(\d\d)(?::(\d\d))?)?$/

function ianaOffset(ms: number, zone: string): number {
  // Asking Intl for the offset alone is about 3.5× cheaper than asking for every field with formatToParts.
  const lf = offsetFormatter(zone)
  if (lf) {
    const m = LONG_OFFSET.exec(lf.format(ms))
    if (m) {
      if (!m[1]) return 0
      const secs = Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] ?? 0)
      return (m[1] === '-' ? -secs : secs) / 60 || 0 // keeps the seconds of an offset such as -04:16:48
    }
  }
  return partsOffset(ms, zone)
}

/** The offset from the wall time formatToParts gives, for engines without 'longOffset'. */
function partsOffset(ms: number, zone: string): number {
  const parts = zoneFormatter(zone).formatToParts(new Date(ms))
  let y = 0, M = 0, D = 0, h = 0, m = 0, s = 0, bc = false
  for (const p of parts) {
    switch (p.type) {
      case 'year': y = Number(p.value); break
      case 'month': M = Number(p.value) - 1; break
      case 'day': D = Number(p.value); break
      case 'hour': h = Number(p.value) % 24; break
      case 'minute': m = Number(p.value); break
      case 'second': s = Number(p.value); break
      case 'era': bc = /^b/i.test(p.value); break
    }
  }
  if (bc) y = 1 - y
  const floored = ms - (((ms % 1000) + 1000) % 1000)
  return Math.round((utcFromParts(y, M, D, h, m, s) - floored) / 1000) / 60 || 0 // to the second, as above
}

const DAY_MS = 86400000
const MAX_BUCKETS = 50000
const TRANSITION = -1e9 // marker: the offset changes during this UTC day
const offsetCache = new Map<string, Map<number, number>>()

/**
 * IANA offsets, cached per UTC day. Intl lookups cost microseconds and one zoned operation needs several,
 * so this is the library's hottest path. A day whose offset is the same at its first and last second
 * holds no transition (zones never change offset and change back within a day), so the whole day is
 * cached; days that contain a transition are always computed exactly.
 */
function ianaOffsetCached(ms: number, zone: string): number {
  let zc = offsetCache.get(zone)
  if (!zc) {
    zc = new Map()
    offsetCache.set(zone, zc)
  }
  const bucket = Math.floor(ms / DAY_MS)
  const hit = zc.get(bucket)
  if (hit !== undefined) return hit === TRANSITION ? ianaOffset(ms, zone) : hit
  const start = ianaOffset(bucket * DAY_MS, zone)
  const end = ianaOffset(bucket * DAY_MS + DAY_MS - 1000, zone)
  if (zc.size >= MAX_BUCKETS) zc.clear()
  zc.set(bucket, start === end ? start : TRANSITION)
  return start === end ? start : ianaOffset(ms, zone)
}

/** @internal For tests: the offset from formatToParts, the fallback for engines without 'longOffset'. */
export function offsetFromParts(ms: number, zone: string): number {
  return partsOffset(ms, zone)
}

/** @internal For tests: the offset straight from Intl, bypassing the cache. */
export function offsetAtUncached(ms: number, zone: string): number {
  return ianaOffset(ms, zone)
}

const fixedOffsets = new Map<string, number | undefined>()

/** UTC offset in minutes in force in `zone` at instant `ms`: a fraction for an offset with seconds. */
export function offsetAt(ms: number, zone: string): number {
  if (zone === 'UTC') return 0
  if (zone === 'local') return -new Date(ms).getTimezoneOffset() || 0
  let fixed = fixedOffsets.get(zone)
  if (fixed === undefined && !fixedOffsets.has(zone)) {
    fixed = parseOffset(zone)
    fixedOffsets.set(zone, fixed)
  }
  if (fixed !== undefined) return fixed
  return ianaOffsetCached(ms, zone)
}

/**
 * What to do with a wall-clock time that happens twice (clocks go back) or never (clocks go forward),
 * as in Temporal:
 *   - 'compatible' (default): repeated → the earlier instant; skipped → moved forward by the gap
 *   - 'earlier': the earlier instant; a skipped time moves back by the gap
 *   - 'later':   the later instant; a skipped time moves forward by the gap
 *   - 'reject':  an invalid date for a repeated or skipped time
 */
export type Disambiguation = 'compatible' | 'earlier' | 'later' | 'reject'

const DISAMBIGUATIONS = new Set<string>(['compatible', 'earlier', 'later', 'reject'])

/** Throws RangeError for anything that isn't a Disambiguation. */
export function checkDisambiguation(d: unknown): Disambiguation {
  if (d === undefined) return 'compatible'
  if (typeof d !== 'string' || !DISAMBIGUATIONS.has(d)) {
    throw new RangeError(`neram: disambiguation must be 'compatible', 'earlier', 'later' or 'reject', got ${String(d)}`)
  }
  return d as Disambiguation
}

/**
 * Convert a wall-clock time in `zone` to an instant. A time that is repeated or skipped by a
 * daylight-saving change is resolved by `disambiguation` (default 'compatible', as in Temporal).
 */
export function wallToEpoch(w: Wall, zone: string, disambiguation: Disambiguation = 'compatible'): number {
  // The Date constructor resolves skipped and repeated local times the 'compatible' way (ECMAScript spec);
  // verified against the generic path below in zones with 30-minute and midnight DST changes.
  if (zone === 'local' && w.y >= 100 && disambiguation === 'compatible') {
    return new Date(w.y, w.M, w.D, w.h, w.m, w.s, w.ms).getTime()
  }
  const local = wallToUtcMs(w)
  if (zone === 'UTC') return local
  const fixed = parseOffset(zone)
  if (fixed !== undefined) return local - offsetMs(fixed)

  const before = offsetAt(local - 86400000, zone)
  const after = offsetAt(local + 86400000, zone)
  const candidates = new Set([offsetAt(local, zone), before, after])
  const valid: number[] = []
  for (const off of candidates) {
    if (offsetAt(local - offsetMs(off), zone) === off) valid.push(off)
  }
  if (valid.length === 1) return local - offsetMs(valid[0])
  if (valid.length > 1) {
    // repeated time: a larger offset is the earlier instant
    if (disambiguation === 'reject') return NaN
    return local - offsetMs(disambiguation === 'later' ? Math.min(...valid) : Math.max(...valid))
  }
  // skipped time: read it with the offset from before the gap (moves forward) or after it (moves back)
  if (disambiguation === 'reject') return NaN
  return local - offsetMs(disambiguation === 'earlier' ? after : before)
}

/** Wall-clock fields of a UTC-ms value (instant + offset), without allocating a Date. */
export function wallOfMs(t: number): Wall & { dow: number } {
  const day = Math.floor(t / 86400000)
  let rem = t - day * 86400000
  const c = civilFromDays(day)
  const h = Math.floor(rem / 3600000)
  rem -= h * 3600000
  const m = Math.floor(rem / 60000)
  rem -= m * 60000
  const s = Math.floor(rem / 1000)
  return { y: c.y, M: c.M, D: c.D, h, m, s, ms: rem - s * 1000, dow: c.dow }
}

export function wallFromEpoch(ms: number, offset: number): Wall & { dow: number } {
  return wallOfMs(ms + offsetMs(offset))
}

/** The runtime's IANA zone, e.g. "Asia/Kolkata". */
export function guessZone(): string {
  return modernZoneName(new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
}
