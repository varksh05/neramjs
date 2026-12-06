# Plan: @neramjs/slots

The complete plan for the package: what it is for, what's built, and every step to 1.0. Updated 7 December 2026 (0.3.0 built).

## Scope

> **@neramjs/slots works out when something can be booked: one schedule, or many resources, with capacity. It
> doesn't store bookings, sell seats or take payments.**

Everything in this plan answers one question: *when is this free, and who or what is free then?* That covers
appointments (salons, clinics, trainers), resources (rooms, courts, bays, screens), classes and seminars, and the
time side of events (showtimes, entry times, sales windows). Anything that answers a different question stays out:
choosing an exact seat, ticket prices, payments, emails and reminders, and storing bookings. A feature request
outside the scope gets a docs recipe instead of code.

**One package, a create function per kind of booking.** Everything goes into `@neramjs/slots`. No
`@neramjs/resources` package and no subpaths, but separate functions for separate jobs:

| Function | For | Release |
|---|---|---|
| `createSlotEngine(config)` | One schedule: a single doctor, a court, a class, a screen | 0.1 |
| `createResourceEngine(config)` | Several resources (staff, rooms, courts, bays) and services of different lengths | 0.3.0 |
| `hold`, `confirm`, `cancel`, `reschedule`, `active` | The booking lifecycle, for either engine | 0.3.0 |

Separate named exports let a bundler drop what an app doesn't import. Features switched on by config (capacity,
overnight windows) ship with the function that reads them, so they must stay small. Recurring rules need
@neramjs/recur, so the app passes `rrule` in and only apps that use them pay for it.

## Principles

- **Stateless and deterministic.** The same config, bookings and `now` give the same answer on any machine. No
  storage, no timers, nothing kept between calls. The app's database is the only record of bookings, and stopping
  two people taking the last place is the database's job (a transaction, or a Postgres exclusion constraint).
- **Plain-JSON config with a version.** Every feature is config, so `engine.config` and `engine.version` keep working
  for server/browser sync.
- **Old configs keep their version.** New keys are left out of the normalised JSON when unused, so upgrading never
  invalidates stored versions. Any exception is called out in the changelog.
- **Unused features cost nothing at runtime.** The engine checks the config once and takes today's fast path when a
  feature isn't used, as it does for capacity.
- **Every claim is tested.** Each feature gets a brute-force reference test, and every docs example runs in CI.

---

## Where things stand

| | Engine | Tests | README, changelog | Website | Committed | Released |
|---|---|---|---|---|---|---|
| 0.1: one schedule | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ 0.1.0 |
| 0.1.1: funding link | ✅ | — | ✅ | — | ✅ | ❌ skip: 0.2.0 replaces it |
| Capacity, also per ticket type | ✅ | ✅ 12 | ✅ | ✅ | ✅ | ✅ 0.2.0 |
| `duration` per query | ✅ | ✅ 9 | ✅ | ✅ | ✅ | ✅ 0.2.0 |
| Overnight windows | ✅ | ✅ 9 | ✅ | ✅ | ✅ | ✅ 0.2.0 |
| `sessions` | ✅ | ✅ 11 | ✅ | ✅ | ✅ | ✅ 0.2.0 |
| `salesOpen` | ✅ | ✅ 5 | ✅ | ✅ | ✅ | ✅ 0.2.0 |
| `freeTime()` | ✅ | ✅ 8 | ✅ | ✅ | ✅ | ✅ 0.2.0 |
| `createResourceEngine` | ✅ | ✅ 7 | ✅ | ✅ | ✅ | ✅ 0.3.0 |
| `hold`, `confirm`, `cancel`, `reschedule`, `active` | ✅ | ✅ 8 | ✅ | ✅ | ✅ | ✅ 0.3.0 |
| `recurring` (planned as 0.4.0) | ✅ | ✅ 8 | ✅ | ✅ | ✅ | ✅ 0.3.0 |

0.2.0 was published on 7 December 2026. 0.3.0 (resources, the lifecycle and recurring rules, so the planned 0.3.0
and 0.4.0 in one release) followed the same day; every check passes (124 tests from src and dist, typecheck,
package check, parity, bench). Also done:

