// Compile-time checks: `npm run typecheck`. Each @ts-expect-error must be an error, or tsc fails.
import { parseDate, findDates, Context, en, hour24, type Language, type NaturalResult, type Grain } from '../../src/index.ts'
import { neram, type Interval, type Neram } from 'neramjs'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
const expect = <T extends true>() => {}

const r = parseDate('tomorrow at 3pm', { ref: new Date(), zone: 'Asia/Kolkata', locale: 'en-GB', weekStart: 1, forwardDate: false, language: en })
expect<Equal<typeof r, NaturalResult | null>>()
if (r) {
  expect<Equal<typeof r.date, Neram | undefined>>()
  expect<Equal<typeof r.interval, Interval | undefined>>()
  expect<Equal<typeof r.grain, Grain>>()
  // @ts-expect-error results are read-only
  r.text = 'x'
}
const all: NaturalResult[] = findDates('fri 2-4pm', { ref: neram() })
const lang: Language = { code: 'xx', find: (_text: string, ctx: Context) => [{ text: '', index: 0, date: ctx.day(1), grain: 'day', ambiguous: false }] }
hour24(3, 'pm')
// @ts-expect-error not a meridiem
hour24(3, 'evening')
// @ts-expect-error not an option
parseDate('today', { reference: new Date() })
export { all, lang }
