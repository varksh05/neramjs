// English: "tomorrow at 3pm", "next mon", "in 3 days", "fri 2–4pm", "dec 25", "end of month".
import type { Interval, Neram } from 'neramjs'
import { hour24, type Context, type Grain, type Language, type Meridiem, type NaturalResult } from './context.ts'

const WEEKDAYS = [
  ['sunday', 'sun'], ['monday', 'mon'], ['tuesday', 'tues', 'tue'], ['wednesday', 'wed'],
  ['thursday', 'thurs', 'thur', 'thu'], ['friday', 'fri'], ['saturday', 'sat'],
]
const MONTHS = [
  ['january', 'jan'], ['february', 'feb'], ['march', 'mar'], ['april', 'apr'], ['may'], ['june', 'jun'], ['july', 'jul'],
  ['august', 'aug'], ['september', 'sept', 'sep'], ['october', 'oct'], ['november', 'nov'], ['december', 'dec'],
]
const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, fifteen: 15, twenty: 20, thirty: 30, 'a couple of': 2, 'a few': 3,
}
type Unit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'
const UNITS: Record<string, Unit> = {
  minute: 'minute', minutes: 'minute', min: 'minute', mins: 'minute', hour: 'hour', hours: 'hour', hr: 'hour', hrs: 'hour',
  day: 'day', days: 'day', week: 'week', weeks: 'week', wk: 'week', wks: 'week', fortnight: 'week', fortnights: 'week',
  month: 'month', months: 'month', year: 'year', years: 'year', yr: 'year', yrs: 'year',
}
const PARTS: Record<string, { hour: number; mer: Meridiem }> = {
  morning: { hour: 9, mer: 'am' }, afternoon: { hour: 14, mer: 'pm' }, evening: { hour: 18, mer: 'pm' }, night: { hour: 20, mer: 'pm' },
}

const alt = (words: string[]) => words.slice().sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|')
const END = '(?![a-z0-9])'
const rx = (source: string) => new RegExp(source, 'y')
const lookup = (lists: string[][]) => (w: string) => lists.findIndex((l) => l.includes(w.replace(/\s+/g, ' ')))

const WD = alt(WEEKDAYS.flat())
const MO = alt(MONTHS.flat())
const NUM = `(\\d+|${alt(Object.keys(NUMBERS))})`
const UNIT = `(${alt(Object.keys(UNITS))})`
const weekdayOf = lookup(WEEKDAYS)
const monthOf = lookup(MONTHS)
const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUMBERS[w.replace(/\s+/g, ' ')])
const MER = '(a\\.?m\\.?|p\\.?m\\.?)'
const mer = (w: string | undefined): Meridiem | undefined => (w ? (w[0] === 'a' ? 'am' : 'pm') : undefined)
const PART_NEXT = /^\s*(?:in\s+the\s+(?:morning|afternoon|evening)|at\s+night)(?![a-z0-9])/
const WEAK = new Set(['sun', 'sat', 'wed'])
const RANGE_SEP = rx(`\\s*(?:-|–|—|to${END}|until${END}|till${END}|til${END}|through${END}|thru${END})\\s*`)
// Words that may follow a bare hour ("at 9 tomorrow"), so "at 3 locations" isn't a time.
const AFTER_BARE = new RegExp(`^\\s*(?:$|[^a-z\\s]|(?:on|today|tomorrow|tonight|in|this|next|and|or|to|until|till|sharp|o'?clock|${WD})${END})`)

