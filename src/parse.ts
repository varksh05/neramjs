import { daysInMonth, daysInYear, fromDayOfYear, fromWeekDate, weeksInYear } from './calendar.ts'
import { localeData } from './locale.ts'
import { parseOffset, type Wall } from './zone.ts'

/** What a string parses into, before a time zone turns it into an instant. */
export type Parsed =
  | { kind: 'epoch'; ms: number }
  | { kind: 'wall'; wall: Wall; offset?: number; zone?: string }

const INVALID: Parsed = { kind: 'epoch', ms: NaN }

// ISO 8601 / RFC 3339 / RFC 9557 (Temporal): 2026-12-04T10:30:00.123+05:30[Asia/Kolkata]
const ISO_RE =
  /^([+-]\d{6}|\d{4})(?:-?(\d{2})(?:-?(\d{2}))?)?(?:[T\s](\d{2})(?::?(\d{2})(?::?(\d{2})(?:[.,](\d{1,9}))?)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2})?)?)?(?:\[!?([^\]=]+)\])?(?:\[[^\]]*\])*$/i

function validWall(w: Wall): boolean {
  return (
    w.M >= 0 && w.M <= 11 &&
    w.D >= 1 && w.D <= daysInMonth(w.y, w.M) &&
    w.h >= 0 && (w.h < 24 || (w.h === 24 && w.m === 0 && w.s === 0 && w.ms === 0)) &&
    w.m >= 0 && w.m < 60 &&
    w.s >= 0 && w.s < 61 &&
    w.ms >= 0 && w.ms < 1000
  )
}

/** Two ASCII digits at i as a number, or -1. */
function d2(s: string, i: number): number {
  const a = s.charCodeAt(i) - 48
  const b = s.charCodeAt(i + 1) - 48
  return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1
}

/**
 * Hand-written parser for the shapes apps send most: 2026-12-04, 2026-12-04T09:00,
 * 2026-12-04T09:00:00, with optional .fraction and Z or ±HH:mm. About 4x faster than the regex;
 * anything else returns undefined and goes to the full parser.
 */
function fastISO(s: string): Parsed | undefined {
  const len = s.length
  if (len < 10 || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) return undefined
  const yHi = d2(s, 0)
  const yLo = d2(s, 2)
  const M = d2(s, 5)
  const D = d2(s, 8)
  if (yHi < 0 || yLo < 0 || M < 0 || D < 0) return undefined
  let h = 0, m = 0, sec = 0, ms = 0
  let offset: number | undefined
  let i = 10
  if (i < len) {
    const t = s.charCodeAt(i)
    if ((t !== 84 && t !== 116 && t !== 32) || len < 16 || s.charCodeAt(13) !== 58) return undefined // T t space, ':'
    h = d2(s, 11)
    m = d2(s, 14)
    if (h < 0 || m < 0) return undefined
    i = 16
    if (s.charCodeAt(i) === 58) {
      sec = d2(s, 17)
      if (sec < 0) return undefined
      i = 19
      if (s.charCodeAt(i) === 46) { // '.'
        let j = i + 1
        let frac = 0
        let digits = 0
        for (; j < len; j++) {
          const c = s.charCodeAt(j) - 48
          if (c < 0 || c > 9) break
          if (digits < 3) frac = frac * 10 + c
          digits++
        }
        if (digits === 0 || digits > 9) return undefined
        ms = digits === 1 ? frac * 100 : digits === 2 ? frac * 10 : frac
        i = j
      }
    }
    if (i < len) {
      const c = s.charCodeAt(i)
      if ((c === 90 || c === 122) && i === len - 1) { // Z z
        offset = 0
        i++
      } else if ((c === 43 || c === 45) && len - i === 6 && s.charCodeAt(i + 3) === 58) { // +HH:mm / -HH:mm
        const oh = d2(s, i + 1)
        const om = d2(s, i + 4)
        if (oh < 0 || om < 0) return undefined
        if (oh > 23 || om > 59) return INVALID
        offset = (c === 45 ? -1 : 1) * (oh * 60 + om)
        i = len
      } else {
        return undefined
      }
    }
  }
  const wall: Wall = { y: yHi * 100 + yLo, M: M - 1, D, h, m, s: sec, ms }
  if (!validWall(wall)) return INVALID
  if (wall.s === 60) wall.s = 59
  return { kind: 'wall', wall, offset }
}

