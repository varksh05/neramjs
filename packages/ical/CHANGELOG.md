# Changelog

## 0.1.0 — 2026-12-10

First release: iCalendar import and export from the neramjs roadmap.

- `parseICS(text, { zone })`: `VEVENT`s with neramjs dates. Folded lines, escaping, quoted parameters, all-day,
  UTC, zoned and floating times, `DURATION`, organizers, attendees and categories. Properties it doesn't read, such
  as `X-…` extensions, are kept in `properties` and written back by `toICS()`. Never throws on bad content:
  problems are listed in `warnings`.
- Repeating events: `RRULE`, `EXDATE` and `RDATE` become an `@neramjs/recur` rule. Changed occurrences
  (`RECURRENCE-ID`) are kept in `exceptions`; moved ones become recur overrides, cancelled ones `EXDATE`s.
- `occurrences(event, from, to)` and `expand(calendar, from, to)`: the occurrences that overlap a range, with
  changed occurrences replaced by their own event.
- Time zones: `TZID`s become IANA names, including aliases, vendor prefixes (`/mozilla.org/…/Europe/Berlin`) and
  Windows names (`W. Europe Standard Time`). Custom `VTIMEZONE`s are matched to an IANA zone with the same offsets,
  with a warning. `resolveZone(tzid)` does this on its own.
- `toICS(calendar | events, { vtimezone, prodId, name, method, now })`: CRLF lines folded at 75 octets, IANA zone
  names, moves as `RECURRENCE-ID` events, and optional `VTIMEZONE` blocks (yearly rules where the zone has them).