- Website: the "By business" pages (8) on `createResourceEngine`; the Capacity, "Services of different lengths",
  Sessions, "Repeat rules" and "Holds and bookings" guides; "Late nights" on the opening-hours page and "Free time
  as ranges" on the listing page; changelog pages for every package, generated from each package's `CHANGELOG.md`.
- [examples/resources](examples/resources): six business configs, a server with holds (`hold`, `confirm`, `cancel`)
  and a client, all on `createResourceEngine`. The `createTeam` helper it replaced gave the same slots on all six
  configs.
- Tests that pin the version of 0.1 configs, and type tests for every 0.2.0 option.

## Size

Measured min+gzip, without neramjs, by `scripts/check-package.mjs`:

| Version | Size | Budget |
|---|---|---|
| 0.1.0 | 7.2 KB | 8,000 B |
| + capacity and `duration` | 8.3 KB (8,313 B) | 8,500 B |
| + overnight windows | 9.0 KB (8,978 B) | 9,500 B |
| + `sessions` | 10.2 KB (10,198 B) | 10,500 B |
| 0.2.0: + `salesOpen`, faster capacity | 10.5 KB (10,500 B) | 10,500 B |
| 0.3.0: + `recurring` | 11.6 KB (11,617 B) | 11,700 B |
| `freeTime()`, its own export | +0.6 KB (637 B) | 1,000 B, measured separately |
| `createResourceEngine`, its own export | +2.1 KB (2,093 B) | 2,200 B, measured separately |
| `hold`, `confirm`, `cancel`, `reschedule`, `active` | +0.8 KB (772 B) | 800 B, measured separately |

The budget was raised for capacity, to 9,500 B for overnight windows, then to 10,500 B for sessions (1.2 KB, more than
estimated: validation messages and the session path through `check`, `walk` and `hoursOn`). Decided for 0.2.0:
10,500 B for `createSlotEngine`, and `freeTime()` as its own export with its own 1,000 B budget. `salesOpen`,
`freeTime()`'s hook and the faster capacity code were fitted in by trimming, so `createSlotEngine` is exactly at its
budget: a 0.2.x fix that adds code needs trimming elsewhere or a higher budget. For 0.3.0, `recurring` (1.1 KB:
rule checks, the day cache, breaks in the normalised JSON) raised the budget to 11,700 B. Moving it out of
`createSlotEngine` would need a plug-in hook in the config reader; not worth it at this size.

---

## slots 0.2.0: the engine

Order of work: overnight windows, `sessions`, `salesOpen` and `freeTime()` (done), then the release work. Overnight is first
because it changes the most internals (windows that pass midnight); the others build on it.

### ✅ Capacity

Built. A number, or places per type (`{ standard: 150, vip: 20 }`), at the top, on a window, in `dates` and in
`periods`. Bookings carry `seats` (default 1) and `type`; queries take `seats` and `type`.

- Places are counted at the busiest moment of a slot (a step-function profile), not summed.
- A booking with a type takes places of that type; a booking without one takes a place from every type. A query
  with a type asks for that type; without one, a slot is free if any type has room. A type the slot doesn't have is
  the reason `'invalid'`.
- `capacity` and `remaining` are on slots and check results only when the config uses capacity. Configs without it
  keep their version and today's fast path.

✅ Speed follow-up done. `npm run bench:capacity` (a year of slots, 1,500 bookings, median of many runs):

| | Before | After |
|---|---|---|
| No capacity | 0.20 ms | 0.20 ms |
| `capacity: 4` | 0.45 ms | 0.35 ms |
| Places per type | 0.96 ms | 0.60 ms |
| `check()` ×1000, any config | 0.20–0.23 ms | unchanged |

`peak()` now starts from where the last search ended (slots come in time order) and falls back to a binary search,
and `room()` skips the per-type list for plain capacity. Counting only the asked-for type wasn't done: `slots()`
returns `remaining` for every type. A test checks that prepared bookings give the same answers in any query order.

### ✅ `duration` per query

Built. One engine per schedule; `step` sets the grid, each query gives the length.

