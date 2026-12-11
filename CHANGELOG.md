# Changelog

## Unreleased

One breaking change, to parsing. The other changes alter results only for dates before standard time, or add an option.

- **Breaking: text neram doesn't recognise is invalid by default.** Text without a format that isn't ISO 8601,
  RFC 9557 or an email/HTTP date no longer goes to `Date.parse`, so `neram('12/10/2026')` is invalid instead of
  silently 10 December. `fallback` now defaults to `false`. To keep the old behaviour, pass `{ fallback: true }` or
  set `neram.config({ fallback: true })`; better, give a format: `neram('12/10/2026', 'DD/MM/YYYY')`.
- **Offsets keep their seconds.** Before standard time, zones kept local mean time, with offsets such as `-04:16:48`.
  neram used to round these to the minute, so old dates could be up to 59 seconds off. Now
  `neram.tz('1903-03-09 23:42', 'America/Argentina/Ushuaia')` is `03:58:48Z`, as in Temporal, and month arithmetic
  across such a change keeps the wall time. `utcOffset()` gives a fraction of a minute for these (`-256.8`); `Z` and
  `ZZ` write the seconds (`-04:16:48`), and ISO text, fixed-offset zones and `utcOffset('-04:16:48')` read them.
  Offsets in whole minutes, which every zone uses today, are written as before. Wall times now match `Intl` to the
  second in every zone from 1800 to 1970.
- **New `numerals` option** for `format()`, per call or in `neram.config()`: `'locale'` writes token digits in the
  locale's own numerals, as `Intl` and the `L` tokens already do (`'٤ ديسمبر'` in `ar-EG`, not `'4 ديسمبر'`). The default,
  `'latn'`, keeps 0-9, so formats such as `YYYY-MM-DD` stay machine-readable. `X` and `x` always use 0-9. New
  `FormatOptions` and `Numerals` types.

## 0.5.0 — 2026-12-10

Intervals, the second step of [ROADMAP.md](ROADMAP.md).

- **New `Interval`:** a span of time from `start` up to, but not including, `end`. Make one with
  `neram.interval(start, end)`, `neram.interval(start, 'PT2H')`, ISO 8601 text (`'2026-12-10T09:00Z/PT2H'`),
  `Interval.after(start, length)`, `Interval.before(end, length)` or `d.until(end)`. An end given as text without an
  offset is read in the start's zone. Invalid intervals say why in `invalidReason`.
- Questions: `contains`, `isBefore`, `isAfter`, `overlaps`, `abutsStart`, `abutsEnd`, `engulfs`, `equals`, `isEmpty`,
  `length(unit, float?)`, `toDuration()` and `count(unit)`.
- Combining: `intersection`, `union`, `difference(...others)` for free time, and `set({ start, end })`.
  `Interval.merge(list)` joins overlapping and touching intervals; `Interval.xor(list)` keeps time covered once.
- Splitting: `splitBy(length)`, `splitAt(...dates)` and `divideEqually(n)`. Calendar lengths follow the calendar:
  months from 31 January give 28 February, then 31 March, and days across a DST change are 23 or 25 hours.
- Text: `toISO()` (reads back), `format(fmt, separator)`, and `toLocaleString()` with `Intl`'s `formatRange`
  ("Dec 10 – 12, 2026"). `toJSON()` is the ISO text.
- New exports: `Interval`, `interval`, `isInterval` and the `IntervalInvalidReason` type.

## 0.4.0 — 2026-12-10

Parsing and week calculations, the first step of [ROADMAP.md](ROADMAP.md).

- **Parsing without a format:**
  - ISO 8601 week dates (`2026-W50-3`, `2026W503`, `2026-W50`) and ordinal dates (`2026-344`, `2026344`), with or
    without a time after them. An out-of-range week or day (`2025-W53`, `2026-366`) is invalid.
  - Email and HTTP dates: RFC 5322 (`Thu, 10 Dec 2026 10:00:00 +0530`, `GMT`, `UT`, US zone names), RFC 850
    (`Thursday, 10-Dec-26 10:00:00 GMT`) and asctime (`Thu Dec 10 10:00:00 2026`). These no longer go to
    `Date.parse`, so every engine reads them the same. A weekday that doesn't match the date makes them invalid.
  - New `fallback` option, per call or in `neram.config()`: `false` makes text neram doesn't recognise invalid
    instead of handing it to `Date.parse`. Default `true`, as before.