// ISO 8601 week dates (2026-W50-3, 2026W503, 2026-W50) and ordinal dates (2026-344, 2026344),
// with an optional time after them.
const ISO_WEEK_RE = /^([+-]\d{6}|\d{4})-?W(\d{2})(?:-?(\d))?(?=$|[T\s])/i
const ISO_ORDINAL_RE = /^([+-]\d{6}|\d{4})-?(\d{3})(?=$|[T\s])/i

const pad = (n: number, len: number) => String(n).padStart(len, '0')

/** Rewrite a week or ordinal date to a calendar date, so the rest goes through ISO_RE. INVALID when out of range. */
function calendarForm(str: string): string | Parsed | undefined {
  let m = ISO_WEEK_RE.exec(str)
  let date: { y: number; M: number; D: number } | undefined
  if (m) {
    const y = Number(m[1])
    const week = Number(m[2])
    const day = m[3] ? Number(m[3]) : 1
    if (week < 1 || week > weeksInYear(y, 1, 4) || day < 1 || day > 7) return INVALID
    date = fromWeekDate(y, week, day - 1, 1, 4)
  } else if ((m = ISO_ORDINAL_RE.exec(str))) {
    const y = Number(m[1])
    const doy = Number(m[2])
    if (doy < 1 || doy > daysInYear(y)) return INVALID
    date = fromDayOfYear(y, doy)
  } else {
    return undefined
  }
  const year = date.y >= 0 && date.y <= 9999 ? pad(date.y, 4) : (date.y < 0 ? '-' : '+') + pad(Math.abs(date.y), 6)
  return `${year}-${pad(date.M + 1, 2)}-${pad(date.D, 2)}${str.slice(m[0].length)}`
}

export function parseISO(str: string): Parsed | undefined {
  const fast = fastISO(str)
  if (fast) return fast
  let s = str.trim()
  const cal = calendarForm(s)
  if (typeof cal === 'object') return cal
  if (cal !== undefined) s = cal
  const m = ISO_RE.exec(s)
  if (!m) return undefined
  const wall: Wall = {
    y: Number(m[1]),
    M: m[2] ? Number(m[2]) - 1 : 0,
    D: m[3] ? Number(m[3]) : 1,
    h: m[4] ? Number(m[4]) : 0,
    m: m[5] ? Number(m[5]) : 0,
    s: m[6] ? Number(m[6]) : 0,
    ms: m[7] ? Math.floor(Number(`0.${m[7]}`) * 1000) : 0,
  }
  if (!validWall(wall)) return INVALID
  if (wall.s === 60) wall.s = 59 // leap second: clamp
  const offset = m[8] ? parseOffset(m[8].replace(/^([+-]\d{2})$/, '$1:00')) : undefined
  if (m[8] && offset === undefined) return INVALID
  return { kind: 'wall', wall, offset, zone: m[9] }
}

// ---------------------------------------------------------------------------
// Email and HTTP dates: RFC 5322 (2822), RFC 850 and asctime, the three forms RFC 9110 accepts.
//   Thu, 10 Dec 2026 10:00:00 +0530     Thursday, 10-Dec-26 10:00:00 GMT     Thu Dec 10 10:00:00 2026
// ---------------------------------------------------------------------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec'
const DOW = '(sun|mon|tue|wed|thu|fri|sat)[a-z]*'
const HMS = '(\\d{1,2}):(\\d{2})(?::(\\d{2}))?'
const ZONES: Record<string, number> = { ut: 0, utc: 0, gmt: 0, z: 0, est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420 }
const RFC2822_RE = new RegExp(`^(?:${DOW},?\\s+)?(\\d{1,2})[\\s-]+(${MON})[\\s-]+(\\d{2,4})\\s+${HMS}\\s*([+-]\\d{4}|[a-z]{1,3})$`, 'i')
const ASCTIME_RE = new RegExp(`^${DOW}\\s+(${MON})\\s+(\\d{1,2})\\s+${HMS}\\s+(\\d{4})$`, 'i')

