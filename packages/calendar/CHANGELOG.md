# Changelog

## 0.1.0 — 2026-12-10

First release: the Calendar / Info API from the neramjs roadmap, in its own package because neramjs core is at its
size limit.

- `monthGrid(date, { zone, locale, weekStart, fixedWeeks, weekend, now })`: weeks × days for calendar UIs. Each day
  has its `Interval`, a stable `key`, and `inMonth`, `isToday` and `isWeekend`. Weekday headers and week numbers
  included; `previous()` and `next()` step a month.
- `zoneInfo(zone, at?)`: offset, abbreviation, name, `isDST`, `usesDST`, the standard and daylight offsets, and the
  previous and next offset changes.
- `transitions(zone, from, to)`: every offset change in a range, with the wall-clock readings either side.
- `isValidZone(zone)` and `isValidLocale(locale)`, which never throw.
