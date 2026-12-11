import { dayOfYear, weekOfYear } from './calendar.ts'
import { localeData, ordinal } from './locale.ts'
import { formatOffset, type Wall } from './zone.ts'

export interface FormatContext {
  wall: Wall & { dow: number }
  ms: number
  offset: number
  locale: string
  weekStart: number
  /** Format with Intl in this instant's zone. */
  intl: (opts: Intl.DateTimeFormatOptions) => string
  /** 'locale' writes the digits of tokens in the locale's own numerals, as Intl does. Default 'latn' (0-9). */
  numerals?: Numerals
}

/**
 * Which digits numeric tokens use. 'latn' (default): 0-9, whatever the locale. 'locale': the locale's own numerals,
 * as Intl writes them: Arabic-Indic for 'ar-EG' (٤), Bengali for 'bn' (৪). A locale tag can choose its numerals with
 * a -u-nu- extension: 'hi-u-nu-deva'.
 */
export type Numerals = 'latn' | 'locale'

const digitCache = new Map<string, string[] | null>()

/** The locale's ten digits, or null when they are 0-9. */
function localeDigits(locale: string): string[] | null {
  let d = digitCache.get(locale)
  if (d === undefined) {
    let digits: string[] | null = null
    try {
      const nf = new Intl.NumberFormat(locale, { useGrouping: false })
      const all = Array.from({ length: 10 }, (_, i) => nf.format(i))
      if (all.join('') !== '0123456789' && all.every((x) => [...x].length === 1)) digits = all
    } catch { /* unknown locale: keep 0-9 */ }
    d = digits
    digitCache.set(locale, d)
  }
  return d
}

/** Tokens whose digits stay 0-9: Unix timestamps, which are machine values. */
const MACHINE = new Set(['X', 'x'])

const TOKEN =
  /\[([^\]]*)\]|LTS|LT|LLLL|LLL|LL|L|llll|lll|ll|l|YYYY|YY|GGGG|gggg|MMMM|MMM|MM|M|Qo|Q|DDDD|DDD|Do|DD|D|dddd|ddd|dd|d|E|HH|H|hh|h|kk|k|mm|m|ss|s|S{1,9}|A|a|ZZ|Z|X|x|WW|W|ww|w|zzz|z/g

const pad = (n: number, len = 2) => {
  const s = String(Math.abs(n)).padStart(len, '0')
  return n < 0 ? `-${s}` : s
}