function parseRFC2822(str: string): Parsed | undefined {
  let dow: string | undefined, D: string, mon: string, y: string, h: string, mi: string, sec: string | undefined, zone: string
  let m = RFC2822_RE.exec(str)
  if (m) [, dow, D, mon, y, h, mi, sec, zone] = m
  else if ((m = ASCTIME_RE.exec(str))) {
    ;[, dow, mon, D, h, mi, sec, y] = m
    zone = 'GMT'
  } else return undefined
  let offset = ZONES[zone.toLowerCase()]
  if (/^[+-]/.test(zone)) {
    const oh = Number(zone.slice(1, 3))
    const om = Number(zone.slice(3))
    if (oh > 23 || om > 59) return INVALID
    offset = (zone[0] === '-' ? -1 : 1) * (oh * 60 + om)
  }
  if (offset === undefined) return undefined
  // Two- and three-digit years, as RFC 5322 section 4.3 says.
  let year = Number(y)
  if (y.length === 2) year += year < 50 ? 2000 : 1900
  else if (y.length === 3) year += 1900
  const wall: Wall = { y: year, M: MONTHS.indexOf(mon.toLowerCase()), D: Number(D), h: Number(h), m: Number(mi), s: Number(sec ?? 0), ms: 0 }
  if (!validWall(wall) || wall.h === 24) return INVALID
  if (wall.s === 60) wall.s = 59
  // A weekday that doesn't match the date means the text is wrong.
  if (dow && DAYS.indexOf(dow.toLowerCase()) !== new Date(Date.UTC(year, wall.M, wall.D)).getUTCDay()) return INVALID
  return { kind: 'wall', wall, offset }
}

/**
 * Parse text with no format: ISO 8601 / RFC 9557, then email and HTTP dates, then (only when `fallback`
 * is true) the runtime's Date.parse, whose results differ between engines.
 */
export function parseString(str: string, fallback = false): Parsed {
  const parsed = parseISO(str) ?? parseRFC2822(str.trim())
  if (parsed) return parsed
  if (!fallback) return INVALID
  const native = Date.parse(str)
  return Number.isNaN(native) ? INVALID : { kind: 'epoch', ms: native }
}

// ---------------------------------------------------------------------------
// Custom formats: neram('04/12/2026 3:15 PM', 'DD/MM/YYYY h:mm A')
// ---------------------------------------------------------------------------

const PARSE_TOKEN =
  /\[([^\]]*)\]|YYYY|YY|GGGG|gggg|MMMM|MMM|MM|M|Qo|Q|DDDD|DDD|Do|DD|D|dddd|ddd|dd|d|E|HH|H|hh|h|kk|k|mm|m|ss|s|S{1,9}|A|a|ZZ|Z|X|x|WW|W|ww|w/g

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function namesRe(names: string[]): string {
  return `(${[...names].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})`
}

interface Acc {
  y?: number
  M?: number
  D?: number
  h?: number
  m?: number
  s?: number
  ms?: number
  pm?: boolean
  offset?: number
  epoch?: number
  /** Quarter, 1-4 */
  Q?: number
  /** Day of the year, 1-366 */
  doy?: number
  /** ISO week-year, ISO week, ISO weekday (1 = Monday … 7) */
  isoY?: number
  isoW?: number
  isoE?: number
  /** Locale week-year, locale week, weekday (0 = Sunday … 6) */
  locY?: number
  locW?: number
  dow?: number
}

type Setter = (v: string, acc: Acc) => void

const num = (k: keyof Acc): Setter => (v, a) => {
  ;(a as Record<string, number>)[k] = Number(v)
}

