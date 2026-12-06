/**
 * @neramjs/recur: RFC 5545 repeat rules (RRULE, RDATE, EXDATE, all-day events) in any time zone.
 * Cron schedules are in @neramjs/cron.
 *
 * ```js
 * import { rrule } from '@neramjs/recur'
 *
 * rrule({ freq: 'weekly', byDay: ['MO', 'WE', 'FR'], dtstart: '2026-12-07 09:00', tz: 'Asia/Kolkata' }).take(3, { as: 'local' })
 * ```
 */
import { INTERNAL_VERSION } from 'neramjs/internal'

// The neramjs internals this package builds on change shape only with INTERNAL_VERSION. Fail loudly on a mismatch
// rather than give wrong dates.
if (INTERNAL_VERSION !== 1) {
  throw new Error(`@neramjs/recur needs a neramjs version with internals v1, but the installed neramjs has v${INTERNAL_VERSION}. Install matching versions of neramjs and @neramjs/recur.`)
}

export { RRule, rrule, parseRRule } from './rrule.ts'
export type { ByDay, Frequency, RRuleJSON, RRuleOptions, RRuleOverride, RRuleOverrideJSON, Weekday } from './rrule.ts'
export { Schedule } from 'neramjs/internal'
export type { As, Formatter, Instance, OccurrenceRecord, Out, OutputFormat, OutputMap } from 'neramjs/internal'