- `duration` in `slots()`, `count()`, `next()`, `check()` and `verify()` (also on the verify request).
- `step` shorter than `duration` is allowed; `duration` can be left out when `step` is set.
- A piece of a window between breaks shorter than the window's slots is kept, so a shorter query can use it. Configs
  with such a piece get a new version (in the changelog).

### ✅ Overnight windows

Built. A window may end before it starts, meaning it ends the next day.

```js
hours: { daily: ['22:00-06:00'], 'fri-sat': ['18:00-02:00'] },
breaks: { daily: ['23:30-00:00'] }
```

- **A slot belongs to the day its window opens.** Holidays, `dates` and periods apply by that opening day: a
  holiday on 25 December closes the window that opens on the 25th, not the one that opens on the 24th.
- **At most 24 hours long**, and a window may not overlap the next day's first window: a config problem with its
  path, such as `hours.tue[0]: overlaps the 22:00-06:00 window that opens on Monday`.
- **`'24:00'`** is accepted as an end time (`'18:00-24:00'`), the same as midnight at the end of the day.
- **Hours past 24** (`'22:00-26:00'`), as in transit timetables, mean the next morning. The normalised config uses
  them, so a window cut by a break at midnight (`'24:00-26:00'`) reads back the same.
- **Breaks** may cross midnight too, and apply by the day the window opens.
- **Daylight saving:** times after midnight are placed on the next calendar date, so a skipped 02:30 is dropped and a
  repeated hour gives its first pass, as today.
- **`hoursOn(date)`** lists the windows that open that day, with `nextDay: true` on an end after midnight, and
  `carriedOver` for the part of yesterday's window that runs into today.
- Inside: `Window.end` may pass 1440 minutes. `walk()` starts one day early so yesterday's window is seen;
  `placeOf()` also looks at yesterday's overnight windows. Configs without overnight windows skip both.
- Tests: both daylight-saving changeover nights; a holiday on either side of midnight; a booking across midnight;
  `check()` and `slots()` agree for every minute of a year in New York, London, Lord Howe and Kolkata; random
  schedules against a minute-by-minute reference.
- Speed: a year of slots takes 0.27 ms for overnight hours, against 0.18 ms for the same hours in the day; configs
  without overnight windows are unchanged.
- Docs: a "Late nights" section on the opening-hours page and in the README. (A "Night shifts and late opening"
  example on the which-setup page was planned but not written; the opening-hours section covers it.)

### ✅ `sessions`: a list of fixed start times

For events at set times (showtimes, concerts, seminars, tours), a list is simpler than a `dates` window as long
as each show:

```js
createSlotEngine({
  tz: 'Asia/Kolkata',
  sessions: [
    { id: 'ss-0915', start: '2027-04-09T19:15', duration: 165, label: 'Space Saga', capacity: 180 },
    { id: 'co-2130', start: '2027-04-09T21:30', duration: 135, label: 'Comedy', capacity: { standard: 150, recliner: 24 } },
  ],
  minNotice: 'PT30M',   // sales close 30 minutes before each session
})
```

