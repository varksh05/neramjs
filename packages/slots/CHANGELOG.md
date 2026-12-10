# Changelog

## 0.3.3 — 2026-12-10

- Works with neramjs 0.5.0: the `neramjs` peer dependency now allows `^0.5.0` as well. A neramjs `Interval` works as a booking, and `freeTime()` ranges become intervals with `neram.interval(start, end)`; a test now covers both. No code changes.

## 0.3.2 — 2026-12-10

- Works with neramjs 0.4.0: the `neramjs` peer dependency now allows `^0.4.0` as well. No code changes.

## 0.3.1 — 2026-12-10

- Types: a resource in `createResourceEngine()` now accepts `holidays`, `dates`, `periods` and `blocked`, as the
  docs say and as it already did at runtime. TypeScript rejected them before. The four keys are a new exported
  type, `DateExceptions`, shared by `SlotConfig` and `ResourceSpec`. No runtime changes.

## 0.3.0 — 2026-12-07

What was planned as 0.3.0 (resources and the booking lifecycle) and 0.4.0 (recurring availability), in one release.

- `createResourceEngine(config, { rrule? })`: several resources (staff, rooms, courts, bays), each with its own
  schedule (anything a slot config takes), and `services` with a `duration`, an `after` clean-up time and a `label`.
  `slots(service, …)`, `next()`, `check()` and `verify()`, which picks a resource by `assign: 'first'` (config order)
  or `'least-busy'` (fewest booked minutes that day). Bookings are `{ resource, start, end, service? }`.
  `hoursOn(resource, date)`, `engineFor(resource)`, `config`, `version`. `validateResourceConfig()` lists problems,
  with paths under the resource they belong to. A separate export (about 2.1 KB).
- The booking lifecycle: `hold(engine, request, { now, bookings, ttl, id })`, `confirm()`, `cancel()`,
  `reschedule()` and `active()`, on plain records with `status: 'held' | 'confirmed' | 'cancelled'`. A lapsed hold
  stops counting and can't be confirmed (`'expired'`). Works with either engine. A separate export (about 0.8 KB).
- `recurring`: RRULE repeat rules that give their days their own `hours`, close them, or add `breaks`. Needs `rrule`
  from @neramjs/recur, passed as `createSlotEngine(config, { rrule })` and `validateConfig(config, { rrule })`. A
  later rule wins on a day two rules hit; `dates` and `holidays` beat rules, and rules beat `periods`. `hoursOn()`
  names the rule as `recurring`. `hours` is optional with rules.
- The JSON Schema covers `recurring`, and describes the resource config as `#/$defs/resourceConfig`.
- `createSlotEngine` grows to 11.6 KB min+gzip (from 10.5 KB), for `recurring`.
- Configs that use none of these keep their `version` and behave as before.

## 0.2.0 — 2026-12-07

- `capacity`: places per slot, at the top of the config, on a window, or in `dates` and `periods`. A number, or places
  per type such as `{ standard: 150, vip: 20 }`.
- Bookings take `seats` (default 1) and `type`. `check()`, `slots()`, `count()`, `next()` and `verify()` take `seats`
  and `type` options.
- Slots and check results have `capacity` and `remaining` when the config uses capacity. A `type` the slot doesn't
  have gives the reason `invalid`.
- `duration` per query, in `slots()`, `count()`, `next()`, `check()` and `verify()`, for services of different
  lengths on one schedule. Start times stay on the window's `step`; a slot never runs past its window or into a break.
- `duration` can be left out of a config that sets `step`: slots are then one step long.
- A `step` shorter than `duration` is allowed (it was a config problem): slots start every step and overlap.
- A piece of a window between breaks that is too short for the window's slots is now kept, so a shorter `duration`
  can use it. Configs with such a piece get a new `version`; others keep theirs.
- Overnight windows: a range that ends before it starts runs into the next day (`'22:00-06:00'`), and belongs to the
  day it opens, for holidays, `dates`, `periods` and breaks. `hoursOn()` marks such a window `nextDay: true`, and
  lists the part of yesterday's window that runs into the day as `carriedOver`. A window that runs into the next
  day's first window is a config problem. The normalised config writes times after midnight past 24 (`'22:00-26:00'`).
- `sessions`: shows, classes and events at set times, each one slot with its own start, `duration`, `label`, `id` and
  `capacity`. They can overlap, sit next to weekly `hours` or replace them (`hours` is optional with sessions).
  Holidays, closed `dates` and `blocked` ranges apply; breaks don't cut them. Bookings can name a session
  (`{ session: id, seats, type }`); `check()` and `verify()` take a `session` option; slots and check results carry
  `session`; `hoursOn()` lists the day's `sessions`.
- `salesOpen`: when booking opens, at the top of the config, on a window, in `periods` or on a session. Before it,
  `check()` gives the new reason `'not-on-sale'`; `slots()`, `count()` and `next()` leave the slot out, and
  `includeTaken` lists it with `notOnSale: true`. `hoursOn()` and the normalised config show it with its offset.
- `freeTime(engine, from, to, options)`: free time as ranges, ignoring the slot grid: opening hours and sessions
  minus breaks, blocked ranges and bookings, within `minNotice` and `maxAdvance`. With capacity, time is free while
  `seats` places of `type` are left. A separate export, so apps that don't use it don't carry it.
- `Reason` gains `'not-on-sale'`, given only to configs that set `salesOpen`. TypeScript code with an exhaustive
  `switch` over `Reason` needs a case for it.
- A range that starts and ends at the same time (`'09:00-09:00'`) is a config problem, as a reversed range was.
- Configs that use none of these keep their `version` and behave as before.
- A `funding` link to GitHub Sponsors, shown on npm and by `npm fund`. (0.1.1 had only this change and was never
  published.)

## 0.1.0 — 2026-12-06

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