const R = {
  ws: /\s*/y,
  iso: rx(`(\\d{4})-(\\d{2})-(\\d{2})(?![0-9])`),
  monthDay: rx(`(${MO})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![0-9])(?:\\s*(?:-|–|—)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?![0-9]))?(?:,?\\s+(\\d{4})(?![0-9]))?${END}`),
  dayMonth: rx(`(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|—)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s+(?:of\\s+)?(${MO})\\.?(?:,?\\s+(\\d{4})(?![0-9]))?${END}`),
  numeric: rx(`(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?(?![0-9/])`),
  theNth: rx(`(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)${END}`),
  relDay: rx(`(?:the\\s+)?day\\s+(after\\s+tomorrow|before\\s+yesterday)${END}|(today|tdy|tonight|tomorrow|tomorow|tmrw|tmr|yesterday)${END}`),
  weekday: rx(`(?:(this|next|last|coming|past)\\s+)?(${WD})\\.?${END}`),
  edge: rx(`(end|start|beginning)\\s+of\\s+(?:the\\s+)?(?:(this|next|last)\\s+)?(day|week|month|year)${END}`),
  span: rx(`(?:(this|next|last|the)\\s+)?(weekend|week|month|year)${END}`),
  inMonth: rx(`in\\s+(${MO})${END}(?:\\s+(\\d{4})(?![0-9]))?`),
  monthYear: rx(`(${MO})\\s+(\\d{4})(?![0-9])`),
  rel: rx(`in\\s+${NUM}\\s+${UNIT}${END}|${NUM}\\s+${UNIT}\\s+(ago|from\\s+now|later|hence)${END}`),
  halfHour: rx(`in\\s+half\\s+an\\s+hour${END}`),
  now: rx(`(?:right\\s+)?now${END}`),
  noon: rx(`(noon|midday|midnight)${END}`),
  clock: rx(`(\\d{1,2}):(\\d{2})(?:\\s*${MER})?(?![a-z0-9])`),
  hourMer: rx(`(\\d{1,2})\\s*${MER}(?![a-z0-9])`),
  oclock: rx(`(\\d{1,2})\\s*o'?clock${END}`),
  bare: rx(`(\\d{1,2})(?![0-9a-z:/.])`),
  partSuffix: rx(`(?:in\\s+the\\s+(morning|afternoon|evening)|at\\s+(night))${END}`),
  part: rx(`(?:in\\s+the\\s+)?(morning|afternoon|evening|night)${END}`),
  at: rx(`(?:,\\s*)?(?:at|@|around|by|from)\\s+|,\\s*`),
  on: rx(`(?:on\\s+)?`),
  from: rx(`(from|between)\\s+`),
  and: rx(`\\s*(?:and|-|–|—|to)\\s*`),
}

interface Raw {
  h: number
  m: number
  mer?: Meridiem
  kind: 'clock' | 'mer' | 'bare' | 'noon' | 'midnight'
}

type Found =
  | { kind: 'date'; date: Neram; grain: Grain; ambiguous: boolean; pm?: boolean }
  | { kind: 'range'; interval: Interval; grain: Grain; ambiguous: boolean }

class Parser {
  i: number
  readonly s: string
  readonly ctx: Context
  constructor(s: string, ctx: Context, start: number) {
    this.s = s
    this.ctx = ctx
    this.i = start
  }

  m(re: RegExp): RegExpExecArray | null {
    const save = this.i
    R.ws.lastIndex = this.i
    R.ws.exec(this.s)
    re.lastIndex = R.ws.lastIndex
    const r = re.exec(this.s)
    if (r) this.i = re.lastIndex
    else this.i = save
    return r
  }

  try<T>(f: () => T | null): T | null {
    const save = this.i
    const r = f()
    if (r === null) this.i = save
    return r
  }

  // --- times ----------------------------------------------------------------

  raw(allowBare: boolean): Raw | null {
    let r: RegExpExecArray | null
    let out: Raw | null = null
    if ((r = this.m(R.noon))) out = { h: r[1] === 'midnight' ? 24 : 12, m: 0, kind: r[1] === 'midnight' ? 'midnight' : 'noon' }
    else if ((r = this.m(R.clock))) out = { h: Number(r[1]), m: Number(r[2]), mer: mer(r[3]), kind: r[3] ? 'mer' : 'clock' }
    else if ((r = this.m(R.hourMer))) out = { h: Number(r[1]), m: 0, mer: mer(r[2]), kind: 'mer' }
    else if ((r = this.m(R.oclock))) out = { h: Number(r[1]), m: 0, kind: 'bare' }
    else if ((r = this.m(R.bare)) && ((allowBare && AFTER_BARE.test(this.s.slice(this.i))) || PART_NEXT.test(this.s.slice(this.i)))) out = { h: Number(r[1]), m: 0, kind: 'bare' }
    if (r && !out) this.i -= r[0].length
    if (!out) return null
    if (out.m > 59 || (out.mer ? out.h < 1 || out.h > 12 : out.h > 24) || (out.kind === 'clock' && out.h === 24 && out.m > 0)) return null
    const part = this.m(R.partSuffix)
    if (part && !out.mer && out.kind !== 'noon' && out.kind !== 'midnight') {
      out.mer = part[1] === 'morning' ? 'am' : 'pm'
      out.kind = 'mer'
    }
    return out
  }

