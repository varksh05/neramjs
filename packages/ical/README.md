# @neramjs/ical

Read and write iCalendar (`.ics`) files with [neramjs](https://www.npmjs.com/package/neramjs) dates.

- **Reads** `VEVENT`s from Google Calendar, Outlook, Apple Calendar and anything else that follows RFC 5545: folded
  lines, escaping, parameters, all-day (`VALUE=DATE`), UTC, zoned and floating times.
- **Repeating events** become [`@neramjs/recur`](https://www.npmjs.com/package/@neramjs/recur) rules. A moved
  occurrence (`RECURRENCE-ID`) becomes a recur move, so it keeps its link to the occurrence it replaces.
- **Time zones**: `TZID`s become IANA names, Windows names like `W. Europe Standard Time` included. Custom
  `VTIMEZONE`s are matched to the IANA zone with the same offsets.
- **Writes** files with IANA zone names, optionally with full `VTIMEZONE` blocks.
- Never throws on bad content: what it can't read is skipped and listed in `warnings`.

```bash
npm i neramjs @neramjs/recur @neramjs/calendar @neramjs/ical
```

```js
import { parseICS, expand, toICS } from '@neramjs/ical'

const cal = parseICS(text)
for (const o of expand(cal, '2026-12-01', '2027-01-01')) {
  console.log(o.start.format('ddd D MMM HH:mm'), o.event.summary)
}

toICS([
  { summary: 'Standup', start: '2026-12-07 09:00', zone: 'Asia/Kolkata', duration: 'PT15M', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' },
], { vtimezone: true })
```

This version reads `VEVENT` only; `VTODO`, `VJOURNAL` and `VFREEBUSY` are skipped with a warning, and alarms
(`VALARM`) are not kept.

Docs: [neramjs.dev/docs/ical](https://neramjs.dev/docs/ical/). MIT licence.
