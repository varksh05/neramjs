/**
 * @neramjs/cron: cron schedules in any time zone, with the right runs across daylight saving.
 *
 * ```js
 * import { cron } from '@neramjs/cron'
 *
 * cron('0 9 * * MON-FRI', { tz: 'Asia/Kolkata' }).after('2026-12-04 10:00', { as: 'iso' })
 * ```
 */
import { INTERNAL_VERSION } from 'neramjs/internal'

// The neramjs internals this package builds on change shape only with INTERNAL_VERSION. Fail loudly on a mismatch
// rather than give wrong times.
if (INTERNAL_VERSION !== 1) {
  throw new Error(`@neramjs/cron needs a neramjs version with internals v1, but the installed neramjs has v${INTERNAL_VERSION}. Install matching versions of neramjs and @neramjs/cron.`)
}

export { Cron, cron } from './cron.ts'
export type { CronOptions } from './cron.ts'
export { Schedule } from 'neramjs/internal'
export type { As, Formatter, Instance, OccurrenceRecord, Out, OutputFormat, OutputMap } from 'neramjs/internal'
