# Changelog

## 0.1.0 — 2026-12-10

First release: natural-language dates from the neramjs roadmap, English first.

- `parseDate(text, opts)` returns the first date or range in the text; `findDates(text, opts)` returns them all.
  Each result has the matched `text`, its `index`, a `date` or an `interval`, a `grain`, and `ambiguous`.
- Understands days (today, tomorrow, weekdays with this, next, last and coming), relative times (in 3 days,
  2 hours ago, a fortnight from now), clock times (3pm, 15:45, noon, at 9), parts of the day (tomorrow morning,
  tonight), calendar dates (dec 25, 25th of December, 03/04 in the locale's order, ISO), periods (next week, this
  weekend, in march), edges (end of month, start of next week), and ranges (fri 2–4pm, between 2 and 4pm,
  mon to wed, dec 24-26).
- Options: `ref`, `zone`, `locale`, `weekStart`, `forwardDate` (default on: a time that has passed means the next
  one) and `language`.
- Languages plug in: `Language` and `Context` are exported, with `en` as the built-in one.