/**
 * Parse with a Day.js-style format. `weekStart` (0 = Sunday … 6) overrides the locale's first day
 * of the week for the w, ww and gggg tokens.
 */
export function parseFormat(input: string, format: string, locale: string, weekStart?: number): Parsed {
  const ld = localeData(locale)
  const setters: Setter[] = []
  let pattern = ''
  let last = 0

  for (const match of format.matchAll(PARSE_TOKEN)) {
    pattern += escapeRe(format.slice(last, match.index)).replace(/\s+/g, '\\s+')
    last = match.index! + match[0].length
    const tok = match[0]
    if (match[1] !== undefined) {
      pattern += escapeRe(match[1])
      continue
    }
    switch (tok) {
      case 'YYYY':
        pattern += '([+-]?\\d{4,6})'
        setters.push(num('y'))
        break
      case 'GGGG':
      case 'gggg':
        pattern += '([+-]?\\d{4,6})'
        setters.push(num(tok === 'GGGG' ? 'isoY' : 'locY'))
        break
      case 'Q':
      case 'Qo':
        pattern += tok === 'Q' ? '([1-4])' : '([1-4])(?:st|nd|rd|th|\\.)?'
        setters.push(num('Q'))
        break
      case 'DDDD':
      case 'DDD':
        pattern += tok === 'DDDD' ? '(\\d{3})' : '(\\d{1,3})'
        setters.push(num('doy'))
        break
      case 'WW':
      case 'W':
      case 'ww':
      case 'w':
        pattern += tok.length === 2 ? '(\\d{2})' : '(\\d{1,2})'
        setters.push(num(tok[0] === 'W' ? 'isoW' : 'locW'))
        break
      case 'E':
        pattern += '([1-7])'
        setters.push(num('isoE'))
        break
      case 'd':
        pattern += '([0-6])'
        setters.push(num('dow'))
        break
      case 'YY':
        pattern += '(\\d{2})'
        setters.push((v, a) => {
          const n = Number(v)
          a.y = n + (n > 68 ? 1900 : 2000)
        })
        break
      case 'MMMM':
      case 'MMM': {
        pattern += namesRe([...ld.months, ...ld.monthsShort])
        setters.push((v, a) => {
          const lv = v.toLowerCase()
          let i = ld.months.findIndex((n) => n.toLowerCase() === lv)
          if (i < 0) i = ld.monthsShort.findIndex((n) => n.toLowerCase() === lv)
          a.M = i + 1
        })
        break
      }
      case 'MM':
      case 'M':
        pattern += tok === 'MM' ? '(\\d{2})' : '(\\d{1,2})'
        setters.push(num('M'))
        break
      case 'Do':
        pattern += '(\\d{1,2})(?:st|nd|rd|th|\\.)?'
        setters.push(num('D'))
        break
      case 'DD':
      case 'D':
        pattern += tok === 'DD' ? '(\\d{2})' : '(\\d{1,2})'
        setters.push(num('D'))
        break
      case 'dddd':
      case 'ddd':
      case 'dd':
        pattern += namesRe([...ld.weekdays, ...ld.weekdaysShort, ...ld.weekdaysMin])
        setters.push(() => {})
        break
      case 'HH':
      case 'H':
      case 'hh':
      case 'h':
      case 'kk':
      case 'k':
        pattern += tok.length === 2 ? '(\\d{2})' : '(\\d{1,2})'
        setters.push(tok[0] === 'k' ? (v, a) => { a.h = Number(v) % 24 } : num('h'))
        break
      case 'mm':
      case 'm':
        pattern += tok === 'mm' ? '(\\d{2})' : '(\\d{1,2})'
        setters.push(num('m'))
        break
      case 'ss':
      case 's':
        pattern += tok === 'ss' ? '(\\d{2})' : '(\\d{1,2})'
        setters.push(num('s'))
        break
      case 'A':
      case 'a':
        pattern += `(${escapeRe(ld.meridiem[0])}|${escapeRe(ld.meridiem[1])}|am|pm|a\\.m\\.|p\\.m\\.)`
        setters.push((v, a) => {
          const lv = v.toLowerCase()
          a.pm = lv === ld.meridiem[1].toLowerCase() || lv.startsWith('p')
        })
        break
      case 'ZZ':
      case 'Z':
        pattern += '(Z|[+-]\\d{2}:?\\d{2}(?::?\\d{2})?)'
        setters.push((v, a) => { a.offset = parseOffset(v) ?? NaN })
        break
      case 'X':
        pattern += '(-?\\d+(?:\\.\\d+)?)'
        setters.push((v, a) => { a.epoch = Number(v) * 1000 })
        break
      case 'x':
        pattern += '(-?\\d+)'
        setters.push((v, a) => { a.epoch = Number(v) })
        break
      default:
        // S … SSSSSSSSS: fractional seconds, kept to the millisecond
        pattern += `(\\d{1,${tok.length}})`
        setters.push((v, a) => { a.ms = Number(v.slice(0, 3).padEnd(3, '0')) })
    }
  }
  pattern += escapeRe(format.slice(last)).replace(/\s+/g, '\\s+')

  const m = new RegExp(`^\\s*${pattern}\\s*$`, 'i').exec(input)
  if (!m) return INVALID

  const acc: Acc = {}
  setters.forEach((set, i) => set(m[i + 1], acc))
  if (acc.epoch !== undefined) return { kind: 'epoch', ms: acc.epoch }

  let h = acc.h ?? 0
  if (acc.pm !== undefined) {
    if (h < 1 || h > 12) return INVALID
    if (acc.pm && h < 12) h += 12
    if (!acc.pm && h === 12) h = 0
  }

  const now = new Date()
  const date = dateOf(acc, now, locale, weekStart)
  if (!date) return INVALID
  const wall: Wall = {
    ...date,
    h,
    m: acc.m ?? 0,
    s: acc.s ?? 0,
    ms: acc.ms ?? 0,
  }
  if (!validWall(wall)) return INVALID
  return { kind: 'wall', wall, offset: acc.offset }
}

