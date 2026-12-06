# Changelog

## 0.1.0 (unreleased)

First release.

- `createSlotEngine(config)`: slots from opening hours in any time zone, with breaks, per-window slot lengths and
  labels, holidays, special dates, temporary and permanent `periods`, `blocked` ranges, `minNotice` and `maxAdvance`.
- Queries: `slots(from, to)`, `slots(from, { limit })`, `count()`, `next()`, `check()`, `isSlot()`, `hoursOn()`, with
  bookings as a list or prepared once with `prepare()`. `as` takes the same formats as `neramjs/recur`.
- Sync: `engine.config` (normalised JSON) and `engine.version`, and `verify()` for booking requests, which adds the
  reasons `stale-config` and `mismatch`.
- Validation: `validateConfig()` and `SlotConfigError` list every problem with its path, including unknown keys
  (with suggestions) and settings that are almost certainly mistakes.
- Full TypeScript types, ESM and CommonJS builds, and a JSON Schema at `@neramjs/slots/schema.json`.