  // A raw time as a 24-hour clock. `pm` says the day is "tonight" or an evening, so 8 means 20:00.
  clock(t: Raw, pm = false): { hour: number; minute: number; ambiguous: boolean } {
    if (t.kind === 'noon') return { hour: 12, minute: 0, ambiguous: false }
    if (t.kind === 'midnight') return { hour: 24, minute: 0, ambiguous: true }
    if (t.kind === 'clock') {
      if (pm && t.h < 12) return { hour: t.h + 12, minute: t.m, ambiguous: false }
      return { hour: t.h, minute: t.m, ambiguous: false }
    }
    if (pm && !t.mer && t.h < 12) return { hour: t.h + 12, minute: t.m, ambiguous: false }
    const h = hour24(t.h, t.mer)
    return { hour: h.hour, minute: t.m, ambiguous: h.ambiguous }
  }

  // "2-4pm", "2pm to 4pm", "11-1pm", "9:30-11". Two bare numbers only when `strong` ("from 2 to 4").
  timeRange(strong: boolean, pm = false, sep: RegExp = RANGE_SEP): { a: ReturnType<Parser['clock']>; b: ReturnType<Parser['clock']> } | null {
    return this.try(() => {
      const t1 = this.raw(true)
      if (!t1 || !this.m(sep)) return null
      const t2 = this.raw(true)
      if (!t2) return null
      if (t1.kind === 'bare' && t2.kind === 'bare' && !strong && !pm) return null
      if (!t1.mer && t2.mer && (t1.kind === 'bare' || (t1.kind === 'clock' && t1.h <= 12))) {
        t1.mer = t2.mer
        t1.kind = 'mer'
        const a = this.clock(t1)
        const b = this.clock(t2)
        // "11-1pm" is 11am to 1pm.
        if (a.hour * 60 + a.minute >= b.hour * 60 + b.minute && t2.mer === 'pm') t1.mer = 'am'
      }
      const a = this.clock(t1, pm)
      let b = this.clock(t2, pm)
      if (!t2.mer && t2.kind === 'bare' && b.hour * 60 + b.minute <= a.hour * 60 + a.minute && b.hour + 12 < 24) {
        b = { ...b, hour: b.hour + 12 } // "from 10 to 2" is 10 to 14
      }
      return { a, b: { ...b, ambiguous: b.ambiguous && t2.kind === 'bare' && !t2.mer && t1.kind === 'bare' } }
    })
  }

  // --- days -----------------------------------------------------------------

  absolute(): { date: Neram; end?: Neram; ambiguous: boolean } | null {
    const c = this.ctx
    let r: RegExpExecArray | null
    if ((r = this.m(R.iso))) {
      const d = c.date(Number(r[2]) - 1, Number(r[3]), Number(r[1]))
      return d ? { date: d, ambiguous: false } : null
    }
    const span = (month: number, d1: number, d2: string | undefined, year: string | undefined) => {
      const date = c.date(month, d1, year ? Number(year) : undefined)
      if (!date) return null
      if (d2 === undefined) return { date, ambiguous: false }
      const end = c.date(month, Number(d2), date.year())
      return end && end.valueOf() > date.valueOf() ? { date, end: end.add(1, 'day').startOf('day'), ambiguous: false } : null
    }
    if ((r = this.m(R.monthDay))) {
      const out = span(monthOf(r[1]), Number(r[2]), r[3], r[4])
      if (out) return out
      this.i -= r[0].length
    }
    if ((r = this.m(R.dayMonth))) {
      const out = span(monthOf(r[3]), Number(r[1]), r[2], r[4])
      if (out) return out
      this.i -= r[0].length
    }
    if ((r = this.m(R.numeric))) {
      const a = Number(r[1])
      const b = Number(r[2])
      const [month, day] = c.dateOrder === 'MDY' ? [a, b] : [b, a]
      const y = r[3] === undefined ? undefined : r[3].length === 2 ? 2000 + Number(r[3]) : Number(r[3])
      const d = month >= 1 && month <= 12 ? c.date(month - 1, day, y) : undefined
      if (d) return { date: d, ambiguous: a <= 12 && b <= 12 && a !== b }
      this.i -= r[0].length
    }
    return null
  }

