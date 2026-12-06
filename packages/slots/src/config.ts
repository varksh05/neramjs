// Reads a config into the shape the engine uses, collecting every problem with its path.
// validateConfig() returns the problems; createSlotEngine() throws SlotConfigError if there are any.
// Wall times are minutes since midnight; dates are day numbers (days since 1970-01-01).

import { neram } from 'neramjs'
import type { SlotConfigIssue } from './types.ts'

export const DAY = 86_400_000
export const MINUTE = 60_000
/** English weekday names, as neramjs numbers them (0 = Sunday). The same config means the same days in any locale. */
export const DAY_NAMES = neram.localeData('en').weekdaysShort().map((name) => name.toLowerCase())
const WEEKDAYS: Record<string, number> = Object.fromEntries(DAY_NAMES.map((name, day) => [name, day]))

export interface Window {
  readonly start: number
  readonly end: number
  readonly duration: number
  readonly step: number
  readonly label: string | null
  /** Bookings a slot holds. With `types`, the sum of the types' counts. */
  readonly capacity: number
  /** Places per ticket type, or null for one count. */
  readonly types: Readonly<Record<string, number>> | null
  /** A session's id, for slots from `sessions`. */
  readonly session?: string | null
  /** When booking opens, as given in the config (read in tz by the engine). Undefined: always on sale. */
  readonly salesOpen?: unknown
}

/** A session from the config, before its start is read in the config's zone. */
export interface SessionSpec {
  start: unknown
  duration: number
  label: string | null
  id: string | null
  capacity: number
  types: Readonly<Record<string, number>> | null
  salesOpen?: unknown
  path: string
}
export const NO_WINDOWS: readonly Window[] = Object.freeze([])

export interface Defaults {
  duration?: unknown
  gap?: unknown
  step?: unknown
  capacity?: unknown
  salesOpen?: unknown
}

export interface Schedule {
  /** Windows per weekday, breaks already cut out. */
  weekly: (readonly Window[])[]
  /** Breaks per weekday, as [start, end] minutes. */
  dayBreaks: [number, number][][]
  defaults: Defaults
}

export interface PeriodRun {
  from: number
  until: number
  label: string | null
  /** Where the period is in the config, such as `periods[1]`. */
  path: string
  schedule: Schedule
}

export interface Compiled {
  tz: string
  noticeMinutes: number
  advanceMinutes: number
  base: Schedule
  runs: PeriodRun[]
  special: Map<number, readonly Window[]>
  blocked: [unknown, unknown][]
  sessions: SessionSpec[]
  /** Every salesOpen given, with its path, for the engine to read in tz. */
  sales: [unknown, string][]
  /** Repeat rules, in config order: a later rule wins on a day two rules hit. */
  recurring: RecurringRule[]
}

/** What `rrule` from @neramjs/recur gives back, as far as slots uses it. */
export type RRuleFn = (rule: string, defaults: { dtstart: string; tz: string }) => {
  between(from: number, to: number, options: { as: 'epoch' }): number[]
}

/** A repeat rule from `recurring`, ready to use. */
export interface RecurringRule {
  label: string | null
  /** The days (day numbers) in [from, to) that the rule hits. */
  days(from: number, to: number): number[]
  /** The day's windows when the rule hits: its own hours, none (closed), or the usual windows with breaks cut out. */
  apply(usual: readonly Window[], s: Schedule, weekday: number): readonly Window[]
  /** Its windows on a plain day, to find out once whether any run past midnight or count places. */
  sample: readonly Window[]
  /** The rule as given, for the normalised config. */
  json: Record<string, unknown>
}

/** salesOpen values met while compiling, with their paths. compile() is synchronous, so one list will do. */
let sales: [unknown, string][] = []

/** The problems found so far. Parsers record a problem and return undefined, so reading carries on. */
export class Issues {
  list: SlotConfigIssue[] = []
  private readonly seen = new Set<string>()
  add(path: string, message: string): undefined {
    const p = path || '(config)'
    // One window under 'daily' is read once per weekday: report each problem once.
    const key = `${p}\n${message}`
    if (!this.seen.has(key)) {
      this.seen.add(key)
      this.list.push({ path: p, message })
    }
    return undefined
  }
}

export const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x)
export const show = (x: unknown) => (typeof x === 'string' ? `"${x}"` : JSON.stringify(x) ?? String(x))
export const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key)