const LOCALIZED: Record<string, Intl.DateTimeFormatOptions> = {
  LT: { timeStyle: 'short' },
  LTS: { timeStyle: 'medium' },
  L: { year: 'numeric', month: '2-digit', day: '2-digit' },
  LL: { dateStyle: 'long' },
  LLL: { dateStyle: 'long', timeStyle: 'short' },
  LLLL: { dateStyle: 'full', timeStyle: 'short' },
  l: { year: 'numeric', month: 'numeric', day: 'numeric' },
  ll: { dateStyle: 'medium' },
  lll: { dateStyle: 'medium', timeStyle: 'short' },
  llll: { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
}

export function formatDate(ctx: FormatContext, fmt: string): string {
  const { wall: w, locale } = ctx
  let ld: ReturnType<typeof localeData> | undefined
  const names = () => (ld ??= localeData(locale))
  const iso = () => weekOfYear(w.y, w.M, w.D, 1, 4)
  const loc = () => weekOfYear(w.y, w.M, w.D, ctx.weekStart, names().week.minimalDays)
  const h12 = w.h % 12 || 12

  const value = (tok: string): string => {
    if (LOCALIZED[tok]) return ctx.intl(LOCALIZED[tok])
    switch (tok) {
      case 'YYYY': return w.y >= 0 && w.y <= 9999 ? pad(w.y, 4) : (w.y < 0 ? '-' : '+') + pad(Math.abs(w.y), 6)
      case 'YY': return pad(((w.y % 100) + 100) % 100)
      case 'GGGG': return pad(iso().year, 4)
      case 'gggg': return pad(loc().year, 4)
      case 'M': return String(w.M + 1)
      case 'MM': return pad(w.M + 1)
      case 'MMM': return names().monthsShort[w.M]
      case 'MMMM': return names().months[w.M]
      case 'Q': return String(Math.floor(w.M / 3) + 1)
      case 'Qo': return ordinal(Math.floor(w.M / 3) + 1, locale)
      case 'D': return String(w.D)
      case 'DD': return pad(w.D)
      case 'Do': return ordinal(w.D, locale)
      case 'DDD': return String(dayOfYear(w.y, w.M, w.D))
      case 'DDDD': return pad(dayOfYear(w.y, w.M, w.D), 3)
      case 'd': return String(w.dow)
      case 'E': return String(w.dow || 7)
      case 'dd': return names().weekdaysMin[w.dow]
      case 'ddd': return names().weekdaysShort[w.dow]
      case 'dddd': return names().weekdays[w.dow]
      case 'H': return String(w.h)
      case 'HH': return pad(w.h)
      case 'h': return String(h12)
      case 'hh': return pad(h12)
      case 'k': return String(w.h || 24)
      case 'kk': return pad(w.h || 24)
      case 'm': return String(w.m)
      case 'mm': return pad(w.m)
      case 's': return String(w.s)
      case 'ss': return pad(w.s)
      case 'A': return names().meridiem[w.h < 12 ? 0 : 1]
      case 'a': return names().meridiem[w.h < 12 ? 0 : 1].toLowerCase()
      case 'Z': return formatOffset(ctx.offset)
      case 'ZZ': return formatOffset(ctx.offset, '')
      case 'X': return String(Math.floor(ctx.ms / 1000))
      case 'x': return String(ctx.ms)
      case 'W': return String(iso().week)
      case 'WW': return pad(iso().week)
      case 'w': return String(loc().week)
      case 'ww': return pad(loc().week)
      case 'z': return ctx.intl({ timeZoneName: 'short' }).split(/,?\s/).pop() ?? ''
      case 'zzz': return zoneLongName(ctx)
      default: // S… fractional seconds
        return pad(w.ms, 3).padEnd(tok.length, '0').slice(0, tok.length)
    }
  }

  // Compiled parts alternate literal text (even index) and tokens (odd index).
  const parts = compile(fmt)
  const digits = ctx.numerals === 'locale' ? localeDigits(locale) : null
  const tokenText = digits
    ? (tok: string) => {
        const v = value(tok)
        return LOCALIZED[tok] || MACHINE.has(tok) ? v : v.replace(/[0-9]/g, (c) => digits[c.charCodeAt(0) - 48])
      }
    : value
  let out = parts[0]
  for (let i = 1; i < parts.length; i += 2) out += tokenText(parts[i]) + parts[i + 1]
  return out
}

const compiled = new Map<string, string[]>()

/** Split a format string once into [literal, token, literal, token, …, literal] and cache it. */
function compile(fmt: string): string[] {
  let parts = compiled.get(fmt)
  if (parts) return parts
  parts = []
  let lit = ''
  let last = 0
  for (const m of fmt.matchAll(TOKEN)) {
    lit += fmt.slice(last, m.index)
    last = m.index! + m[0].length
    if (m[1] !== undefined) {
      lit += m[1] // [escaped] text
    } else {
      parts.push(lit, m[0])
      lit = ''
    }
  }
  parts.push(lit + fmt.slice(last))
  if (compiled.size > 500) compiled.clear()
  compiled.set(fmt, parts)
  return parts
}

function zoneLongName(ctx: FormatContext): string {
  const full = ctx.intl({ year: 'numeric', timeZoneName: 'long' })
  const year = ctx.intl({ year: 'numeric' })
  return full.replace(year, '').replace(/^[\s,]+|[\s,]+$/g, '')
}