  day(): { date: Neram; end?: Neram; ambiguous: boolean; pm?: boolean; edge?: Neram; weak?: boolean } | null {
    const c = this.ctx
    let r: RegExpExecArray | null
    if ((r = this.m(R.relDay))) {
      if (r[1]) return { date: c.day(r[1].startsWith('after') ? 2 : -2), ambiguous: false }
      const w = r[2]
      if (w === 'yesterday') return { date: c.day(-1), ambiguous: false }
      if (w === 'today' || w === 'tdy') return { date: c.day(0), ambiguous: false }
      if (w === 'tonight') return { date: c.day(0), ambiguous: false, pm: true }
      return { date: c.day(1), ambiguous: false }
    }
    if ((r = this.m(R.edge))) {
      const unit = r[3] as 'day' | 'week' | 'month' | 'year'
      const offset = r[2] === 'next' ? 1 : r[2] === 'last' ? -1 : 0
      if (unit === 'day') {
        const d = c.day(offset)
        return r[1] === 'end' ? { date: d, ambiguous: false, edge: d.endOf('day') } : { date: d, ambiguous: false, edge: d }
      }
      const p = c.period(unit, offset)
      return { date: r[1] === 'end' ? p.end.subtract(1, 'day').startOf('day') : p.start, ambiguous: false }
    }
    if ((r = this.m(R.weekday))) {
      const dow = weekdayOf(r[2])
      const mod = r[1]
      // "friday, dec 25": the date decides.
      const abs = this.try(() => (this.m(/\s*,?\s*/y), this.absolute()))
      if (abs) return { ...abs, ambiguous: abs.ambiguous || abs.date.day() !== dow }
      const mode = mod === 'next' ? 'next' : mod === 'last' || mod === 'past' ? 'last' : mod === 'coming' ? 'after' : 'coming'
      // "sun", "sat" and "wed" alone are usually words, not days.
      return { ...c.weekday(dow, mode), weak: !mod && WEAK.has(r[2]) && !/\bon\s+$/.test(this.s.slice(0, this.i - r[0].trimStart().length)) }
    }
    const abs = this.absolute()
    if (abs) return abs
    if ((r = this.m(R.theNth))) {
      const n = Number(r[1])
      const today = c.day()
      for (let k = 0; k < 12; k++) {
        const base = today.startOf('month').add(k, 'month')
        if (n > base.daysInMonth()) continue
        const d = base.date(n).startOf('day')
        if (!c.forward || d.valueOf() >= today.valueOf()) return { date: d, ambiguous: false }
      }
      this.i -= r[0].length
    }
    return null
  }

