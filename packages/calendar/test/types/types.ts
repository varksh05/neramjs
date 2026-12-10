// Compile-time checks: `npm run typecheck`. Each @ts-expect-error must be an error, or tsc fails.
import { monthGrid, zoneInfo, transitions, isValidZone, isValidLocale, type MonthGrid, type CalendarDay, type Transition, type ZoneInfo } from '../../src/index.ts'
import { neram, type Interval, type Neram } from 'neramjs'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
const expect = <T extends true>() => {}

const grid: MonthGrid = monthGrid('2026-12-10', { zone: 'UTC', locale: 'en-GB', weekStart: 1, fixedWeeks: true, weekend: [0, 6], now: new Date() })
monthGrid(neram())
const day: CalendarDay = grid.weeks[0][0]
expect<Equal<typeof day.date, Neram>>()
expect<Equal<typeof day.interval, Interval>>()
expect<Equal<typeof grid.next, () => MonthGrid>>()
// @ts-expect-error read-only
day.inMonth = false
// @ts-expect-error weekStart is a number
monthGrid('2026-12-10', { weekStart: 'mon' })
// @ts-expect-error unknown option
monthGrid('2026-12-10', { firstDay: 1 })

const info: ZoneInfo = zoneInfo('Asia/Kolkata', '2026-12-10', { searchYears: 5 })
expect<Equal<typeof info.next, Transition | null>>()
expect<Equal<typeof info.daylightOffset, number | null>>()
const list: Transition[] = transitions('Europe/Paris', '2026-01-01', neram('2027-01-01'))
expect<Equal<(typeof list)[number]['direction'], 'forward' | 'back'>>()
const ok: boolean = isValidZone(undefined) && isValidLocale(42)
export { ok }
