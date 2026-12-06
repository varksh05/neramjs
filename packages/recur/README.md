# @neramjs/recur

RFC 5545 repeat rules in any time zone: the rules behind Google Calendar, Outlook and iCalendar (`.ics`) files.

- `RRULE`, `RDATE` and `EXDATE`, all-day events, and moved occurrences (`RECURRENCE-ID`)
- the right dates across daylight saving, in every IANA zone
- iCalendar text in and out, plain JSON for your database, and readable text such as "every week on Monday"

Dates and zones come from [neramjs](https://www.npmjs.com/package/neramjs). For cron schedules, use
[@neramjs/cron](https://www.npmjs.com/package/@neramjs/cron).

```bash
npm i neramjs @neramjs/recur
```

```js
import { rrule, parseRRule } from '@neramjs/recur'

const standup = rrule({ freq: 'weekly', byDay: ['MO', 'WE', 'FR'], dtstart: '2026-12-07 09:00', tz: 'Asia/Kolkata' })
standup.take(2, { from: '2026-12-01', as: 'local' })      // ['2026-12-07T09:00:00', '2026-12-09T09:00:00']
standup.between('2026-12-01', '2027-01-01', { as: 'iso' }) // every date in December, as UTC ISO strings
standup.after('2026-12-07 10:00')                          // the next one, as a neramjs value
standup.toString()                                         // iCalendar text: DTSTART;TZID=...\nRRULE:...
standup.toJSON()                                           // plain JSON to store; rrule(json) gives it back

rrule(parseRRule('DTSTART;TZID=Asia/Kolkata:20261207T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR')) // from iCalendar text
```

`as` picks how dates come back: `'neram'` (the default), `'date'`, `'epoch'`, `'unix'`, `'iso'`, `'zoned'`,
`'local'`, `'record'`, or a function.

**Docs:** [Recurring events](https://neramjs-website.vercel.app/docs/recurrence/) ·
[Storing rules in a database](https://neramjs-website.vercel.app/docs/storing-rules/)

## Script tag

```html
<script src="https://cdn.jsdelivr.net/npm/neramjs/dist/neram.global.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@neramjs/recur/dist/recur.global.js"></script>
<script>
  neram.recur.rrule({ freq: 'daily', dtstart: '2026-12-07 09:00', tz: 'Asia/Kolkata' }).take(3)
</script>
```

Load `neram.global.js` first: the script build uses that copy of neramjs instead of bundling its own.

## Versions

`@neramjs/recur` uses building blocks inside neramjs, so install matching versions: `@neramjs/recur` 0.3 needs
`neramjs` 0.3. A mismatch throws a clear error when the package loads, rather than giving wrong dates.

## License

MIT