  // A day, then maybe a time, a time range or a part of the day: "tomorrow at 3pm", "fri 2-4pm", "sat morning".
  withTime(d: { date: Neram; ambiguous: boolean; pm?: boolean }): Found {
    const c = this.ctx
    const before = this.i
    const between = this.try(() => this.m(rx(`(?:,\\s*)?between\\s+`)))
    const hasAt = between ?? this.try(() => this.m(R.at))
    const range = this.timeRange(true, d.pm, between ? R.and : RANGE_SEP)
    if (range) {
      const start = c.at(d.date, range.a.hour, range.a.minute)
      let end = c.at(d.date, range.b.hour, range.b.minute)
      if (end.valueOf() <= start.valueOf()) end = c.at(d.date.add(1, 'day'), range.b.hour, range.b.minute)
      return { kind: 'range', interval: start.until(end), grain: 'time', ambiguous: d.ambiguous || range.a.ambiguous || range.b.ambiguous }
    }
    const t = this.raw(Boolean(hasAt) || Boolean(d.pm))
    if (t) {
      const k = this.clock(t, d.pm)
      return { kind: 'date', date: c.at(d.date, k.hour, k.minute), grain: 'time', ambiguous: d.ambiguous || k.ambiguous }
    }
    const part = this.m(R.part)
    if (part) {
      const p = PARTS[part[1]]
      return { kind: 'date', date: c.at(d.date, p.hour), grain: 'time', ambiguous: d.ambiguous }
    }
    this.i = before // an "at" or comma with no time after it isn't part of the match
    if (d.pm) return { kind: 'date', date: c.at(d.date, PARTS.night.hour), grain: 'time', ambiguous: d.ambiguous }
    return { kind: 'date', date: d.date, grain: 'day', ambiguous: d.ambiguous }
  }

  // --- whole expressions ----------------------------------------------------

  moment(strong: boolean): Found | null {
    const c = this.ctx
    let r: RegExpExecArray | null
    const start = this.i
    if ((r = this.m(R.halfHour))) return { kind: 'date', date: c.ref.add(30, 'minute'), grain: 'instant', ambiguous: false }
    if ((r = this.m(R.rel))) {
      const n = num(r[1] ?? r[3])
      const word = (r[2] ?? r[4]).toLowerCase()
      const unit = UNITS[word.replace(/\s+/g, ' ')]
      const sign = r[5] === 'ago' ? -1 : 1
      const amount = sign * n * (word.startsWith('fortnight') ? 2 : 1)
      if (unit === 'minute' || unit === 'hour') return { kind: 'date', date: c.ref.add(amount, unit), grain: 'instant', ambiguous: false }
      const day = c.ref.add(amount, unit).startOf('day')
      return this.withTime({ date: day, ambiguous: false })
    }
    if ((r = this.m(R.now))) return { kind: 'date', date: c.ref, grain: 'instant', ambiguous: false }
    if ((r = this.m(R.inMonth)) || (r = this.m(R.monthYear))) {
      const month = monthOf(r[1])
      let y = r[2] ? Number(r[2]) : c.ref.year()
      if (!r[2] && c.forward && month < c.ref.month()) y++
      const s = c.date(month, 1, y)!
      return { kind: 'range', interval: s.until(s.add(1, 'month')), grain: 'month', ambiguous: false }
    }
    const save = this.i
    if ((r = this.m(R.span)) && !(r[1] === undefined && r[2] !== 'weekend') && !(r[1] === 'the' && r[2] !== 'weekend')) {
      const offset = r[1] === 'next' ? 1 : r[1] === 'last' ? -1 : 0
      if (r[2] === 'weekend') {
        return { kind: 'range', interval: c.weekendRange(offset), grain: 'day', ambiguous: r[1] === 'next' }
      }
      return { kind: 'range', interval: c.period(r[2] as 'week' | 'month' | 'year', offset), grain: r[2] as Grain, ambiguous: false }
    }
    this.i = save
    const d = this.day()
    if (d) {
      if (d.end) return { kind: 'range', interval: d.date.until(d.end), grain: 'day', ambiguous: d.ambiguous }
      if (d.edge) return { kind: 'date', date: d.edge, grain: 'time', ambiguous: false }
      const f = this.withTime(d)
      if (!(d.weak && f.grain === 'day' && !strong)) return f
      this.i = start
      return null
    }
    // A time first: "3pm", "at 9 tomorrow", "2-4pm on friday", "this morning".
    const part = this.try(() => {
      const p = this.m(rx(`this\\s+(morning|afternoon|evening)${END}`))
      return p ? { kind: 'date' as const, date: c.at(c.day(), PARTS[p[1]].hour), grain: 'time' as Grain, ambiguous: false } : null
    })
    if (part) return part
    const hasAt = Boolean(this.try(() => this.m(rx(`(?:at|@)\\s+`))))
    const range = this.timeRange(strong)
    const t = range ? null : this.raw(hasAt || strong)
    if (!range && !t) {
      this.i = start
      return null
    }
    const on = this.try(() => (this.m(R.on), this.day()))
    if (range) return this.onDay(range, on)
    const k = this.clock(t!, on?.pm)
    const date = on ? c.at(on.date, k.hour, k.minute) : c.nextTime(k.hour, k.minute)
    return { kind: 'date', date, grain: 'time', ambiguous: Boolean(on?.ambiguous) || k.ambiguous }
  }