/**
 * The date part of what a format matched. A day of the year wins, then an ISO week date, then a
 * locale week date, then year / quarter / month / day. undefined when a field is out of range.
 */
function dateOf(acc: Acc, now: Date, locale: string, weekStart?: number): { y: number; M: number; D: number } | undefined {
  if (acc.doy !== undefined) {
    const y = acc.y ?? now.getFullYear()
    return acc.doy >= 1 && acc.doy <= daysInYear(y) ? fromDayOfYear(y, acc.doy) : undefined
  }
  if (acc.isoW !== undefined || acc.isoY !== undefined) {
    const y = acc.isoY ?? acc.y ?? now.getFullYear()
    const week = acc.isoW ?? 1
    const day = acc.isoE ?? 1
    return week >= 1 && week <= weeksInYear(y, 1, 4) ? fromWeekDate(y, week, day - 1, 1, 4) : undefined
  }
  if (acc.locW !== undefined || acc.locY !== undefined) {
    const rules = localeData(locale).week
    const firstDay = weekStart ?? rules.firstDay
    const y = acc.locY ?? acc.y ?? now.getFullYear()
    const week = acc.locW ?? 1
    const idx = acc.dow !== undefined ? (acc.dow - firstDay + 7) % 7 : 0
    return week >= 1 && week <= weeksInYear(y, firstDay, rules.minimalDays)
      ? fromWeekDate(y, week, idx, firstDay, rules.minimalDays)
      : undefined
  }
  const y = acc.y ?? now.getFullYear()
  const M = acc.M !== undefined ? acc.M - 1 : acc.Q !== undefined ? (acc.Q - 1) * 3 : acc.y !== undefined ? 0 : now.getMonth()
  if (acc.M !== undefined && acc.Q !== undefined && Math.floor((acc.M - 1) / 3) + 1 !== acc.Q) return undefined
  return { y, M, D: acc.D ?? 1 }
}