/** Levenshtein distance, for "did you mean" on misspelt keys. */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]
}

export function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], path: string, issues: Issues) {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue
    const close = allowed.map((a) => [a, distance(key.toLowerCase(), a.toLowerCase())] as const).sort((x, y) => x[1] - y[1])[0]
    const hint = close && close[1] <= Math.max(1, Math.floor(key.length / 3)) ? `: did you mean "${close[0]}"?` : `. Allowed: ${allowed.join(', ')}`
    issues.add(join(path, key), `unknown key${hint}`)
  }
}

const TOP_KEYS = ['tz', 'duration', 'gap', 'step', 'capacity', 'salesOpen', 'sessions', 'recurring', 'hours', 'breaks', 'holidays', 'dates', 'periods', 'blocked', 'minNotice', 'maxAdvance'] as const
const WINDOW_KEYS = ['time', 'from', 'to', 'duration', 'gap', 'step', 'capacity', 'salesOpen', 'label', 'breaks'] as const
const PERIOD_KEYS = ['from', 'until', 'label', 'hours', 'breaks', 'duration', 'gap', 'step', 'capacity', 'salesOpen'] as const
const RANGE_KEYS = ['start', 'end'] as const
const SESSION_KEYS = ['id', 'start', 'duration', 'label', 'capacity', 'salesOpen'] as const
const RECURRING_KEYS = ['rule', 'from', 'until', 'label', 'hours', 'closed', 'breaks'] as const

// ---------------------------------------------------------------------------
// Small values
// ---------------------------------------------------------------------------

function parseClock(text: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (!m) return undefined
  const h = +m[1], mi = +m[2]
  // Past 24:00 is the next morning, as in transit timetables: "26:00" is 02:00 the next day.
  if (h > 48 || mi > 59 || (h === 48 && mi !== 0)) return undefined
  return h * 60 + mi
}

/**
 * "09:00-13:00" -> [540, 780]. A range that ends before it starts ends the next day: "22:00-06:00" -> [1320, 1800],
 * so a window and its slots belong to the day it opens.
 */
export function parseRange(value: unknown, path: string, issues: Issues): [number, number] | undefined {
  const parts = typeof value === 'string' ? value.split('-') : []
  const start = parts.length === 2 ? parseClock(parts[0]) : undefined
  let end = parts.length === 2 ? parseClock(parts[1]) : undefined
  if (start === undefined || end === undefined) return issues.add(path, `must be a time range like "09:00-13:00", got ${show(value)}`)
  if (end === start) return issues.add(path, `${show(value)} starts and ends at the same time: for the whole day, write "00:00-24:00"`)
  if (end < start && end < 1440) end += 1440
  if (start >= 2880 || end < start || end - start > 1440) return issues.add(path, `${show(value)} is longer than 24 hours`)
  return [start, end]
}

/** A break as minutes of the day it applies to, and the same break after midnight, for windows that cross it. */
const bothSides = ([s, e]: [number, number]): [number, number][] => [[s, e], [s + 1440, e + 1440]]

/** "mon-fri", "sat,sun", "daily", "thu" -> weekday numbers (0 = Sunday) */
function parseDayKey(key: string, path: string, issues: Issues): number[] {
  const days: number[] = []
  for (const raw of key.split(',')) {
    const part = raw.trim().toLowerCase()
    if (part === 'daily') { days.push(0, 1, 2, 3, 4, 5, 6); continue }
    const [a, b, extra] = part.split('-')
    if (!(a in WEEKDAYS) || (b !== undefined && !(b in WEEKDAYS)) || extra !== undefined) {
      issues.add(path, `"${raw.trim()}" is not a day: use ${DAY_NAMES.join(', ')}, a range like "mon-fri", or "daily"`)
      continue
    }
    if (b === undefined) { days.push(WEEKDAYS[a]); continue }
    for (let d = WEEKDAYS[a]; ; d = (d + 1) % 7) {
      days.push(d)
      if (d === WEEKDAYS[b]) break
    }
  }
  return days
}

/** "2026-12-25" -> day number. Read strictly, so "2026-02-30" is a problem. */
export function parseDate(value: unknown, path: string, issues: Issues): number | undefined {
  const d = typeof value === 'string' ? neram.tz(value, 'UTC', { format: 'YYYY-MM-DD', strict: true }) : null
  if (!d?.isValid()) return issues.add(path, `must be a date like "2026-12-25", got ${show(value)}`)
  return d.valueOf() / DAY
}

