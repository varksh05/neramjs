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
}
export const NO_WINDOWS: readonly Window[] = Object.freeze([])

export interface Defaults {
  duration?: unknown
  gap?: unknown
  step?: unknown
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
}

/** The problems found so far. Parsers record a problem and return undefined, so reading carries on. */
export class Issues {
  list: SlotConfigIssue[] = []
  add(path: string, message: string): undefined {
    this.list.push({ path: path || '(config)', message })
    return undefined
  }
}

const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x)
const show = (x: unknown) => (typeof x === 'string' ? `"${x}"` : JSON.stringify(x) ?? String(x))
const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key)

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

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], path: string, issues: Issues) {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue
    const close = allowed.map((a) => [a, distance(key.toLowerCase(), a.toLowerCase())] as const).sort((x, y) => x[1] - y[1])[0]
    const hint = close && close[1] <= Math.max(1, Math.floor(key.length / 3)) ? `: did you mean "${close[0]}"?` : `. Allowed: ${allowed.join(', ')}`
    issues.add(join(path, key), `unknown key${hint}`)
  }
}

const TOP_KEYS = ['tz', 'duration', 'gap', 'step', 'hours', 'breaks', 'holidays', 'dates', 'periods', 'blocked', 'minNotice', 'maxAdvance'] as const
const WINDOW_KEYS = ['time', 'from', 'to', 'duration', 'gap', 'step', 'label', 'breaks'] as const
const PERIOD_KEYS = ['from', 'until', 'label', 'hours', 'breaks', 'duration', 'gap', 'step'] as const
const RANGE_KEYS = ['start', 'end'] as const

// ---------------------------------------------------------------------------
// Small values
// ---------------------------------------------------------------------------

function parseClock(text: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (!m) return undefined
  const h = +m[1], mi = +m[2]
  if (h > 24 || mi > 59 || (h === 24 && mi !== 0)) return undefined
  return h * 60 + mi
}

