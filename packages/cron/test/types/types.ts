// Compile-time checks: `npm run typecheck`. Each @ts-expect-error must be an error, or tsc fails.
import { cron, Schedule, type Cron, type CronOptions } from '../../src/index.ts'
import type { Neram } from 'neramjs'

const opts: CronOptions = { tz: 'UTC' }
const c: Cron = cron('0 9 * * *', opts)
const isSchedule: boolean = c instanceof Schedule
const isoList: string[] = c.take(2, { from: '2026-12-01', as: 'iso' })
const epochs: number[] = c.take(2, { from: '2026-12-01', as: 'epoch' })
const tzName: string = c.take(1, { from: '2026-12-01', as: 'record' })[0].tz
const next: Neram | null = c.after('2026-12-01')
// @ts-expect-error the expression is required
cron()
// @ts-expect-error not an output format
c.take(2, { as: 'HH:mm' })
export { isSchedule, isoList, epochs, tzName, next }