/** Whole minutes from a number, an ISO duration ('PT2H'), a duration object ({ hours: 2 }) or a Duration. */
export function parseMinutes(value: unknown, path: string, issues: Issues, min = 0): number | undefined {
  let n = NaN
  if (typeof value === 'number') n = value
  else if (value !== null && (typeof value === 'string' || typeof value === 'object')) {
    try {
      n = neram.duration(value as never).asMinutes()
    } catch {
      n = NaN
    }
  }
  if (!Number.isInteger(n) || n < min) {
    return issues.add(path, `must be a whole number of minutes${min ? ` (at least ${min})` : ''}, an ISO duration like "PT30M", or { minutes: 30 }; got ${show(value)}`)
  }
  return n
}

/** How many bookings a slot holds: a whole number from 1, or places per ticket type ({ standing: 200, vip: 20 }). */
export interface ParsedCapacity {
  capacity: number
  types: Readonly<Record<string, number>> | null
}
const whole = (n: unknown, min: number): n is number => Number.isInteger(n) && (n as number) >= min

export function parseCapacity(value: unknown = 1, path: string, issues: Issues): ParsedCapacity | undefined {
  if (whole(value, 1)) return { capacity: value, types: null }
  if (!isObject(value)) return issues.add(path, `must be a whole number from 1, or places per type like { standard: 150, vip: 20 }; got ${show(value)}`)
  let total = 0
  for (const [type, n] of Object.entries(value)) {
    if (!whole(n, 0)) return issues.add(join(path, type), `must be a whole number from 0, got ${show(n)}`)
    total += n
  }
  if (!total) return issues.add(path, 'needs at least one type with places, such as { standard: 150 }')
  return { capacity: total, types: Object.freeze({ ...value }) as Record<string, number> }
}

// ---------------------------------------------------------------------------
// Windows and schedules
// ---------------------------------------------------------------------------

interface WindowSpecParsed extends ParsedCapacity {
  start: number
  end: number
  duration: number
  step: number
  label: string | null
  breaks: [number, number][]
  salesOpen?: unknown
  path: string
}

