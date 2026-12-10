/**
 * @neramjs/ical: read and write iCalendar (.ics) files, built on neramjs and @neramjs/recur.
 *
 * ```js
 * import { parseICS, toICS, expand } from '@neramjs/ical'
 *
 * const cal = parseICS(text)                       // events with neramjs dates and recur rules
 * expand(cal, '2026-12-01', '2027-01-01')          // every occurrence in December
 * toICS([{ summary: 'Standup', start: '2026-12-07 09:00', zone: 'Asia/Kolkata', duration: 'PT15M' }])
 * ```
 */
import { duration, neram, type DurationInput, type Neram, type NeramInput } from 'neramjs'
import { rrule, type RRule, type RRuleOptions, type RRuleOverride } from '@neramjs/recur'
import { transitions } from '@neramjs/calendar'
import { escapeText, param, parseLine, splitList, unescapeText, unfold, writeLine, type ICalProperty } from './text.ts'
import { parseOffset, resolveTzid, type VTimezoneInfo } from './zones.ts'

export type { ICalProperty } from './text.ts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ICalPerson {
  /** From "mailto:…". */
  email?: string
  /** CN */
  name?: string
  /** ROLE: "REQ-PARTICIPANT", "OPT-PARTICIPANT", "CHAIR"… */
  role?: string
  /** PARTSTAT: "ACCEPTED", "DECLINED", "TENTATIVE", "NEEDS-ACTION"… */
  status?: string
  rsvp?: boolean
}

/** A VEVENT, with neramjs dates. */
export interface ICalEvent {
  uid: string
  start: Neram
  /** Exclusive. For all-day events, the day after the last day. */
  end: Neram
  /** Date-only (VALUE=DATE) event. */
  allDay: boolean
  /** The IANA zone the event is in ("UTC" for times ending in Z). */
  zone: string
  /** A local time with no zone in the file, read in the calendar's or the parse option's zone. */
  floating: boolean
  summary?: string
  description?: string
  location?: string
  url?: string
  /** "TENTATIVE", "CONFIRMED" or "CANCELLED". */
  status?: string
  /** "OPAQUE" (busy) or "TRANSPARENT" (free). */
  transparency?: string
  sequence?: number
  created?: Neram
  lastModified?: Neram
  stamp?: Neram
  organizer?: ICalPerson
  attendees: ICalPerson[]
  categories: string[]
  /** The repeat rule, with EXDATE, RDATE and moved occurrences, as an @neramjs/recur RRule. */
  rrule?: RRule
  /** On a changed occurrence of a repeating event: the start it replaces. */
  recurrenceId?: Neram
  /** Changed or cancelled occurrences (VEVENTs with this UID and a RECURRENCE-ID). */
  exceptions: ICalEvent[]
  /** Properties this package doesn't read, such as X-… extensions. toICS() writes them back. */
  properties: ICalProperty[]
}

export interface ICalendar {
  prodId?: string
  version?: string
  method?: string
  /** X-WR-CALNAME */
  name?: string
  /** X-WR-CALDESC */
  description?: string
  /** X-WR-TIMEZONE, as an IANA zone. */
  zone?: string
  events: ICalEvent[]
  /** Calendar properties this package doesn't read. */
  properties: ICalProperty[]
  /** What was skipped or guessed, one sentence each. */
  warnings: string[]
}

export interface ParseOptions {
  /** Zone for floating times and all-day dates. Default: the file's X-WR-TIMEZONE, then neram's default zone. */
  zone?: string
}

/** What toICS() accepts for an event. Every ICalEvent from parseICS() is one. */
export interface ICalEventInput {
  /** Default: made from the start and summary. */
  uid?: string
  start: NeramInput
  end?: NeramInput
  /** Instead of end. */
  duration?: DurationInput
  allDay?: boolean
  /** Default: the start's zone if it is a Neram, otherwise neram's default zone. */
  zone?: string
  /** Write local times with no zone. */
  floating?: boolean
  summary?: string
  description?: string
  location?: string
  url?: string
  status?: string
  transparency?: string
  sequence?: number
  created?: NeramInput
  lastModified?: NeramInput
  stamp?: NeramInput
  organizer?: ICalPerson
  attendees?: ICalPerson[]
  categories?: string[]
  /** An RRule, RRULE text ("FREQ=WEEKLY;BYDAY=MO") or rrule() options. */
  rrule?: RRule | string | RRuleOptions
  recurrenceId?: NeramInput
  exceptions?: ICalEventInput[]
  properties?: ICalProperty[]
}

export interface ICalendarInput {
  events: ICalEventInput[]
  prodId?: string
  method?: string
  name?: string
  description?: string
  zone?: string
  properties?: ICalProperty[]
}