  // A time range on a given day, or on the next day it can still happen.
  onDay(range: NonNullable<ReturnType<Parser['timeRange']>>, on: { date: Neram; ambiguous: boolean } | null): Found {
    const c = this.ctx
    const base = on?.date ?? (c.forward && c.at(c.day(), range.a.hour, range.a.minute).valueOf() < c.ref.valueOf() ? c.day(1) : c.day())
    const s = c.at(base, range.a.hour, range.a.minute)
    let e = c.at(base, range.b.hour, range.b.minute)
    if (e.valueOf() <= s.valueOf()) e = c.at(base.add(1, 'day'), range.b.hour, range.b.minute)
    return { kind: 'range', interval: s.until(e), grain: 'time', ambiguous: Boolean(on?.ambiguous) || range.a.ambiguous || range.b.ambiguous }
  }

  // "mon to wed", "dec 24 - jan 2", "from 9am to 5pm tomorrow", "between 2 and 4pm".
  expression(): Found | null {
    const from = this.try(() => this.m(R.from))
    const strong = Boolean(from)
    if (from) {
      const times = this.timeRange(true, false, from[1] === 'between' ? R.and : RANGE_SEP)
      if (times) return this.onDay(times, this.try(() => (this.m(R.on), this.day())))
    }
    const a = this.moment(strong)
    if (!a) return null
    if (a.kind !== 'date') return a
    const b = this.try(() => {
      if (!this.m(from?.[1] === 'between' ? R.and : RANGE_SEP)) return null
      return this.moment(true)
    })
    if (!b || b.kind !== 'date') return a
    let start = a.date
    let end = b.date
    const ambiguous = a.ambiguous || b.ambiguous
    if (a.grain === 'day' && b.grain === 'day') {
      if (end.valueOf() < start.valueOf()) end = end.add(1, 'year') // "dec 30 to jan 2"
      end = end.add(1, 'day').startOf('day')
      return end.valueOf() > start.valueOf() ? { kind: 'range', interval: start.until(end), grain: 'day', ambiguous } : a
    }
    if (a.grain === 'time' && b.grain === 'time') {
      if (end.valueOf() <= start.valueOf()) end = end.add(1, 'day')
      return { kind: 'range', interval: start.until(end), grain: 'time', ambiguous }
    }
    if (a.grain === 'day' && b.grain === 'time') start = a.date
    return end.valueOf() > start.valueOf() ? { kind: 'range', interval: start.until(end), grain: 'time', ambiguous } : a
  }
}

/** English. Numeric dates like 03/04 read month first for en-US and day first otherwise. */
export const en: Language = {
  code: 'en',
  find(text: string, ctx: Context): NaturalResult[] {
    // Lower-case ASCII only, so indexes into the input stay right.
    const s = text.replace(/[A-Z]/g, (ch) => ch.toLowerCase())
    const out: NaturalResult[] = []
    let i = 0
    while (i < s.length) {
      const startsWord = /[a-z0-9@]/.test(s[i]) && (i === 0 || !/[a-z0-9]/.test(s[i - 1]))
      if (startsWord) {
        const p = new Parser(s, ctx, i)
        const f = p.expression()
        if (f && p.i > i) {
          const raw = text.slice(i, p.i).replace(/[\s,]+$/, '')
          const result: NaturalResult = f.kind === 'date'
            ? { text: raw, index: i, date: f.date, grain: f.grain, ambiguous: f.ambiguous }
            : { text: raw, index: i, interval: f.interval, grain: f.grain, ambiguous: f.ambiguous }
          out.push(Object.freeze(result))
          i = p.i
          continue
        }
      }
      i++
    }
    return out
  },
}