function parseWindow(item: unknown, defaults: Defaults, path: string, issues: Issues): WindowSpecParsed | undefined {
  const spec: Record<string, unknown> | undefined = typeof item === 'string' ? { time: item } : isObject(item) ? item : undefined
  if (!spec) return issues.add(path, `must be a time range like "09:00-13:00" or { time, duration, gap, label, breaks }, got ${show(item)}`)
  if (isObject(item)) unknownKeys(item, WINDOW_KEYS, path, issues)
  let range: [number, number] | undefined
  if (spec.time !== undefined) range = parseRange(spec.time, typeof item === 'string' ? path : join(path, 'time'), issues)
  else if (spec.from !== undefined || spec.to !== undefined) range = parseRange(`${spec.from}-${spec.to}`, path, issues)
  else return issues.add(path, 'needs a time, such as { time: "09:00-13:00" }')

  // A window that sets its own duration or gap gets its own grid.
  const own = spec.duration !== undefined || spec.gap !== undefined
  // Without a duration, slots are one step long: a config can set only the grid and give each query its own length.
  const durationValue = spec.duration ?? defaults.duration ?? spec.step ?? defaults.step
  if (durationValue === undefined) return issues.add(join(path, 'duration'), 'is required: set it (or step) on the window, or as duration at the top of the config')
  // A value inherited from the defaults was already checked where it's set, so only the window's own are reported here.
  const quiet = new Issues()
  const duration = parseMinutes(durationValue, join(path, 'duration'), spec.duration !== undefined ? issues : quiet, 1)
  const gap = parseMinutes(spec.gap ?? (own ? 0 : defaults.gap ?? 0), join(path, 'gap'), spec.gap !== undefined ? issues : quiet)
  if (duration === undefined || gap === undefined) return undefined
  const stepValue = spec.step ?? (own || defaults.step === undefined ? duration + gap : defaults.step)
  const step = parseMinutes(stepValue, join(path, 'step'), spec.step !== undefined ? issues : quiet, 1)
  if (step === undefined) return undefined
  const cap = parseCapacity(spec.capacity ?? defaults.capacity, join(path, 'capacity'), spec.capacity !== undefined ? issues : quiet)
  if (cap === undefined) return undefined

  if (spec.label !== undefined && typeof spec.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(spec.label)}`)
  const breaks: [number, number][] = []
  if (spec.breaks !== undefined) {
    if (!Array.isArray(spec.breaks)) issues.add(join(path, 'breaks'), 'must be a list like ["12:30-13:15"]')
    else spec.breaks.forEach((b, i) => { const r = parseRange(b, join(join(path, 'breaks'), i), issues); if (r) breaks.push(r) })
  }
  if (!range) return undefined
  if (spec.salesOpen !== undefined) sales.push([spec.salesOpen, join(path, 'salesOpen')])
  return {
    start: range[0], end: range[1], duration, step, label: typeof spec.label === 'string' ? spec.label : null, breaks, path, capacity: cap.capacity, types: cap.types,
    salesOpen: spec.salesOpen ?? defaults.salesOpen,
  }
}

/**
 * Cut breaks out of windows: 09:00-18:00 with a 13:00-14:00 break becomes 09:00-13:00 and 14:00-18:00.
 * A piece shorter than the window's slots is kept: a query with a shorter `duration` can still use it.
 */
function cutBreaks(specs: WindowSpecParsed[], dayBreaks: [number, number][], fits: Set<string>): Window[] {
  const out: Window[] = []
  for (const w of specs) {
    let pieces: [number, number][] = [[w.start, w.end]]
    for (const [bs, be] of [...dayBreaks, ...w.breaks].flatMap(bothSides)) {
      pieces = pieces.flatMap(([s, e]): [number, number][] => (be <= s || bs >= e ? [[s, e]] : [...(bs > s ? [[s, bs] as [number, number]] : []), ...(be < e ? [[be, e] as [number, number]] : [])]))
    }
    for (const [s, e] of pieces) {
      if (e - s >= w.duration) fits.add(w.path)
      out.push(Object.freeze({ start: s, end: e, duration: w.duration, step: w.step, label: w.label, capacity: w.capacity, types: w.types, ...(w.salesOpen !== undefined ? { salesOpen: w.salesOpen } : {}) }))
    }
  }
  return out
}

/** One day's windows: parsed, checked for overlap, breaks cut out. */
function buildDay(list: unknown, defaults: Defaults, dayBreaks: [number, number][], path: string, issues: Issues, fits: Set<string>, tried: Set<string>): readonly Window[] {
  if (!Array.isArray(list)) return issues.add(path, 'must be a list of windows like ["09:00-13:00"]') ?? NO_WINDOWS
  const specs: WindowSpecParsed[] = []
  list.forEach((item, i) => { const w = parseWindow(item, defaults, join(path, i), issues); if (w) specs.push(w) })
  specs.sort((x, y) => x.start - y.start)
  for (let i = 1; i < specs.length; i++) {
    if (specs[i].start < specs[i - 1].end) issues.add(specs[i].path, `overlaps ${specs[i - 1].path}`)
  }
  for (const w of specs) tried.add(w.path)
  const windows = cutBreaks(specs, dayBreaks, fits)
  return windows.length ? Object.freeze(windows) : NO_WINDOWS
}

/** Weekly hours, breaks and defaults: the top of the config, or one period. */
function buildSchedule(hours: unknown, breaks: unknown, defaults: Defaults, path: string, issues: Issues, checkBreaks: boolean): Schedule {
  const dayBreaks: [number, number][][] = Array.from({ length: 7 }, () => [])
  const breakRanges: { range: [number, number]; days: number[]; path: string }[] = []
  if (breaks !== undefined) {
    if (!isObject(breaks)) issues.add(join(path, 'breaks'), 'must be an object like { "mon-fri": ["13:00-14:00"] }')
    else {
      for (const [key, list] of Object.entries(breaks)) {
        const keyPath = join(join(path, 'breaks'), key)
        const days = parseDayKey(key, keyPath, issues)
        if (!Array.isArray(list)) { issues.add(keyPath, 'must be a list like ["13:00-14:00"]'); continue }
        list.forEach((b, i) => {
          const range = parseRange(b, join(keyPath, i), issues)
          if (!range) return
          for (const d of days) dayBreaks[d].push(range)
          breakRanges.push({ range, days, path: join(keyPath, i) })
        })
      }
    }
  }

  const weekly: (readonly Window[])[] = new Array(7).fill(NO_WINDOWS)
  const raw: [number, number][][] = Array.from({ length: 7 }, () => []) // windows before breaks, to check breaks against
  const fits = new Set<string>()
  const tried = new Set<string>()
  if (!isObject(hours)) issues.add(join(path, 'hours'), 'is required, such as { "mon-fri": ["09:00-17:00"] }')
  else {
    for (const [key, list] of Object.entries(hours)) {
      const keyPath = join(join(path, 'hours'), key)
      for (const d of parseDayKey(key, keyPath, issues)) {
        weekly[d] = buildDay(list, defaults, dayBreaks[d], keyPath, issues, fits, tried)
        raw[d] = Array.isArray(list) ? list.flatMap((item) => {
          const spec = typeof item === 'string' ? item : isObject(item) ? (item.time ?? `${item.from}-${item.to}`) : undefined
          const r = parseRange(spec, '', new Issues())
          return r ? [r] : []
        }) : []
      }
    }
  }
  for (const p of tried) if (!fits.has(p)) issues.add(p, 'never offers a slot: the slot is longer than the window, or than every part of it between breaks')
  if (checkBreaks) {
    for (const b of breakRanges) {
      const used = b.days.some((d) => raw[d].some(([s, e]) => bothSides(b.range).some(([bs, be]) => bs < e && be > s)))
      if (!used) issues.add(b.path, 'falls outside the opening hours on every day it covers, so it has no effect')
    }
  }
  return { weekly, dayBreaks, defaults }
}

/** Slot defaults at the top of the config or a period. */
function checkDefaults(d: Defaults, path: string, issues: Issues) {
  if (d.duration !== undefined) parseMinutes(d.duration, join(path, 'duration'), issues, 1)
  if (d.gap !== undefined) parseMinutes(d.gap, join(path, 'gap'), issues)
  if (d.step !== undefined) parseMinutes(d.step, join(path, 'step'), issues, 1)
  if (d.capacity !== undefined) parseCapacity(d.capacity, join(path, 'capacity'), issues)
}

// ---------------------------------------------------------------------------
// The whole config
// ---------------------------------------------------------------------------

export function compile(config: unknown, issues: Issues, rrule?: RRuleFn): Compiled | undefined {
  if (!isObject(config)) return issues.add('', `must be an object with tz and hours, got ${show(config)}`)
  unknownKeys(config, TOP_KEYS, '', issues)

  let tz = ''
  if (typeof config.tz !== 'string' || !config.tz) issues.add('tz', 'is required: name the zone the opening hours are in, such as "Asia/Kolkata"')
  else {
    try {
      neram(0, { zone: config.tz })
      tz = config.tz
    } catch {
      issues.add('tz', `"${config.tz}" is not a time zone this runtime knows`)
    }
  }

  sales = []
  if (config.salesOpen !== undefined) sales.push([config.salesOpen, 'salesOpen'])
  const defaults: Defaults = { duration: config.duration, gap: config.gap, step: config.step, capacity: config.capacity, salesOpen: config.salesOpen }
  checkDefaults(defaults, '', issues)
  const notice = config.minNotice === undefined ? 0 : parseMinutes(config.minNotice, 'minNotice', issues) ?? 0
  const advance = config.maxAdvance == null ? Infinity : parseMinutes(config.maxAdvance, 'maxAdvance', issues) ?? Infinity
  if (advance < notice) issues.add('maxAdvance', `(${advance} min) is shorter than minNotice (${notice} min), so nothing could ever be booked`)

  // With sessions, weekly hours are optional: a cinema or a seminar may have only sessions. So with recurring rules.
  const hours = config.hours === undefined && (Array.isArray(config.sessions) || Array.isArray(config.recurring)) ? {} : config.hours
  // A break may be there only for days a recurring rule opens, so unused breaks aren't reported with rules.
  const rules = Array.isArray(config.recurring) && config.recurring.length > 0
  const base = buildSchedule(hours, config.breaks, defaults, '', issues, !rules)

  // Periods: flattened into runs of days that don't overlap. The later-starting period wins (then the later-listed one).
  const periods: { from: number; until: number; index: number; label: string | null; schedule: Schedule; path: string }[] = []
  if (config.periods !== undefined && !Array.isArray(config.periods)) issues.add('periods', 'must be a list like [{ from: "2027-04-01", until: "2027-06-30", hours: { ... } }]')
  else {
    const seen = new Map<number, string>()
    ;((config.periods ?? []) as unknown[]).forEach((p: unknown, i: number) => {
      const path = join('periods', i)
      if (!isObject(p)) return issues.add(path, 'must be { from, until?, hours, breaks?, label? }')
      unknownKeys(p, PERIOD_KEYS, path, issues)
      const from = p.from === undefined ? issues.add(join(path, 'from'), 'is required, such as "2027-04-01"') : parseDate(p.from, join(path, 'from'), issues)
      const until = p.until == null ? Infinity : parseDate(p.until, join(path, 'until'), issues)
      if (p.label !== undefined && typeof p.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(p.label)}`)
      // A period that sets its own duration, gap or step gets its own grid, as a window does.
      const own = p.duration !== undefined || p.gap !== undefined || p.step !== undefined
      const capacity = p.capacity ?? defaults.capacity, salesOpen = p.salesOpen ?? defaults.salesOpen
      if (p.salesOpen !== undefined) sales.push([p.salesOpen, join(path, 'salesOpen')])
      const periodDefaults: Defaults = own ? { duration: p.duration ?? defaults.duration, gap: p.gap, step: p.step, capacity, salesOpen } : { ...defaults, capacity, salesOpen }
      if (own) checkDefaults({ duration: p.duration, gap: p.gap, step: p.step }, path, issues)
      if (p.capacity !== undefined) parseCapacity(p.capacity, join(path, 'capacity'), issues)
      // Without its own breaks a period keeps the config's; `breaks: {}` removes them.
      const ownBreaks = p.breaks !== undefined
      const schedule = buildSchedule(p.hours, ownBreaks ? p.breaks : config.breaks, periodDefaults, path, issues, ownBreaks && !rules)
      if (from === undefined || until === undefined) return
      if (until < from) return issues.add(join(path, 'until'), `is before from (${show(p.from)})`)
      if (seen.has(from)) issues.add(join(path, 'from'), `starts on the same day as ${seen.get(from)}, so only the one listed later is used`)
      seen.set(from, path)
      periods.push({ from, until: until + 1, index: i, label: typeof p.label === 'string' ? p.label : null, schedule, path })
    })
  }
  const bounds = [...new Set(periods.flatMap((p) => [p.from, p.until]))].filter(Number.isFinite).sort((a, b) => a - b)
  const runs: (PeriodRun & { period: (typeof periods)[number] })[] = []
  for (let i = 0; i < bounds.length; i++) {
    const from = bounds[i], until = i + 1 < bounds.length ? bounds[i + 1] : Infinity
    let winner: (typeof periods)[number] | null = null
    for (const p of periods) {
      if (p.from <= from && from < p.until && (!winner || p.from > winner.from || (p.from === winner.from && p.index > winner.index))) winner = p
    }
    if (!winner) continue
    const last = runs[runs.length - 1]
    if (last && last.period === winner && last.until === from) last.until = until
    else runs.push({ from, until, label: winner.label, schedule: winner.schedule, path: winner.path, period: winner })
  }
  // A period can only lose its first day to one starting the same day, which is reported above, so none is hidden silently.
  const scheduleOn = (day: number) => runs.find((r) => r.from <= day && day < r.until)?.schedule ?? base

  // Special dates take their breaks and slot defaults from the hours in force that day.
  const special = new Map<number, readonly Window[]>()
  if (config.dates !== undefined && !isObject(config.dates)) issues.add('dates', 'must be an object like { "2026-12-24": ["09:00-12:00"] }')
  else {
    for (const [date, list] of Object.entries(config.dates ?? {})) {
      const path = join('dates', date)
      const day = parseDate(date, path, issues)
      if (day === undefined) continue
      const s = scheduleOn(day)
      const fits = new Set<string>(), tried = new Set<string>()
      special.set(day, buildDay(list, s.defaults, s.dayBreaks[neram.utc(day * DAY).day()], path, issues, fits, tried))
      for (const p of tried) if (!fits.has(p)) issues.add(p, 'never offers a slot: the slot is longer than the window, or than every part of it between breaks')
    }
  }
  if (config.holidays !== undefined && !Array.isArray(config.holidays)) issues.add('holidays', 'must be a list of dates like ["2026-12-25"]')
  else {
    ;((config.holidays ?? []) as unknown[]).forEach((date: unknown, i: number) => {
      const day = parseDate(date, join('holidays', i), issues)
      if (day === undefined) return
      if (special.has(day) && special.get(day)!.length) issues.add(join('dates', String(date)), `is also a holiday (holidays[${i}]), so it stays closed: remove one of them`)
      special.set(day, NO_WINDOWS)
    })
  }

  const blocked: [unknown, unknown][] = []
  if (config.blocked !== undefined && !Array.isArray(config.blocked)) issues.add('blocked', 'must be a list like [{ start: "2026-12-09T15:00", end: "2026-12-09T16:00" }]')
  else {
    ;((config.blocked ?? []) as unknown[]).forEach((b: unknown, i: number) => {
      const path = join('blocked', i)
      if (Array.isArray(b) && b.length === 2) blocked.push([b[0], b[1]])
      else if (isObject(b)) { unknownKeys(b, RANGE_KEYS, path, issues); blocked.push([b.start, b.end]) }
      else issues.add(path, 'must be { start, end } or [start, end]')
    })
  }

  // Sessions: one slot each, at a set time. Their start is read in tz by the engine, as blocked ranges are.
  const sessions: SessionSpec[] = []
  if (config.sessions !== undefined && !Array.isArray(config.sessions)) issues.add('sessions', 'must be a list like [{ start: "2027-04-09T19:15", duration: 165 }]')
  else {
    const ids = new Map<string, string>()
    ;((config.sessions ?? []) as unknown[]).forEach((x: unknown, i: number) => {
      const path = join('sessions', i)
      if (!isObject(x)) return issues.add(path, `must be { start, duration, label?, id?, capacity? }, got ${show(x)}`)
      unknownKeys(x, SESSION_KEYS, path, issues)
      if (x.start === undefined) issues.add(join(path, 'start'), 'is required, such as "2027-04-09T19:15"')
      const own = x.duration !== undefined
      const value = x.duration ?? config.duration ?? config.step
      const duration = value === undefined
        ? issues.add(join(path, 'duration'), 'is required: set it on the session, or as duration at the top of the config')
        : parseMinutes(value, join(path, 'duration'), own ? issues : new Issues(), 1)
      if (x.label !== undefined && typeof x.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(x.label)}`)
      let id: string | null = null
      if (x.id !== undefined) {
        if (typeof x.id !== 'string' || !x.id) issues.add(join(path, 'id'), `must be a non-empty string, got ${show(x.id)}`)
        else if (ids.has(x.id)) issues.add(join(path, 'id'), `"${x.id}" is also the id of ${ids.get(x.id)}`)
        else { id = x.id; ids.set(id, path) }
      }
      const cap = parseCapacity(x.capacity ?? config.capacity, join(path, 'capacity'), x.capacity !== undefined ? issues : new Issues())
      if (x.salesOpen !== undefined) sales.push([x.salesOpen, join(path, 'salesOpen')])
      if (x.start === undefined || duration === undefined || !cap) return
      sessions.push({
        start: x.start, duration, label: typeof x.label === 'string' ? x.label : null, id, capacity: cap.capacity, types: cap.types,
        salesOpen: x.salesOpen ?? config.salesOpen, path,
      })
    })
  }

  return {
    tz,
    noticeMinutes: notice,
    advanceMinutes: advance,
    base,
    runs: runs.map(({ from, until, label, schedule, path }) => ({ from, until, label, schedule, path })),
    special,
    blocked,
    sessions,
    sales,
    recurring: compileRecurring(config.recurring, base, issues, rrule),
  }
}

/** Cut ranges out of windows, as breaks: for a rule's `breaks`. */
function cutWindows(windows: readonly Window[], ranges: [number, number][]): readonly Window[] {
  let out = windows as Window[]
  for (const [bs, be] of ranges.flatMap(bothSides)) {
    out = out.flatMap((w) => (be <= w.start || bs >= w.end ? [w] : [
      ...(bs > w.start ? [Object.freeze({ ...w, end: bs })] : []), ...(be < w.end ? [Object.freeze({ ...w, start: be })] : []),
    ]))
  }
  return out.length ? Object.freeze(out) : NO_WINDOWS
}

/**
 * `recurring`: repeat rules from @neramjs/recur, each giving a day its own hours, closing it, or adding breaks.
 * Rules are read as all-day dates in UTC from `from`, so a rule hits whole calendar days.
 */
function compileRecurring(list: unknown, base: Schedule, issues: Issues, rrule?: RRuleFn): RecurringRule[] {
  const out: RecurringRule[] = []
  if (list === undefined) return out
  if (!Array.isArray(list)) return issues.add('recurring', 'must be a list like [{ rule: "FREQ=WEEKLY;BYDAY=SA", from: "2027-01-02", hours: ["10:00-14:00"] }]') ?? out
  if (!rrule && list.length) issues.add('recurring', 'needs rrule from @neramjs/recur: createSlotEngine(config, { rrule })')
  list.forEach((x: unknown, i: number) => {
    const path = join('recurring', i)
    if (!isObject(x)) return issues.add(path, `must be { rule, from, hours | closed | breaks }, got ${show(x)}`)
    unknownKeys(x, RECURRING_KEYS, path, issues)
    if (typeof x.rule !== 'string' || !x.rule) issues.add(join(path, 'rule'), `must be a repeat rule like "FREQ=WEEKLY;BYDAY=SA", got ${show(x.rule)}`)
    const from = x.from === undefined ? issues.add(join(path, 'from'), 'is required: the first day the rule can hit, such as "2027-01-02"') : parseDate(x.from, join(path, 'from'), issues)
    const until = x.until == null ? Infinity : parseDate(x.until, join(path, 'until'), issues)
    if (x.label !== undefined && typeof x.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(x.label)}`)
    const kinds = [x.hours !== undefined, x.closed === true, x.breaks !== undefined].filter(Boolean).length
    if (x.closed !== undefined && x.closed !== true) issues.add(join(path, 'closed'), `must be true, got ${show(x.closed)}`)
    if (kinds !== 1) issues.add(path, 'needs one of hours, closed: true or breaks')
    let apply: RecurringRule['apply'] = () => NO_WINDOWS
    let sample: readonly Window[] = NO_WINDOWS
    if (x.hours !== undefined) {
      const quiet = new Issues(), fits = new Set<string>(), tried = new Set<string>()
      sample = buildDay(x.hours, base.defaults, [], join(path, 'hours'), issues, fits, tried)
      for (const p of tried) if (!fits.has(p)) issues.add(p, 'never offers a slot: the slot is longer than the window, or than every part of it between breaks')
      const built = new WeakMap<Schedule, (readonly Window[])[]>()
      // Slot settings from the top of the config; breaks from the day's schedule, as for `dates`.
      apply = (_usual, s, weekday) => {
        let week = built.get(s)
        if (!week) built.set(s, (week = []))
        return (week[weekday] ??= buildDay(x.hours, base.defaults, s.dayBreaks[weekday], path, quiet, new Set(), new Set()))
      }
    } else if (x.breaks !== undefined) {
      const ranges: [number, number][] = []
      if (!Array.isArray(x.breaks)) issues.add(join(path, 'breaks'), 'must be a list like ["12:00-13:00"]')
      else x.breaks.forEach((b, k) => { const range = parseRange(b, join(join(path, 'breaks'), k), issues); if (range) ranges.push(range) })
      apply = (usual) => cutWindows(usual, ranges)
    }
    let hits: RecurringRule['days'] = () => []
    if (rrule && typeof x.rule === 'string' && x.rule && from !== undefined && until !== undefined) {
      try {
        const rule = rrule(x.rule, { dtstart: neram.utc(from * DAY).format('YYYY-MM-DD'), tz: 'UTC' })
        hits = (a, b) => rule.between(a * DAY, b * DAY, { as: 'epoch' }).map((ms) => Math.floor(ms / DAY)).filter((d) => d >= a && d < b && d <= until)
        hits(from, from + 1) // a rule that can't be expanded says so here
      } catch (e) {
        issues.add(join(path, 'rule'), `${show(x.rule)} isn't a repeat rule @neramjs/recur can read: ${(e as Error).message}`)
      }
    }
    out.push({ label: typeof x.label === 'string' ? x.label : null, days: hits, apply, sample, json: JSON.parse(JSON.stringify(x)) })
  })
  return out
}