- **Parsing with a format:** `GGGG`, `gggg`, `W`, `WW`, `w`, `ww`, `E`, `d`, `Q`, `Qo`, `DDD`, `DDDD` and `S` up to
  nine digits now parse, so every date token `format()` writes can be read back. Locale week tokens use the locale's
  first day of the week, or `weekStart`. Fractions past milliseconds are cut, not rounded.
- **Weeks:**
  - `week(n)`, `isoWeek(n)`, `weekYear(n)` and `isoWeekYear(n)` set as well as get. Setting a week-year keeps the
    week number and weekday (week 53 becomes 52 in a year without one).
  - New `weeksInYear()`, `weeksInWeekYear()` and `isoWeeksInISOWeekYear()`.
  - New `weekOfMonth()`: the row (1-6) in a month calendar whose weeks start on the locale's first day.
- `npm run test:package` fails when core is over 17 KB gzipped. Core is about 15 KB.

## 0.3.3 — 2026-12-10

- The docs moved to https://neramjs.dev. The README, the docs badge and the package homepage now link there. No code
  changes.

## 0.3.2 — 2026-12-10

- `Duration#format`'s type comment listed a `W` (weeks) token that was never supported: weeks are folded into days
  before formatting, so `W` is printed as written. The comment now lists the real tokens. No code changes.

## 0.3.1 — 2026-12-06

- Add a `funding` link to GitHub Sponsors, shown on npm and by `npm fund`. No code changes.

## 0.3.0 — 2026-12-06

Repeat rules and cron move out of neramjs into their own packages, so apps that only need dates install less.

- **Breaking:** `neramjs/recur`, `neramjs/recur/min` and `neramjs/recur/global` are gone. Install the package you use:

  ```bash
  npm i @neramjs/recur   # rrule, parseRRule, RRule
  npm i @neramjs/cron    # cron, Cron
  ```

  ```diff
  - import { rrule, cron } from 'neramjs/recur'
  + import { rrule } from '@neramjs/recur'
  + import { cron } from '@neramjs/cron'
  ```

  The API and the answers are the same. On a page, load `neram.global.js` and then `recur.global.js` and/or
  `cron.global.js`; both add to `neram.recur`, as `neram.recur.global.js` did.
- New: [`@neramjs/slots`](packages/slots), booking slots from opening hours.
- `neramjs/internal` holds the building blocks these packages share. It isn't public API: it can change in any release.
- `neram.global.js` and `neram.min.js` are unchanged.

## 0.2.8 — 2026-12-05

- README: each badge has a dark version for GitHub's dark theme, like the logo and the browser grid.
  npm shows the light ones. No code changes.

## 0.2.7 — 2026-12-05

- README: badges with 4px corners instead of 6px. No code changes.

## 0.2.6 — 2026-12-05

