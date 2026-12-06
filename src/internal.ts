/**
 * NOT PUBLIC API. Building blocks shared with @neramjs/recur and @neramjs/cron: the zone maths and calendar helpers
 * neramjs itself uses, and the Schedule base class both build on, so there's one copy of each. These may change in
 * any release: those packages pin a matching neramjs range. Don't import this in your own code.
 */
export { civilFromDays, dayOfYear, daysInMonth, daysInYear, weekOfYear, weeksInYear } from './calendar.ts'
export { formatList } from './intl.ts'
export { localeData, ordinal } from './locale.ts'
export { normalizeZone, utcFromParts, wallOfMs, wallToEpoch, type Wall } from './zone.ts'
export { Schedule } from './schedule.ts'
export type { As, Formatter, Instance, OccurrenceRecord, Out, OutputFormat, OutputMap } from './schedule.ts'

/** Bumped whenever anything above changes shape, so @neramjs/recur and @neramjs/cron can say clearly that versions don't match. */
export const INTERNAL_VERSION = 1
