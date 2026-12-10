/**
 * @neramjs/natural: dates in plain words, for neramjs.
 *
 * ```js
 * import { parseDate, findDates } from '@neramjs/natural'
 *
 * parseDate('lunch tomorrow at 1pm', { ref: '2026-12-10 09:00', zone: 'Asia/Kolkata' })
 * // { text: 'tomorrow at 1pm', index: 6, date: <2026-12-11 13:00>, grain: 'time', ambiguous: false }
 * findDates('fri 2–4pm or next mon')
 * ```
 *
 * English first. A language is an object with a `find(text, context)` method, so others can be added; see
 * `Language` and `Context`.
 */
import { neram, type Neram, type NeramInput } from 'neramjs'
import { Context, type Language, type NaturalResult } from './context.ts'
import { en } from './en.ts'

export { Context, hour24 } from './context.ts'
export type { Grain, Language, Meridiem, NaturalResult } from './context.ts'
export { en } from './en.ts'

export interface NaturalOptions {
  /** What "today" and "now" are. Default: now. A Neram brings its zone and locale. */
  ref?: NeramInput
  /** Zone the dates are in. Default: the ref's zone if it is a Neram, otherwise neram's default zone. */
  zone?: string
  /**
   * Locale for the first day of the week, the weekend, and the order of numeric dates (03/04 is 4 March in en-US,
   * 3 April in en-GB). Default: the ref's locale.
   */
  locale?: string
  /** First day of the week, 0 = Sunday. Default: the locale's. */
  weekStart?: number
  /** Read a day or time that has passed as the next one: "3pm" said at 5pm means tomorrow. Default true. */
  forwardDate?: boolean
  /** Default: English. */
  language?: Language
}

const MDY = /^(?:en|en-(?:US|PH|CA|AS|GU|MP|PR|UM|VI)|fil(?:-PH)?|es-US)(?:-u-|$)/i

function context(opts: NaturalOptions): Context {
  const isN = neram.isNeram(opts.ref)
  const zone = opts.zone ?? (isN ? (opts.ref as Neram).timezone() : undefined)
  const input = opts.ref ?? Date.now()
  let ref = zone === undefined ? neram(input) : isN ? (opts.ref as Neram).tz(zone) : neram(input, { zone })
  if (!ref.isValid()) throw new RangeError(`@neramjs/natural: invalid ref ${String(opts.ref)}`)
  if (opts.locale !== undefined) ref = ref.locale(opts.locale)
  if (opts.weekStart !== undefined) {
    if (!Number.isInteger(opts.weekStart) || opts.weekStart < 0 || opts.weekStart > 6) throw new RangeError('@neramjs/natural: weekStart must be 0 (Sunday) to 6 (Saturday)')
    ref = ref.weekStart(opts.weekStart)
  }
  return new Context(ref, opts.forwardDate ?? true, MDY.test(ref.locale()) ? 'MDY' : 'DMY')
}

/** Every date or range in the text, in order. */
export function findDates(text: string, opts: NaturalOptions = {}): NaturalResult[] {
  if (typeof text !== 'string') throw new TypeError('@neramjs/natural: findDates() needs a string')
  return (opts.language ?? en).find(text, context(opts))
}

/** The first date or range in the text, or null. */
export function parseDate(text: string, opts: NaturalOptions = {}): NaturalResult | null {
  return findDates(text, opts)[0] ?? null
}
