# @neramjs/calendar

Month grids for calendar UIs, and facts about time zones, built on [neramjs](https://www.npmjs.com/package/neramjs).

- `monthGrid()`: a month as weeks × days, with leading and trailing days, today, weekends and week numbers, in any
  zone and locale. Each day is a neramjs `Interval`, so a 23-hour DST day is 23 hours long.
- `zoneInfo()`: a zone's offset, whether daylight saving is on, and the previous and next clock changes.
- `transitions()`: every offset change in a range.
- `isValidZone()` and `isValidLocale()`, which never throw.

```bash
npm i neramjs @neramjs/calendar
```

```js
import { monthGrid, zoneInfo, transitions } from '@neramjs/calendar'

const grid = monthGrid('2026-12-10', { locale: 'en-GB' }) // Monday first
grid.weekdays.map((w) => w.short)    // ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
grid.weeks[0].map((d) => d.day)      // [30, 1, 2, 3, 4, 5, 6]
grid.weeks[0][0].inMonth             // false

zoneInfo('America/New_York', '2026-12-10').next?.wallBefore // '2027-03-14T02:00:00'

transitions('Europe/London', '2026-01-01', '2027-01-01').map((t) => t.direction) // ['forward', 'back']
```

Offsets and daylight-saving dates come from the time-zone database in the runtime's `Intl`, read through neramjs.
Day names come from the runtime's `Intl`; week starts and weekends from neramjs's built-in CLDR table.

Docs: [neramjs.dev/docs/calendar](https://neramjs.dev/docs/calendar/). MIT licence.
