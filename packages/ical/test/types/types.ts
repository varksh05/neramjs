// Compile-time checks: `npm run typecheck`. Each @ts-expect-error must be an error, or tsc fails.
import { parseICS, toICS, expand, occurrences, resolveZone, type ICalendar, type ICalEvent, type ICalEventInput, type Occurrence } from '../../src/index.ts'
import type { Neram } from 'neramjs'
import { rrule, type RRule } from '@neramjs/recur'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
const expect = <T extends true>() => {}

const cal: ICalendar = parseICS('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', { zone: 'UTC' })
const ev: ICalEvent = cal.events[0]
expect<Equal<typeof ev.start, Neram>>()
expect<Equal<typeof ev.rrule, RRule | undefined>>()
// Parsed events and calendars can be written back as they are.
const asInput: ICalEventInput = ev
toICS(cal, { vtimezone: true, now: new Date(), prodId: '-//me//EN' })
toICS([asInput, { start: '2026-12-10 09:00', duration: { minutes: 30 }, rrule: 'FREQ=DAILY' }, { start: new Date(), rrule: rrule('FREQ=DAILY', { dtstart: '2026-12-10' }) }])
const occ: Occurrence[] = expand(cal, '2026-12-01', '2027-01-01')
occurrences(ev, new Date(), Date.now())
const zone: string | undefined = resolveZone('W. Europe Standard Time')
// @ts-expect-error a start is required
toICS([{ summary: 'no start' }])
// @ts-expect-error not an option
toICS([], { timezones: true })
export { occ, zone }