- Each session is one slot: its `start`, `duration`, `label` and `capacity` (falling back to the config's). `id` is
  optional and comes back on the slot, so bookings can point at a session.
- Sessions work alone (no `hours` needed) or next to weekly `hours`. Breaks don't cut them; a holiday closes them.
- Two sessions may overlap (two screens in one config); each counts only its own bookings by `id` when bookings
  carry `session`, otherwise by time.
- Built as planned, except inside: sessions are a separate sorted list merged into `walk()` in time order (by binary
  search, so the window pointers stay valid), not one-slot `dates` windows, so sessions and weekly hours share a day.
- Bookings by session (`{ session: id, seats, type }`) are held per session; bookings with times count by overlap.
  At one start time, `check()` takes the first session that fits; `session: id` asks about one.
- `hoursOn()` lists `sessions`; the normalised config writes starts with their offset (`'2027-04-09T19:15+05:30'`).
- Tests: 11, including a random reference (sessions, weekly hours and both kinds of booking).
- Speed: configs without sessions are unchanged (same time over 3,000 runs of a year of slots).
- Docs: the cinema page's `ticketsFor()` becomes `createSlotEngine({ sessions })`; the seminar example too.

### ✅ `salesOpen`: when booking opens

`maxAdvance` measures from now. Events also need a fixed time when booking opens:

```js
sessions: [{ start: '2027-05-12T20:00', duration: 180, capacity: 2000, salesOpen: '2027-03-01T10:00' }]
salesOpen: '2027-03-01T10:00'   // for every slot in the config
```

- Before `salesOpen`, `check()` gives the new reason `'not-on-sale'`, and `slots()` leaves the slot out, or marks it
  `notOnSale: true` with `includeTaken`, so a page can show "on sale 1 March 10:00".
- Allowed at the top, on a window, in `dates`, in `periods` and on a session. Sales closing stays `minNotice`.
- `Reason` gains `'not-on-sale'`: a breaking change for apps with an exhaustive `switch`, so it's in the changelog.
- Built as planned. Reasons come in the order `too-soon`, `not-on-sale`, `too-far`. The normalised config writes
  `salesOpen` on each window and session with its offset; `hoursOn()` shows it. Size kept within 10,500 B by sharing
  the time check with session starts and one success result for `check()`.

### ✅ `freeTime()`: free time as ranges

Free time ignoring the slot grid: open hours minus breaks, blocked ranges, bookings, `minNotice` and `maxAdvance`.
For "free from 14:00 to 16:30" displays, and the base the resource engine builds on.

```js
freeTime(engine, '2027-03-15', '2027-03-16', { bookings, now })   // → [{ start, end }, ...]
```

- With capacity: a range is free while at least `seats` places of `type` are left.
- Ranges are merged across a break of zero length and across midnight in an overnight window.
- Built as `freeTime(engine, from, to, options)`, its own export rather than `engine.free()` (few apps need it). The engine registers
  its internals in a WeakMap that `free.ts` reads, as a list so the names minify away. `check()` and the session
  path were merged to make room, so `createSlotEngine` stays within 10,500 B.
- Tests: 8, including a random minute-by-minute reference and every slot of a year inside free time in four zones.
- Docs: "Free time as ranges" on the listing page, the API table and the README.

### ✅ Tests for 0.2.0

101 tests. What was planned, and what covers it:

- ✅ A year of every minute in `America/New_York`, `Europe/London`, `Australia/Lord_Howe` and `Asia/Kolkata`:
  `check()` and `slots()` agree (overnight tests), and every slot lies inside `freeTime()` (free-time tests).
  `freeTime()` is checked minute by minute against a random reference in UTC, not in the four zones.
- ✅ Overnight windows on both changeover nights; sessions next to weekly hours and on holidays; `salesOpen` either
  side of the opening minute.
- Partly: capacity with sessions, `freeTime()` and prepared bookings in any order are tested; `duration` together
  with sessions and `salesOpen` isn't (sessions ignore a query `duration`).
- ✅ Configs written for 0.1 keep the version 0.1.0 gave them (four configs pinned); the short-piece case is in the
  changelog.
- ✅ Parity with the playground, and type tests for every new option (`sessions`, `salesOpen`, `notOnSale`,
  `'not-on-sale'`, `freeTime()` and its `as` types).

### Release checklist for 0.2.0

1. ✅ Typed-capacity speed follow-up (above); bench before and after.
2. ✅ Size budget decided: 10,500 B for `createSlotEngine`, `freeTime()` its own export (1,000 B).
3. ✅ `npm test`, `test:dist`, typecheck, package check, parity, bench.
4. ✅ Version 0.2.0 in package.json and the changelog date; 0.1.1 is never published (its funding line is in 0.2.0).
5. ✅ Website: remove the five "isn't released yet" callouts (Capacity, Services of different lengths, Late nights,
   Sessions, Free time); add pages or sections for `sessions`, `salesOpen` and `freeTime()`; rewrite the cinema page
   with `sessions`.
6. Commit, push, publish (`npm publish` in `packages/slots`, with the user's 2FA), tag `slots-v0.2.0`, GitHub release
   from the changelog entry.
7. Website: bump `@neramjs/slots` to `^0.2.0`, run `npm run check`, push. The changelog page updates itself from the
   installed package.

---

## ✅ slots 0.3.0: resources and the booking lifecycle

### Resources: `createResourceEngine()`

[examples/resources/team.js](examples/resources/team.js) moved into the package, without its limits.

```js
import { createResourceEngine } from '@neramjs/slots'

const salon = createResourceEngine({
  tz: 'Asia/Kolkata',
  step: 15,
  holidays: ['2027-01-14'],                         // for everyone
  services: {
    haircut: { duration: 45, after: 10 },           // `after`: clean-up time that blocks the resource
    colour: { duration: 120 },
    massage: { duration: 60 },
  },
  resources: [
    { id: 'asha', services: ['haircut', 'colour'],
      hours: { 'tue-fri': ['10:00-18:00'] }, breaks: { 'tue-fri': ['13:00-14:00'] }, holidays: ['2027-03-19'] },
    { id: 'ravi', services: ['haircut'], hours: { 'wed-sun': ['12:00-20:00'] } },
    { id: 'room-1', services: ['massage'], hours: { 'tue-sun': ['10:00-20:00'] } },
  ],
  assign: 'least-busy',                             // 'first' | 'least-busy': the same answer every time
})

salon.slots('haircut', from, to, { bookings })                   // → [{ start, end, service, label, resources: ['asha', 'ravi'] }]
salon.slots('haircut', from, to, { resource: 'asha', bookings })
salon.verify({ service: 'haircut', start, resource: 'any', version }, { bookings })   // → { ok, resource: 'ravi', start, end, ... }
```

- A resource's own keys (`hours`, `breaks`, `holidays`, `dates`, `periods`, `blocked`, `capacity`, `sessions`) are a
  normal slots schedule; the top-level `holidays`, `minNotice`, `maxAdvance` and `salesOpen` apply to all.
- Bookings are `{ resource, start, end, service?, seats?, type? }`. Each blocks only its own resource; with
  `service`, that service's `after` too.
- Any service length, using per-query `duration` (no `grid` multiple rule as in the example).
- `after` (clean-up) blocks the resource but isn't part of the customer's booking.
- `createSlotEngine()` doesn't change, and none of this code is in its bundle.
- `validateResourceConfig()`, `#/$defs/resourceConfig` in the JSON Schema and the `ResourceConfig` type, with paths
  such as `resources[1].hours.mon[0]`. Problems in shared keys (`tz`, top-level `holidays`) are reported once, at the
  top.
- Also built: `next()`, `hoursOn(resource, date)`, `engineFor(resource)` (for `freeTime()` per resource),
  `resources` and `services` lists.
- Later, not in 0.3.0: services that need two resources at once (a doctor and a room).

### Booking lifecycle

Pure functions over booking records your database stores. You pass `now`; you save what comes back.

```js
import { hold, confirm, cancel, reschedule, active } from '@neramjs/slots'   // work with either engine

const r = hold(engine, { start, end, service, resource, seats, version }, { now, bookings, ttl: 'PT10M', id: 'b_123' })
// → { ok: true, booking: { id, start, end, status: 'held', heldUntil, ... } }  or  { ok: false, reason }

confirm(booking, { now })                       // held and not expired → 'confirmed'; expired → reason 'expired'
cancel(booking, { now })                        // → 'cancelled'
reschedule(engine, booking, newStart, { now, bookings })   // checks the new time without counting itself
active(records, { now })                        // records that still take places: confirmed, or held and not expired
```

| From | Action | To |
|---|---|---|
| (none) | `hold` | held, until `heldUntil` |
| held | `confirm` before `heldUntil` | confirmed |
| held | `now` passes `heldUntil` | expired, with no job to run |
| held, confirmed | `cancel` | cancelled |
| confirmed | `reschedule` | confirmed, at the new time, with `rescheduledFrom` |

`active()` goes straight into `bookings`, so cancelled and expired bookings give their places back without any
clean-up. The lifecycle functions work on any record with a status and a `heldUntil`, so they also hold an exact
seat while a customer pays.

As built: `now` is epoch milliseconds, a `Date` or ISO text with an offset; `hold()` and `reschedule()` also read
text without an offset in the engine's zone, as the engine does. `confirm()`, `cancel()` and `active()` have no
engine, so they refuse text without an offset rather than guess the zone. Confirming or cancelling twice is fine.

### 0.3.0 work

- ✅ Tests: resources (7), lifecycle (8), recurring (8), type tests for all three. The resource engine gives the same
  slots as the example's `createTeam` on the six business configs (checked once; `createTeam` is gone now).
- ✅ `examples/resources` on the built-in engine, with holds in the server.
- ✅ Bench: `npm run bench:resources` (5 resources, 4 services, 4 bookings a day each): a month of haircut slots
  0.19 ms; `check()` and `verify()` 45 µs, most of it filtering and sorting the month's 620 bookings per call.
- ✅ Website: rewrite "Salons, clinics and teams", "Courts and rooms", "Several resources" and the cinema planning
  section on `createResourceEngine`; a "Seat holds" page; a lifecycle page.
- Not done: a fitness-class server for capacity and holds (the resources server shows holds).
- Later: prepared bookings for `check()`/`verify()` on a resource engine, if 45 µs a call ever matters.

---

## ✅ slots 0.4.0: recurring availability (shipped in 0.3.0)

Repeat rules in the config, for schedules a weekly table can't say. The app passes `rrule` from @neramjs/recur.

```js
import { rrule } from '@neramjs/recur'

createSlotEngine({
  tz: 'Europe/London',
  hours: { 'mon-fri': ['09:00-17:00'] },
  recurring: [
    { rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', from: '2027-01-02', hours: ['10:00-14:00'], label: 'Alternate Saturdays' },
    { rule: 'FREQ=MONTHLY;BYDAY=1MO', from: '2027-01-04', closed: true, label: 'Training day' },
    { rule: 'FREQ=WEEKLY;BYDAY=WE', from: '2027-01-06', breaks: ['12:00-13:00'] },
  ],
}, { rrule })
```

- `recurring` without `rrule` is a config problem: "pass { rrule } from @neramjs/recur".
- Works in each resource's schedule too: `createResourceEngine(config, { rrule })`.
- Precedence on a day: holidays, then `dates`, then `recurring` (a later rule wins), then `periods`, then weekly
  `hours`.
- Rules stay unexpanded in the normalised JSON, so the version is stable. Inside, they're expanded a year at a time
  on first use into a day-number map, the same shape as `dates`.
- As built: every rule needs `from`, and one of `hours`, `closed: true` or `breaks` (breaks cut the day's usual
  windows; the plan's `blocked` became `breaks`, as for the rest of the config). A rule's `hours` take the top-level
  slot defaults and the day's breaks. With rules, the normalised config writes `breaks` per day so a rule's hours
  read back the same.

---

## 1.0

When 0.2, 0.3 and 0.4 have been used in real apps without API changes:

- The API frozen: config keys, reasons, result shapes and option names.
- A migration page from 0.x, and the reasons list as a documented contract.
- ✅ Already in place: CI runs the slots tests (the year-long references included), the build tests and the package
  check with its size budget per export on every push, on Linux and Windows, Node 22 and 24.

## Not planned

Out of scope, with a docs recipe instead: choosing exact seats, prices and discounts, payments, waiting lists,
reminders and emails, storing bookings, calendar sync. Considered for after 1.0: services that need two resources at
once, buffer time before a booking, and per-customer limits (one booking per person per day).

---

## Website, per release

- **0.2.0 (✅ done locally, waits for 0.2.0 on npm):** Capacity, "Services of different lengths" and Sessions
  guides (`salesOpen` is a section of Sessions); "Late nights" on the opening-hours page; "Free time as ranges" on
  the listing page; classes, personal-trainer and cinema pages on the new features; changelog pages for every
  package; the "isn't released yet" callouts removed.
- **0.3.0 (with 0.4.0):** the resource and lifecycle pages; the "By business" pages rewritten on
  `createResourceEngine`; a recurring availability page.
- Every release: the changelog page updates itself from the installed package; `npm run check` must pass against
  npm before pushing.

## Other open items

- The website's own uncommitted changes (`github-stars.tsx`, the deleted `star-count.tsx`, `performance.mdx`, the
  `singleOps` hunk in `lib/benchmarks.ts`) stay out of release commits.
- `@neramjs/cron` 0.3.1 is unpublished, and there's no v0.3.1 tag or GitHub release.