export interface ToICSOptions {
  /** Default "-//neramjs//@neramjs/ical//EN". */
  prodId?: string
  /** Calendar name (X-WR-CALNAME). */
  name?: string
  method?: string
  /**
   * Add a VTIMEZONE block for every zone used. Many apps need none for IANA names, but RFC 5545 asks for them,
   * and Outlook prefers them. Default false.
   */
  vtimezone?: boolean
  /** DTSTAMP for events that have none. Default: now. */
  now?: NeramInput
}

export interface Occurrence {
  start: Neram
  end: Neram
  /** The event, or the changed occurrence's own VEVENT. */
  event: ICalEvent
  /** For repeating events: the occurrence's original start, its RECURRENCE-ID. */
  recurrenceId?: Neram
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

interface Node {
  name: string
  props: ICalProperty[]
  children: Node[]
}

function tree(text: string, warnings: string[]): Node[] {
  const root: Node = { name: '', props: [], children: [] }
  const stack = [root]
  let bad = 0
  for (const line of unfold(text)) {
    const p = parseLine(line)
    if (!p) { bad++; continue }
    const top = stack[stack.length - 1]
    if (p.name === 'BEGIN') {
      const node: Node = { name: p.value.trim().toUpperCase(), props: [], children: [] }
      top.children.push(node)
      stack.push(node)
    } else if (p.name === 'END') {
      const name = p.value.trim().toUpperCase()
      const at = stack.map((n) => n.name).lastIndexOf(name)
      if (at > 0) stack.length = at
      else warnings.push(`END:${name} without a matching BEGIN was ignored`)
    } else {
      top.props.push(p)
    }
  }
  if (stack.length > 1) warnings.push(`${stack.slice(1).map((n) => n.name).join(', ')} not closed with END`)
  if (bad) warnings.push(`${bad} line${bad === 1 ? '' : 's'} that are not iCalendar content lines were skipped`)
  return root.children
}

const DATE_RE = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/

interface Ctx {
  zone: string
  vtz: Map<string, VTimezoneInfo>
  cache: Map<string, string | null>
  warnings: string[]
}

function zoneFor(tzid: string, ctx: Ctx, year: number): string | undefined {
  if (ctx.cache.has(tzid)) return ctx.cache.get(tzid) ?? undefined
  const r = resolveTzid(tzid, ctx.vtz.get(tzid), year)
  if (!r) ctx.warnings.push(`unknown time zone "${tzid}"; its times were read in ${ctx.zone}`)
  else if (r.guessed) ctx.warnings.push(`time zone "${tzid}" is not an IANA or Windows name; read as ${r.zone}, which has the same offsets`)
  ctx.cache.set(tzid, r?.zone ?? null)
  return r?.zone
}

interface DateValue {
  value: Neram
  dateOnly: boolean
  floating: boolean
}

function readDate(raw: string, p: ICalProperty, ctx: Ctx): DateValue | undefined {
  const m = DATE_RE.exec(raw.trim())
  if (!m) return undefined
  const dateOnly = !m[4] || param(p, 'VALUE')?.toUpperCase() === 'DATE'
  const iso = `${m[1]}-${m[2]}-${m[3]}${m[4] && !dateOnly ? `T${m[4]}:${m[5]}:${m[6]}` : ''}`
  let value: Neram
  let floating = false
  if (dateOnly) value = neram(iso.slice(0, 10), { zone: ctx.zone })
  else if (m[7]) value = neram(`${iso}Z`, { zone: 'UTC' })
  else {
    const tzid = param(p, 'TZID')
    const zone = tzid === undefined ? undefined : zoneFor(tzid, ctx, Number(m[1]))
    floating = tzid === undefined
    value = neram(iso, { zone: zone ?? ctx.zone })
  }
  return value.isValid() ? { value, dateOnly, floating } : undefined
}

function person(p: ICalProperty): ICalPerson {
  const out: ICalPerson = {}
  const v = p.value.trim()
  if (/^mailto:/i.test(v)) out.email = v.slice(7)
  else if (v) out.email = v
  const cn = param(p, 'CN')
  if (cn !== undefined) out.name = cn
  const role = param(p, 'ROLE')
  if (role !== undefined) out.role = role.toUpperCase()
  const st = param(p, 'PARTSTAT')
  if (st !== undefined) out.status = st.toUpperCase()
  const rsvp = param(p, 'RSVP')
  if (rsvp !== undefined) out.rsvp = rsvp.toUpperCase() === 'TRUE'
  return out
}

const KNOWN = new Set([
  'UID', 'DTSTART', 'DTEND', 'DURATION', 'SUMMARY', 'DESCRIPTION', 'LOCATION', 'URL', 'STATUS', 'TRANSP', 'SEQUENCE',
  'CREATED', 'LAST-MODIFIED', 'DTSTAMP', 'ORGANIZER', 'ATTENDEE', 'CATEGORIES', 'RRULE', 'EXDATE', 'RDATE', 'RECURRENCE-ID',
])

interface RawRule {
  rrule?: string
  exdate: Neram[]
  rdate: Neram[]
}

const rawRules = new WeakMap<ICalEvent, RawRule>()

function readEvent(node: Node, ctx: Ctx, index: number): ICalEvent | undefined {
  const get = (name: string) => node.props.find((p) => p.name === name)
  const dt = get('DTSTART')
  const start = dt && readDate(dt.value, dt, ctx)
  const uidProp = get('UID')
  const label = uidProp ? `event "${uidProp.value}"` : `event ${index + 1}`
  if (!start) {
    ctx.warnings.push(`${label} has no valid DTSTART and was skipped`)
    return undefined
  }
  const text = (name: string) => {
    const p = get(name)
    return p === undefined ? undefined : unescapeText(p.value)
  }
  const date = (name: string) => {
    const p = get(name)
    return p === undefined ? undefined : readDate(p.value, p, ctx)?.value
  }
  let end: Neram | undefined
  const dtend = get('DTEND')
  const dur = get('DURATION')
  if (dtend) end = readDate(dtend.value, dtend, ctx)?.value
  else if (dur) {
    const d = duration(dur.value.trim())
    if (d.isValid()) end = start.value.add(d)
  }
  if (end === undefined) end = start.dateOnly ? start.value.add(1, 'day') : start.value
  if (end.valueOf() < start.value.valueOf()) {
    ctx.warnings.push(`${label} ends before it starts; its end was set to its start`)
    end = start.value
  }
  const ev: ICalEvent = {
    uid: uidProp?.value.trim() || `neramjs-${start.value.valueOf()}-${index}`,
    start: start.value,
    end,
    allDay: start.dateOnly,
    zone: start.value.timezone(),
    floating: start.floating,
    attendees: node.props.filter((p) => p.name === 'ATTENDEE').map(person),
    categories: node.props.filter((p) => p.name === 'CATEGORIES').flatMap((p) => splitList(p.value).map(unescapeText).map((c) => c.trim()).filter(Boolean)),
    exceptions: [],
    properties: node.props.filter((p) => !KNOWN.has(p.name)),
  }
  if (!uidProp) ctx.warnings.push(`${label} has no UID; it was given ${ev.uid}`)
  const set = <K extends keyof ICalEvent>(k: K, v: ICalEvent[K] | undefined) => { if (v !== undefined) ev[k] = v }
  set('summary', text('SUMMARY'))
  set('description', text('DESCRIPTION'))
  set('location', text('LOCATION'))
  set('url', get('URL')?.value.trim())
  set('status', get('STATUS')?.value.trim().toUpperCase())
  set('transparency', get('TRANSP')?.value.trim().toUpperCase())
  const seq = get('SEQUENCE')
  if (seq && Number.isInteger(Number(seq.value))) ev.sequence = Number(seq.value)
  set('created', date('CREATED'))
  set('lastModified', date('LAST-MODIFIED'))
  set('stamp', date('DTSTAMP'))
  const org = get('ORGANIZER')
  if (org) ev.organizer = person(org)
  set('recurrenceId', date('RECURRENCE-ID'))

  const rules = node.props.filter((p) => p.name === 'RRULE')
  if (rules.length > 1) ctx.warnings.push(`${label} has ${rules.length} RRULEs; only the first is used`)
  const list = (name: string) => node.props.filter((p) => p.name === name).flatMap((p) =>
    p.value.split(',').map((v) => readDate(v.split('/')[0], p, ctx)?.value).filter((d): d is Neram => d !== undefined))
  rawRules.set(ev, { rrule: rules[0]?.value, exdate: list('EXDATE'), rdate: list('RDATE') })
  return ev
}

function lengthOf(e: { start: Neram; end: Neram; allDay: boolean }): DurationInput {
  if (e.allDay) return { days: Math.round(e.end.diff(e.start, 'day', true)) }
  let ms = e.end.valueOf() - e.start.valueOf()
  const hours = Math.floor(ms / 3_600_000)
  ms -= hours * 3_600_000
  const minutes = Math.floor(ms / 60_000)
  ms -= minutes * 60_000
  const seconds = Math.floor(ms / 1000)
  const out: Record<string, number> = {}
  if (hours) out.hours = hours
  if (minutes) out.minutes = minutes
  if (seconds) out.seconds = seconds
  if (ms - seconds * 1000) out.milliseconds = ms - seconds * 1000
  return Object.keys(out).length ? out : { seconds: 0 }
}

// The master's rule, with cancelled occurrences as EXDATE and moved ones as recur overrides.
function attachRule(master: ICalEvent, exceptions: ICalEvent[], ctx: Ctx): void {
  const raw = rawRules.get(master)!
  if (!raw.rrule) {
    if (raw.rdate.length) ctx.warnings.push(`event "${master.uid}" has RDATE without RRULE; the extra dates were ignored`)
    return
  }
  const defaults: Partial<RRuleOptions> = { dtstart: master.start, tz: master.zone, allDay: master.allDay }
  if (raw.rdate.length) defaults.rdate = raw.rdate
  const make = (extra: Partial<RRuleOptions>) => rrule(`RRULE:${raw.rrule}`, { ...defaults, ...extra })
  let base: RRule
  let probe: RRule // without EXDATE, to tell which RECURRENCE-IDs belong to the rule
  try {
    base = make(raw.exdate.length ? { exdate: raw.exdate } : {})
    probe = raw.exdate.length ? make({}) : base
  } catch (e) {
    ctx.warnings.push(`event "${master.uid}": ${(e as Error).message}; it was read as a single event`)
    return
  }
  const exdate = [...raw.exdate]
  const overrides: RRuleOverride[] = []
  const masterLength = master.end.valueOf() - master.start.valueOf()
  for (const ex of exceptions) {
    const id = ex.recurrenceId!
    if (!probe.includes(id)) {
      ctx.warnings.push(`event "${master.uid}": RECURRENCE-ID ${id.format()} is not an occurrence of its rule; kept as an extra occurrence`)
      continue
    }
    // EXDATE wins over a changed occurrence (RFC 5545 3.8.5.1).
    if (ex.status === 'CANCELLED' || !base.includes(id)) exdate.push(id)
    else if (ex.start.valueOf() !== id.valueOf() || ex.end.valueOf() - ex.start.valueOf() !== masterLength) {
      overrides.push({ original: id, start: ex.start, duration: lengthOf(ex) })
    }
  }
  try {
    master.rrule = make({ exdate, overrides })
  } catch (e) {
    // Moves recur can't express (two onto one time, say) fall back to RFC 5545's own EXDATE + RDATE.
    ctx.warnings.push(`event "${master.uid}": ${(e as Error).message}; moved occurrences were read as EXDATE + RDATE`)
    try {
      master.rrule = make({
        exdate: [...exdate, ...overrides.map((o) => o.original as Neram)],
        rdate: [...raw.rdate, ...overrides.map((o) => o.start as Neram)],
      })
    } catch {
      master.rrule = base
    }
  }
}

/**
 * Read an iCalendar file. Never throws on bad content: what it can't read is skipped and listed in `warnings`.
 *
 *   const cal = parseICS(text)
 *   cal.events[0].start.format('YYYY-MM-DD HH:mm z')
 */
export function parseICS(text: string, opts: ParseOptions = {}): ICalendar {
  if (typeof text !== 'string') throw new TypeError('@neramjs/ical: parseICS() needs the file contents as a string')
  const warnings: string[] = []
  const roots = tree(text, warnings)
  const cals = roots.filter((n) => n.name === 'VCALENDAR')
  if (!cals.length) warnings.push('no VCALENDAR found')
  const props = cals.flatMap((c) => c.props)
  const get = (name: string) => props.find((p) => p.name === name)?.value

  const vtz = new Map<string, VTimezoneInfo>()
  for (const node of cals.flatMap((c) => c.children).filter((n) => n.name === 'VTIMEZONE')) {
    const id = node.props.find((p) => p.name === 'TZID')?.value.trim()
    if (!id) continue
    const info: VTimezoneInfo = {}
    for (const part of node.children) {
      const to = parseOffset(part.props.find((p) => p.name === 'TZOFFSETTO')?.value ?? '')
      if (to === undefined) continue
      if (part.name === 'STANDARD') info.standard = to
      if (part.name === 'DAYLIGHT') {
        info.daylight = to
        const rule = part.props.find((p) => p.name === 'RRULE')?.value
        const month = rule ? /BYMONTH=(\d+)/i.exec(rule)?.[1] : part.props.find((p) => p.name === 'DTSTART')?.value.slice(4, 6)
        if (month) info.daylightMonth = Number(month)
      }
    }
    if (info.standard === undefined && info.daylight !== undefined) info.standard = info.daylight
    vtz.set(id, info)
  }

  const ctx: Ctx = { zone: 'UTC', vtz, cache: new Map(), warnings }
  let calZone: string | undefined
  const wr = get('X-WR-TIMEZONE')
  if (wr) {
    calZone = resolveTzid(wr, vtz.get(wr))?.zone
    if (!calZone) warnings.push(`unknown X-WR-TIMEZONE "${wr}"`)
  }
  ctx.zone = opts.zone ?? calZone ?? neram().timezone()

  const all: ICalEvent[] = []
  const nodes = cals.flatMap((c) => c.children).filter((n) => n.name === 'VEVENT')
  nodes.forEach((n, i) => {
    const ev = readEvent(n, ctx, i)
    if (ev) all.push(ev)
  })
  const skipped = cals.flatMap((c) => c.children).filter((n) => n.name === 'VTODO' || n.name === 'VJOURNAL' || n.name === 'VFREEBUSY')
  if (skipped.length) warnings.push(`${skipped.length} VTODO, VJOURNAL or VFREEBUSY component${skipped.length === 1 ? ' was' : 's were'} skipped; this version reads VEVENT only`)

  const masters = new Map<string, ICalEvent>()
  for (const ev of all) if (!ev.recurrenceId && !masters.has(ev.uid)) masters.set(ev.uid, ev)
  const events: ICalEvent[] = []
  const byMaster = new Map<ICalEvent, ICalEvent[]>()
  for (const ev of all) {
    const master = ev.recurrenceId ? masters.get(ev.uid) : undefined
    if (master) {
      if (!byMaster.has(master)) byMaster.set(master, [])
      byMaster.get(master)!.push(ev)
    } else {
      if (ev.recurrenceId) warnings.push(`event "${ev.uid}" has a RECURRENCE-ID but no repeating event with that UID; kept as its own event`)
      events.push(ev)
    }
  }
  for (const ev of events) {
    const exceptions = (byMaster.get(ev) ?? []).sort((a, b) => a.recurrenceId!.valueOf() - b.recurrenceId!.valueOf())
    ev.exceptions = exceptions
    attachRule(ev, exceptions, ctx)
  }

  const cal: ICalendar = { events, properties: props.filter((p) => !CAL_KNOWN.has(p.name)), warnings }
  const setCal = <K extends keyof ICalendar>(k: K, v: ICalendar[K] | undefined) => { if (v !== undefined) cal[k] = v }
  setCal('prodId', get('PRODID'))
  setCal('version', get('VERSION'))
  setCal('method', get('METHOD'))
  const calName = get('X-WR-CALNAME')
  setCal('name', calName === undefined ? undefined : unescapeText(calName))
  const calDesc = get('X-WR-CALDESC')
  setCal('description', calDesc === undefined ? undefined : unescapeText(calDesc))
  setCal('zone', calZone)
  return cal
}

const CAL_KNOWN = new Set(['PRODID', 'VERSION', 'METHOD', 'CALSCALE', 'X-WR-CALNAME', 'X-WR-CALDESC', 'X-WR-TIMEZONE'])

/**
 * The IANA zone for a calendar file's TZID: IANA names and aliases, names with a vendor prefix
 * ("/mozilla.org/20050126_1/Europe/Berlin") and Windows names ("W. Europe Standard Time"). undefined if unknown.
 */
export function resolveZone(tzid: string): string | undefined {
  return typeof tzid === 'string' ? resolveTzid(tzid)?.zone : undefined
}

// ---------------------------------------------------------------------------
// Occurrences
// ---------------------------------------------------------------------------

const overlaps = (s: Neram, e: Neram, f: number, t: number) => s.valueOf() < t && (e.valueOf() > f || (e.valueOf() === s.valueOf() && s.valueOf() >= f))

/**
 * The occurrences of one event that overlap [from, to), with changed occurrences replaced by their own VEVENT and
 * cancelled ones left out.
 */
export function occurrences(event: ICalEvent, from: NeramInput, to: NeramInput): Occurrence[] {
  const f = neram(from, { zone: event.zone })
  const t = neram(to, { zone: event.zone })
  if (!f.isValid() || !t.isValid()) throw new RangeError('@neramjs/ical: occurrences() needs a valid from and to')
  const fm = f.valueOf()
  const tm = t.valueOf()
  if (!event.rrule) return overlaps(event.start, event.end, fm, tm) ? [{ start: event.start, end: event.end, event }] : []
  const live = event.exceptions.filter((x) => x.status !== 'CANCELLED')
  const byStart = new Map(live.map((x) => [x.start.valueOf(), x]))
  const used = new Set<ICalEvent>()
  const out: Occurrence[] = []
  for (const inst of event.rrule.instances(f, t, { duration: lengthOf(event) })) {
    const ex = byStart.get(inst.start.valueOf())
    if (ex && event.rrule.includes(ex.start)) {
      used.add(ex)
      if (overlaps(ex.start, ex.end, fm, tm)) out.push({ start: ex.start, end: ex.end, event: ex, recurrenceId: ex.recurrenceId })
      continue
    }
    if (overlaps(inst.start, inst.end, fm, tm) || inst.start.valueOf() === inst.end.valueOf()) {
      out.push({ start: inst.start, end: inst.end, event, recurrenceId: inst.start })
    }
  }
  // Changed occurrences whose RECURRENCE-ID isn't in the rule.
  for (const ex of live) {
    if (!used.has(ex) && !event.rrule.includes(ex.start) && overlaps(ex.start, ex.end, fm, tm)) {
      out.push({ start: ex.start, end: ex.end, event: ex, recurrenceId: ex.recurrenceId })
    }
  }
  return out.sort((a, b) => a.start.valueOf() - b.start.valueOf())
}

/** Every occurrence of every event that overlaps [from, to), in start order: what a calendar view shows. */
export function expand(calendar: ICalendar | ICalEvent[], from: NeramInput, to: NeramInput): Occurrence[] {
  const events = Array.isArray(calendar) ? calendar : calendar.events
  return events.flatMap((e) => occurrences(e, from, to)).sort((a, b) => a.start.valueOf() - b.start.valueOf())
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const UTC_NAMES = new Set(['UTC', 'Etc/UTC', 'Etc/GMT', 'GMT', 'Etc/Zulu', 'Zulu', 'Etc/Universal', 'Universal'])
const isFixed = (zone: string) => /^[+-]\d{2}:\d{2}$/.test(zone)

interface Writer {
  lines: string[]
  zones: Map<string, number> // zone → earliest year used
  stamp: string
}

const utcText = (d: Neram) => d.tz('UTC').format('YYYYMMDD[T]HHmmss[Z]')

function dateProp(name: string, d: Neram, allDay: boolean, floating: boolean, w: Writer, extra: Record<string, string> = {}): ICalProperty {
  if (allDay) return { name, params: { ...extra, VALUE: 'DATE' }, value: d.format('YYYYMMDD') }
  const zone = d.timezone()
  if (floating) return { name, params: extra, value: d.format('YYYYMMDD[T]HHmmss') }
  if (UTC_NAMES.has(zone) || isFixed(zone) || zone === 'local') return { name, params: extra, value: utcText(d) }
  const y = d.year()
  w.zones.set(zone, Math.min(w.zones.get(zone) ?? y, y))
  return { name, params: { ...extra, TZID: zone }, value: d.format('YYYYMMDD[T]HHmmss') }
}

const hash = (s: string) => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

function personProp(name: string, p: ICalPerson): ICalProperty {
  const params: Record<string, string> = {}
  if (p.name !== undefined) params.CN = p.name
  if (p.role !== undefined) params.ROLE = p.role
  if (p.status !== undefined) params.PARTSTAT = p.status
  if (p.rsvp !== undefined) params.RSVP = p.rsvp ? 'TRUE' : 'FALSE'
  return { name, params, value: p.email === undefined ? '' : `mailto:${p.email}` }
}

interface Resolved {
  start: Neram
  end?: Neram
  allDay: boolean
  floating: boolean
  rule?: RRule
}

function resolve(e: ICalEventInput, zoneHint?: string): Resolved {
  const zone = e.zone ?? (neram.isNeram(e.start) ? e.start.timezone() : zoneHint)
  const at = (v: NeramInput) => (zone === undefined ? neram(v) : neram.isNeram(v) ? v.tz(zone) : neram(v, { zone }))
  const allDay = e.allDay ?? false
  let start = at(e.start)
  if (!start.isValid()) throw new RangeError(`@neramjs/ical: invalid start ${String(e.start)}${e.summary ? ` for "${e.summary}"` : ''}`)
  if (allDay) start = start.startOf('day')
  let end: Neram | undefined
  if (e.end !== undefined) end = at(e.end)
  else if (e.duration !== undefined) end = start.add(duration(e.duration))
  else if (allDay) end = start.add(1, 'day')
  if (end && !end.isValid()) throw new RangeError(`@neramjs/ical: invalid end ${String(e.end)}`)
  let rule: RRule | undefined
  if (e.rrule !== undefined) {
    if (typeof e.rrule === 'string') {
      const t = e.rrule.trim()
      rule = /DTSTART/i.test(t) ? rrule(t) : rrule(/^RRULE:/i.test(t) ? t : `RRULE:${t}`, { dtstart: start, tz: start.timezone(), allDay })
    } else if (typeof (e.rrule as RRule).rruleString === 'function') rule = e.rrule as RRule
    else rule = rrule(e.rrule as RRuleOptions)
  }
  return { start, end, allDay, floating: e.floating ?? false, rule }
}

function writeEvent(e: ICalEventInput, w: Writer, index: number, zoneHint?: string, master?: { uid: string; recurrenceId: Neram }): void {
  const r = resolve(e, zoneHint)
  const uid = master?.uid ?? e.uid ?? `${r.start.valueOf().toString(36)}-${hash(`${e.summary ?? ''}${index}`)}@neramjs`
  const out: ICalProperty[] = []
  const add = (name: string, value: string | undefined, params: Record<string, string> = {}) => {
    if (value !== undefined) out.push({ name, params, value })
  }
  add('UID', uid)
  out.push({ name: 'DTSTAMP', params: {}, value: e.stamp === undefined ? w.stamp : utcText(neram(e.stamp)) })
  out.push(dateProp('DTSTART', r.start, r.allDay, r.floating, w))
  if (r.end) out.push(dateProp('DTEND', r.end, r.allDay, r.floating, w))
  if (master) out.push(dateProp('RECURRENCE-ID', master.recurrenceId.tz(r.start.timezone()), r.allDay, r.floating, w))
  else if (e.recurrenceId !== undefined) out.push(dateProp('RECURRENCE-ID', neram(e.recurrenceId, { zone: r.start.timezone() }), r.allDay, r.floating, w))
  const rule = master ? undefined : r.rule
  if (rule) {
    add('RRULE', rule.rruleString())
    const json = rule.toJSON()
    const dates = (name: string, list?: string[]) => {
      if (!list?.length) return
      const props = list.map((v) => dateProp(name, neram(v, { zone: rule.tz }), r.allDay, r.floating, w))
      out.push({ name, params: props[0].params, value: props.map((p) => p.value).join(',') })
    }
    dates('RDATE', json.rdate)
    dates('EXDATE', json.exdate)
  }
  if (e.summary !== undefined) add('SUMMARY', escapeText(e.summary))
  if (e.description !== undefined) add('DESCRIPTION', escapeText(e.description))
  if (e.location !== undefined) add('LOCATION', escapeText(e.location))
  add('URL', e.url)
  add('STATUS', e.status)
  add('TRANSP', e.transparency)
  if (e.sequence !== undefined) add('SEQUENCE', String(e.sequence))
  if (e.created !== undefined) add('CREATED', utcText(neram(e.created)))
  if (e.lastModified !== undefined) add('LAST-MODIFIED', utcText(neram(e.lastModified)))
  if (e.organizer) out.push(personProp('ORGANIZER', e.organizer))
  for (const a of e.attendees ?? []) out.push(personProp('ATTENDEE', a))
  if (e.categories?.length) add('CATEGORIES', e.categories.map(escapeText).join(','))
  for (const p of e.properties ?? []) if (!KNOWN.has(p.name)) out.push(p)

  w.lines.push('BEGIN:VEVENT', ...out.map(writeLine), 'END:VEVENT')

  if (!rule || master) return
  // Changed occurrences: the given exceptions, plus a VEVENT for every move in the rule that has none.
  const given = (e.exceptions ?? []).map((x) => ({ x, id: neram(x.recurrenceId ?? x.start, { zone: rule.tz }).valueOf() }))
  const have = new Set(given.map((g) => g.id))
  const length = r.end ? r.end.valueOf() - r.start.valueOf() : 0
  for (const ov of rule.toJSON().overrides ?? []) {
    const original = neram(ov.original, { zone: rule.tz })
    if (have.has(original.valueOf())) continue
    const start = neram(ov.start, { zone: rule.tz })
    const end = ov.duration ? start.add(duration(ov.duration)) : r.allDay ? start.add(Math.round(r.end!.diff(r.start, 'day', true)), 'day') : start.add(length, 'millisecond')
    given.push({ x: { ...e, start, end, duration: undefined, rrule: undefined, exceptions: undefined, recurrenceId: original, uid }, id: original.valueOf() })
  }
  given.sort((a, b) => a.id - b.id)
  for (const g of given) {
    const ex = { ...g.x, allDay: g.x.allDay ?? r.allDay, floating: g.x.floating ?? r.floating }
    writeEvent(ex, w, index, r.start.timezone(), { uid, recurrenceId: neram(g.id, { zone: rule.tz }) })
  }
}

const offsetText = (m: number) => {
  const a = Math.abs(m)
  return `${m < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}${String(a % 60).padStart(2, '0')}`
}
const compact = (wall: string) => wall.replace(/[-:]/g, '')
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

// A VTIMEZONE: yearly rules when the zone's last two years follow one, otherwise each change from `year` on.
function vtimezone(zone: string, year: number): string[] {
  const lines = ['BEGIN:VTIMEZONE', `TZID:${zone}`]
  const part = (kind: string, from: number, to: number, start: string, at: Neram, rule?: string) => {
    lines.push(`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${offsetText(from)}`, `TZOFFSETTO:${offsetText(to)}`, `TZNAME:${at.format('z')}`)
    if (rule) lines.push(`RRULE:${rule}`)
    lines.push(`END:${kind}`)
  }
  const list = transitions(zone, `${year}-01-01`, `${year + 2}-01-01`)
  const pattern = (t: (typeof list)[number]) => {
    const local = neram(t.wallBefore, { zone: 'UTC' })
    const day = local.date()
    const last = day + 7 > local.daysInMonth()
    return { month: local.month() + 1, wd: local.day(), n: Math.ceil(day / 7), last, time: t.wallBefore.slice(11) }
  }
  if (list.length === 4) {
    const ps = list.map(pattern)
    const same = (a: (typeof ps)[number], b: (typeof ps)[number]) => a.month === b.month && a.wd === b.wd && a.time === b.time && (a.n === b.n || (a.last && b.last))
    if (same(ps[0], ps[2]) && same(ps[1], ps[3]) && list[0].offsetBefore === list[2].offsetBefore && list[0].offsetAfter === list[2].offsetAfter) {
      for (const i of [0, 1]) {
        const t = list[i]
        const p = ps[i]
        const n = p.n === ps[i + 2].n && p.n < 5 ? p.n : -1
        part(t.direction === 'forward' ? 'DAYLIGHT' : 'STANDARD', t.offsetBefore, t.offsetAfter, compact(t.wallBefore), t.at, `FREQ=YEARLY;BYMONTH=${p.month};BYDAY=${n}${DAYS[p.wd]}`)
      }
      lines.push('END:VTIMEZONE')
      return lines
    }
  }
  const all = transitions(zone, `${year}-01-01`, `${Math.max(year + 10, neram().year() + 2)}-01-01`)
  if (!all.length) {
    const at = neram(`${year}-01-01`, { zone })
    part('STANDARD', at.utcOffset(), at.utcOffset(), '19700101T000000', at)
  }
  for (const t of all) part(t.direction === 'forward' ? 'DAYLIGHT' : 'STANDARD', t.offsetBefore, t.offsetAfter, compact(t.wallBefore), t.at)
  lines.push('END:VTIMEZONE')
  return lines
}

/**
 * Write an iCalendar file (CRLF line endings, folded at 75 octets). Times are written in each event's IANA zone.
 *
 *   toICS([{ summary: 'Standup', start: '2026-12-07 09:00', zone: 'Asia/Kolkata', duration: 'PT15M', rrule: 'FREQ=DAILY' }])
 */
export function toICS(calendar: ICalendarInput | ICalEventInput[], opts: ToICSOptions = {}): string {
  const cal: ICalendarInput = Array.isArray(calendar) ? { events: calendar } : calendar
  const w: Writer = { lines: [], zones: new Map(), stamp: utcText(opts.now === undefined ? neram() : neram(opts.now)) }
  cal.events.forEach((e, i) => writeEvent(e, w, i, cal.zone))
  const head = ['BEGIN:VCALENDAR', 'VERSION:2.0', writeLine({ name: 'PRODID', params: {}, value: opts.prodId ?? cal.prodId ?? '-//neramjs//@neramjs/ical//EN' }), 'CALSCALE:GREGORIAN']
  const method = opts.method ?? cal.method
  if (method) head.push(`METHOD:${method}`)
  const name = opts.name ?? cal.name
  if (name !== undefined) head.push(writeLine({ name: 'X-WR-CALNAME', params: {}, value: escapeText(name) }))
  if (cal.description !== undefined) head.push(writeLine({ name: 'X-WR-CALDESC', params: {}, value: escapeText(cal.description) }))
  if (cal.zone) head.push(`X-WR-TIMEZONE:${cal.zone}`)
  for (const p of cal.properties ?? []) if (!CAL_KNOWN.has(p.name)) head.push(writeLine(p))
  const tz = opts.vtimezone ? [...w.zones].sort((a, b) => a[0].localeCompare(b[0])).flatMap(([z, y]) => vtimezone(z, y)) : []
  return `${[...head, ...tz, ...w.lines, 'END:VCALENDAR'].join('\r\n')}\r\n`
}
