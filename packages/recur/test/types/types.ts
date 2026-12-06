// Compile-time checks: `npm run typecheck`. Each @ts-expect-error must be an error, or tsc fails.
import { rrule, type RRule, type RRuleOptions, type RRuleJSON, type RRuleOverride } from '../../src/index.ts'
import type { Neram } from 'neramjs'

const opts: RRuleOptions = { freq: 'weekly', byDay: ['MO'], dtstart: '2026-12-07 09:00', tz: 'UTC' }
const r: RRule = rrule(opts)
const json: RRuleJSON = r.toJSON()
const moved: RRuleOverride = { original: '2026-12-07 09:00', start: '2026-12-08 09:00', duration: { hours: 1 } }
const withMove: RRule = rrule({ ...opts, overrides: [moved] })
const movedFrom: string | undefined = withMove.all({ limit: 2, as: 'record' })[1].original
const isoList: string[] = r.take(2, { from: '2026-12-01', as: 'iso' })
const epochs: number[] = r.take(2, { from: '2026-12-01', as: 'epoch' })
const next: Neram | null = r.after('2026-12-01')
const tzName: string = r.take(1, { from: '2026-12-01', as: 'record' })[0].tz
// @ts-expect-error freq is required
rrule({ dtstart: '2026-01-01' })
// @ts-expect-error not an output format
r.take(2, { as: 'HH:mm' })
export { json, movedFrom, isoList, epochs, next, tzName }
