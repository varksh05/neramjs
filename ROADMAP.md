# neramjs roadmap

Where neramjs is going after 0.3.3. Each release builds on the one before it.

**Now:** 0.4.0 (parsing and weeks) and 0.5.0 (intervals) are released, both on 10 December 2026. Next up: 0.6.0, the Calendar / Info API, after deciding on the core size limit.

| Priority | Feature | Release | Where | Status |
|---|---|---|---|---|
| P0 | Advanced parsing | 0.4.0 | core | ✅ released |
| P1 | Advanced week calculations | 0.4.0 | core | ✅ released |
| P0 | Interval API | 0.5.0 | core | ✅ released |
| P1 | Interval intersection and splitting | 0.5.0 | core | ✅ released |
| P1 | Calendar / Info API | 0.6.0 | core | planned |
| P2 | iCalendar import/export | 0.7.0 | `@neramjs/ical` | planned |
| P2 | Natural-language date parsing | 0.8.0 | `@neramjs/natural` | planned |

## Ground rules

- **Core size limit.** Core is 15.2 KB gzipped after 0.4.0. `scripts/check-package.mjs` fails above 17 KB gzipped. Anything that doesn't fit goes in its own package, like `@neramjs/recur`, `@neramjs/cron` and `@neramjs/slots`.
- **Same API style.** Immutable, zero dependencies, and Day.js or Luxon names wherever one already exists.
- **Tests for every feature.** Round-trip tests, DST edge cases, the partial-Intl tests (`test/degraded-intl.test.ts`) and real browsers (`npm run test:browsers`).
- **Docs.** Each release gets a page on neramjs.dev.
- **Add-on peer ranges.** On 0.x, `^0.4.0` doesn't include 0.5.0, so every minor release of neramjs also needs patch releases of recur, cron and slots that widen their `neramjs` peer range.

## 0.4.0: Advanced parsing and week calculations (core) ✅ released 2026-12-10

These ship together because both use the week maths in `src/calendar.ts`. Shipped with `@neramjs/recur` 0.3.3, `@neramjs/cron` 0.3.3 and `@neramjs/slots` 0.3.2, whose `neramjs` peer range now allows `^0.4.0`. Docs: [Weeks](https://neramjs.dev/docs/weeks), [Parsing](https://neramjs.dev/docs/parsing).

### Parsing (`src/parse.ts`)

- [x] Format strings parse every token that formatting supports: `W/WW`, `w/ww`, `GGGG/gggg`, `E`, `d`, `Q`, `DDD/DDDD`, `S{4,9}`.
- [x] ISO week dates (`2026-W50-3`) and day-of-year dates (`2026-344`).
- [x] Email and HTTP dates (`Thu, 10 Dec 2026 10:00:00 GMT`) get their own parser instead of going through `Date.parse`.
- [x] `fallback: false` option, also settable with `neram.config()`, turns off the `Date.parse` fallback so results are the same in every engine.
- [x] Test: for every format token, format a date and parse it back to the same date.

### Weeks (`src/neram.ts`)

- [x] `week()`, `isoWeek()`, `weekYear()` and `isoWeekYear()` can be set, not only read.
- [x] `weeksInYear()` using the locale's own week rules, plus `weeksInWeekYear()` and `isoWeeksInISOWeekYear()`.
- [x] `weekOfMonth()`.
- [x] Check that `startOf('isoWeek')` and `endOf('isoWeek')` work.

## 0.5.0: Interval API, with intersection and splitting (core) ✅ released 2026-12-10

- [x] `neram.interval(start, end)`, `neram.interval(start, duration)`, `Interval.after()`, `Interval.before()` and `d.until(end)` return an `Interval`: immutable, half-open `[start, end)`, with an `invalidReason` when the end comes before the start.
- [x] Questions: `contains`, `isBefore`, `isAfter`, `overlaps`, `abutsStart`, `abutsEnd`, `engulfs`, `equals`, `isEmpty`, `length(unit)`, `toDuration()`, `count(unit)`.
- [x] Combining: `intersection`, `union`, `difference`, `set`.
- [x] Splitting: `splitBy(duration)`, `splitAt(...dates)`, `divideEqually(n)`. Splitting by days or months follows the calendar, so a DST day isn't cut into fixed 24-hour pieces.
- [x] Lists of intervals: `Interval.merge(list)` and `Interval.xor(list)`. Free gaps are `hours.difference(...bookings)` (Luxon's name), so the planned `Interval.subtract(list, from)` was dropped.
- [x] Read and write ISO 8601 interval text: `start/end`, `start/P1W`, `P1W/end`.
- [x] Text for people: `format(fmt, separator)` and `toLocaleString()`, which uses `Intl.DateTimeFormat#formatRange` ("Dec 10 – 12, 2026").
- [x] `@neramjs/slots` and intervals: **not rebuilt** on `Interval`. Its private `Intervals` class is a sorted typed-array index with seats, ticket types and session holds that answers overlap checks by binary search; one `Interval` object per booking would make slot checks slower without removing code. Instead, an `Interval` already works as a slots booking (it has `start` and `end`), and `freeTime()` ranges become intervals with `neram.interval(start, end)`. A slots test covers both.
- [x] Docs: [Intervals](https://neramjs.dev/docs/intervals).
- [x] Released with `@neramjs/recur` 0.3.4, `@neramjs/cron` 0.3.4 and `@neramjs/slots` 0.3.3, which allow `neramjs ^0.5.0`.

Core is 16.8 KB gzipped with intervals, close to the 17 KB limit. 0.6.0 needs either a smaller footprint or a decision on the limit.

## 0.6.0: Calendar / Info API (core)

- [ ] `neram.months()`, `neram.weekdays()`, `neram.weekInfo(locale)` and `neram.isValidZone(zone)`.
- [ ] `neram.zoneInfo(zone, at?)`: the current offset, whether the zone uses DST, and the next offset change (found by binary search over `offsetAt`).
- [ ] `neram.monthGrid(date, { weekStart, fixedWeeks })`: weeks × days for calendar UIs, each day marked as inside or outside the month. Returns `Interval`s from 0.5.0.

## 0.7.0: `@neramjs/ical` (new package)

- [ ] Read and write `VCALENDAR` and `VEVENT`, with the text-format rules: line folding, escaping, parameters, `VALUE=DATE`.
- [ ] Recurring events use `@neramjs/recur`. A moved occurrence (`RECURRENCE-ID`) becomes a recur move instead of an `EXDATE` + `RDATE` pair.
- [ ] Time zones: on import, map `TZID` to an IANA name, Windows names like `India Standard Time` included. On export, write IANA names, with full `VTIMEZONE` blocks as an option.
- [ ] `VEVENT` first; `VTODO` and `VFREEBUSY` later.
- [ ] Test with files exported from Google Calendar, Outlook and Apple Calendar.

## 0.8.0: `@neramjs/natural` (new package)

- [ ] English first: "today", "tomorrow", "next mon", "in 3 days", "3pm", "noon", "end of month", "fri 2–4pm".
- [ ] Returns `{ date | interval, matched text, ambiguous }`, worked out from a reference date and zone.
- [ ] Built so more languages can be added; Tamil is a natural next one.

## Why this order

Parsing and weeks are small core changes that need nothing else. `Interval` is what intersection and splitting, the slots rebuild, the month grid and ranges like "fri 2–4pm" all build on. `@neramjs/ical` needs both recur and intervals. Natural-language parsing is the most work for the least benefit to core, so it comes last.