/** "09:00-13:00" -> [540, 780] */
export function parseRange(value: unknown, path: string, issues: Issues): [number, number] | undefined {
  const parts = typeof value === 'string' ? value.split('-') : []
  const start = parts.length === 2 ? parseClock(parts[0]) : undefined
  const end = parts.length === 2 ? parseClock(parts[1]) : undefined
  if (start === undefined || end === undefined) return issues.add(path, `must be a time range like "09:00-13:00", got ${show(value)}`)
  if (end <= start) return issues.add(path, `${show(value)} must end after it starts (windows can't cross midnight yet)`)
  return [start, end]
}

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
function parseMinutes(value: unknown, path: string, issues: Issues, min = 0): number | undefined {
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

// ---------------------------------------------------------------------------
// Windows and schedules
// ---------------------------------------------------------------------------

interface WindowSpecParsed {
  start: number
  end: number
  duration: number
  step: number
  label: string | null
  breaks: [number, number][]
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
  const durationValue = spec.duration ?? defaults.duration
  if (durationValue === undefined) return issues.add(join(path, 'duration'), 'is required: set it on the window, or as duration at the top of the config')
  // A value inherited from the defaults was already checked where it's set, so only the window's own are reported here.
  const quiet = new Issues()
  const duration = parseMinutes(durationValue, join(path, 'duration'), spec.duration !== undefined ? issues : quiet, 1)
  const gap = parseMinutes(spec.gap ?? (own ? 0 : defaults.gap ?? 0), join(path, 'gap'), spec.gap !== undefined ? issues : quiet)
  if (duration === undefined || gap === undefined) return undefined
  const stepValue = spec.step ?? (own || defaults.step === undefined ? duration + gap : defaults.step)
  const step = parseMinutes(stepValue, join(path, 'step'), spec.step !== undefined ? issues : quiet, 1)
  if (step === undefined) return undefined
  if (step < duration && (own || spec.step !== undefined)) issues.add(spec.step !== undefined ? join(path, 'step') : path, `step (${step} min) is shorter than duration (${duration} min), so slots would overlap`)

  if (spec.label !== undefined && typeof spec.label !== 'string') issues.add(join(path, 'label'), `must be a string, got ${show(spec.label)}`)
  const breaks: [number, number][] = []
  if (spec.breaks !== undefined) {
    if (!Array.isArray(spec.breaks)) issues.add(join(path, 'breaks'), 'must be a list like ["12:30-13:15"]')
    else spec.breaks.forEach((b, i) => { const r = parseRange(b, join(join(path, 'breaks'), i), issues); if (r) breaks.push(r) })
  }
  if (!range) return undefined
  return { start: range[0], end: range[1], duration, step, label: typeof spec.label === 'string' ? spec.label : null, breaks, path }
}

/**
 * Cut breaks out of windows: 09:00-18:00 with a 13:00-14:00 break becomes 09:00-13:00 and 14:00-18:00.
 * A piece too short for one slot is dropped: it could never be booked.
 */
function cutBreaks(specs: WindowSpecParsed[], dayBreaks: [number, number][], fits: Set<string>): Window[] {
  const out: Window[] = []
  for (const w of specs) {
    let pieces: [number, number][] = [[w.start, w.end]]
    for (const [bs, be] of [...dayBreaks, ...w.breaks]) {
      pieces = pieces.flatMap(([s, e]): [number, number][] => (be <= s || bs >= e ? [[s, e]] : [...(bs > s ? [[s, bs] as [number, number]] : []), ...(be < e ? [[be, e] as [number, number]] : [])]))
    }
    for (const [s, e] of pieces) {
      if (e - s < w.duration) continue
      fits.add(w.path)
      out.push(Object.freeze({ start: s, end: e, duration: w.duration, step: w.step, label: w.label }))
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
      const used = b.days.some((d) => raw[d].some(([s, e]) => b.range[0] < e && b.range[1] > s))
      if (!used) issues.add(b.path, 'falls outside the opening hours on every day it covers, so it has no effect')
    }
  }
  return { weekly, dayBreaks, defaults }
}

/** Slot defaults at the top of the config or a period. */
function checkDefaults(d: Defaults, path: string, issues: Issues) {
  const duration = d.duration === undefined ? undefined : parseMinutes(d.duration, join(path, 'duration'), issues, 1)
  if (d.gap !== undefined) parseMinutes(d.gap, join(path, 'gap'), issues)
  const step = d.step === undefined ? undefined : parseMinutes(d.step, join(path, 'step'), issues, 1)
  if (duration !== undefined && step !== undefined && step < duration) issues.add(join(path, 'step'), `(${step} min) is shorter than duration (${duration} min), so slots would overlap`)
}

// ---------------------------------------------------------------------------
// The whole config
// ---------------------------------------------------------------------------

export function compile(config: unknown, issues: Issues): Compiled | undefined {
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

  const defaults: Defaults = { duration: config.duration, gap: config.gap, step: config.step }
  checkDefaults(defaults, '', issues)
  const notice = config.minNotice === undefined ? 0 : parseMinutes(config.minNotice, 'minNotice', issues) ?? 0
  const advance = config.maxAdvance == null ? Infinity : parseMinutes(config.maxAdvance, 'maxAdvance', issues) ?? Infinity
  if (advance < notice) issues.add('maxAdvance', `(${advance} min) is shorter than minNotice (${notice} min), so nothing could ever be booked`)

  const base = buildSchedule(config.hours, config.breaks, defaults, '', issues, true)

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
      const periodDefaults: Defaults = own ? { duration: p.duration ?? defaults.duration, gap: p.gap, step: p.step } : defaults
      if (own) checkDefaults({ duration: p.duration, gap: p.gap, step: p.step }, path, issues)
      // Without its own breaks a period keeps the config's; `breaks: {}` removes them.
      const ownBreaks = p.breaks !== undefined
      const schedule = buildSchedule(p.hours, ownBreaks ? p.breaks : config.breaks, periodDefaults, path, issues, ownBreaks)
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
    else runs.push({ from, until, label: winner.label, schedule: winner.schedule, period: winner })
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

  return {
    tz,
    noticeMinutes: notice,
    advanceMinutes: advance,
    base,
    runs: runs.map(({ from, until, label, schedule }) => ({ from, until, label, schedule })),
    special,
    blocked,
  }
}