- README: badges with small rounded corners (Badgely's new `radius` option) instead of full pills.
  No code changes.

## 0.2.5 — 2026-12-05

- README: the Badgely badges use their light theme everywhere, so they match npm's light page even when the
  reader's system is in dark mode. No code changes.

## 0.2.4 — 2026-12-05

- README: badges from [Badgely.dev](https://badgely.dev) (npm version, tests, TypeScript types, docs, license and a
  Star on GitHub button), replacing the Shields.io ones. No code changes.

## 0.2.3 — 2026-12-05

- README: the full word நேரம். as the logo, and a grid of supported browsers and Node versions.
- Every push is now tested in Chromium, Firefox and WebKit (Safari's engine) as well as Node. No code changes.

## 0.2.2 — 2026-12-05

- Faster time-zone offsets on a day neramjs hasn't seen yet: it now asks `Intl` for the offset alone
  (`timeZoneName: 'longOffset'`) instead of every date field. Converting a date on a new day is about 3× faster;
  dates on days already seen were already cached and stay as fast. Engines without `'longOffset'` use the old
  method. Offsets are unchanged: checked to the minute in every zone from 1800 to 2100.

## 0.2.1 — 2026-12-04

- The docs moved to https://neramjs-website.vercel.app; the README and the package homepage link there.
  No code changes.

## 0.2.0 — 2026-12-04

- `disambiguation` option for wall times that daylight saving skips or repeats, with Temporal's four values:
  `'compatible'` (the default, unchanged), `'earlier'`, `'later'` and `'reject'` (an invalid date).
  `neram.tz(input, zone, { disambiguation })` and `neram(input, { zone, disambiguation })`, for strings,
  custom formats, arrays and objects. Any other value throws `RangeError`.
- `neramjs/recur`: move single occurrences of a repeat rule with `overrides: [{ original, start, duration? }]`
  (RFC 5545 `RECURRENCE-ID`). The moved occurrence appears at its new time in every query, `count` still counts
  the original, `as: 'record'` adds `original`, and `instances()` uses the override's own `duration`. JSON keeps
  overrides; `toString()` writes them as `EXDATE` + `RDATE`.

## 0.1.0 — 2026-12-04

First release.

- Ships as ESM and CommonJS. `require('neramjs')` returns the `neram` function, as `require('dayjs')` does, and
  `require('neramjs/recur')` shares its copy. TypeScript types cover both, plus script-tag builds (`window.neram`).

- Day.js-compatible, immutable API: parse, get/set, add/subtract, startOf/endOf, diff, comparisons.
- IANA time zones and fixed offsets with DST handling that follows Temporal's "compatible" rule.
- Every `Intl` locale for names, localized formats (`L`…`LLLL`), week start and weekend.
- Relative time (`from`, `fromNow`, `to`, `toNow`) and `calendar()`.
- `Duration`: ISO 8601 parse/format, arithmetic, `normalize`, `humanize`, `format`, `toLocaleString`.
- Custom-format parsing with strict mode; impossible dates are invalid.
- Business days with holidays and locale weekends.
- ISO and locale week numbers, quarters, day of year, `round`, `clamp`, `durationTo`.
- RFC 9557 strings (`…+05:30[Asia/Kolkata]`) and Temporal interop.
- Day.js-style plugins via `neram.extend`.
- Day.js-compatible `localeData`: `neram.localeData(locale?)` and `d.localeData()` with `months()`,
  `monthsShort()`, `weekdays()`, `weekdaysShort()`, `weekdaysMin()` (pass a date for that date's name),
  `firstDayOfWeek()`, `meridiem()`, `ordinal()` and `week()`.
- `neramjs/recur`: RFC 5545 recurrence rules (RRULE, RDATE, EXDATE, all-day events) and cron schedules
  (5/6 fields, Quartz `L`/`W`/`#`), evaluated in any IANA zone with DST-safe wall-clock times. Query with
  `between`, `after`, `before`, `take`, `instances` (start/end for calendar views), and choose the output
  format: ISO, zoned ISO, local, epoch, Date, Neram or a database-ready record. Rules serialise to RFC 5545
  text or JSON and load back unchanged.
- Same results on server and browser: week rules (first day, weekend, week numbers) come from a built-in
  CLDR 48 table instead of `Intl.Locale#getWeekInfo`; Unicode spaces in localized output are normalized to
  plain spaces (`neram.config({ normalizeSpaces })`); relative time, lists and durations fall back to English
  where Intl lacks them; `neram.environment()` reports ICU/CLDR/tz versions and Intl features.
- Strict validation: impossible dates in objects and arrays, offsets beyond ±23:59 and empty zone names are rejected;
  `range()`, business days, durations, rule options and query limits reject values that cannot work instead of
  silently returning wrong results. Invalid durations (`isValid()`), symmetric rounding of fractional calendar
  amounts, and `with()` swapping `count` and `until`.
- CI on Node 20.19, 22 and 24 (Linux, macOS, Windows), package checks against the packed tarball, coverage, and a
  tag-driven release workflow publishing to npm with provenance.
- Zone names are always current IANA names: `Asia/Calcutta` (reported by V8 and ICU) becomes `Asia/Kolkata`,
  `Europe/Kiev` becomes `Europe/Kyiv`, and so on, when the runtime knows the new name.
