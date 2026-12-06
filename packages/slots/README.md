# @neramjs/slots

Booking slots from opening hours. Describe your hours once as plain JSON, then:

- list the free slots between two dates, or the next 10
- check whether a time can be booked, and why not, in well under a microsecond
- keep the browser and the server in step with one config and a version hash

Time zones and daylight saving are handled by [neramjs](https://www.npmjs.com/package/neramjs).

**What it is for:** working out when something can be booked. It doesn't store bookings (your database does), sell
seats or take payments.

```bash
npm i neramjs @neramjs/slots
```

```js
import { createSlotEngine } from '@neramjs/slots'

const clinic = createSlotEngine({
  tz: 'Asia/Kolkata',
  duration: 30, gap: 10,
  hours: {
    'tue-sat': [
      { time: '09:00-13:00', label: 'Morning' },
      { time: '17:00-21:00', duration: 15, gap: 5, label: 'Evening' },
    ],
    mon: ['10:00-16:00'],
  },
  breaks: { daily: ['11:00-11:15'] },
  holidays: ['2026-12-25'],
  periods: [{ from: '2027-04-01', until: '2027-06-30', label: 'Summer', hours: { 'mon-sat': ['07:00-12:00'] } }],
  minNotice: 'PT2H',
  maxAdvance: 'P30D',
})

clinic.slots('2026-12-08', '2026-12-09', { as: 'local' })  // every free slot that day
clinic.slots('2026-12-08', { limit: 10, as: 'iso' })        // the next 10 free slots
clinic.check('2026-12-08T09:45')                            // { ok: false, reason: 'off-grid', ... }
clinic.hoursOn('2026-12-08')                                // windows and breaks, to draw the day
```

**Docs:** [neramjs-website.vercel.app/docs/slots](https://neramjs-website.vercel.app/docs/slots/)

## What's in it

| | |
|---|---|
| Opening hours | Windows per day group (`mon-fri`, `sat,sun`, `daily`), each with its own slot length, gap and label. Windows can run past midnight. |
| Lengths | A `duration` per query, for services of different lengths on one schedule |
| Breaks | Per day group or per window. Slots restart after a break. |
| Special days | `holidays`, `dates` for one-off hours, `periods` for temporary or permanent changes |
| Limits | `minNotice`, `maxAdvance`, `salesOpen` for when booking opens, and `blocked` ranges |
| Bookings | Any list of `{ start, end }`, such as your bookings or Google Calendar busy times |
| Capacity | Places per slot, or per type (`{ standard: 150, vip: 20 }`), with `seats` and `remaining` |
| Sessions | Shows, classes and events at set times, next to or instead of weekly hours, with bookings by session id |
| Reasons | `invalid`, `closed`, `outside-hours`, `off-grid`, `too-soon`, `not-on-sale`, `too-far`, `blocked`, `booked`, plus `stale-config` and `mismatch` from `verify()` |
| Free time | `freeTime()`: free ranges such as "free 11:30–13:00", ignoring the slot grid |
| Repeat rules | `recurring`: alternate Saturdays, the first Monday of the month, with an RRULE from `@neramjs/recur` |
| Resources | `createResourceEngine()`: staff, rooms, courts or bays with their own hours, services with clean-up time |
| Lifecycle | `hold`, `confirm`, `cancel`, `reschedule`, `active`: holds that lapse, on plain records you store |
| Sync | `engine.config` and `engine.version` for the browser, `verify()` on the server |
| Output | `as` takes the same formats as `@neramjs/recur`: `'iso'`, `'local'`, `'epoch'`, a function, … |
| Validation | Every problem in a config at once, with its path, such as `hours.mon[0].duration` |
| Types | Full TypeScript types: day keys, time ranges, and slot types that follow `as` |

## Late nights

A window that ends before it starts runs into the next day: `'22:00-06:00'` for a night shift, `'18:00-02:00'` for a
bar. The whole window belongs to the day it opens, so holidays, `dates` and `periods` go by that day.

```js
const bar = createSlotEngine({
  tz: 'Europe/London', duration: 60,
  hours: { 'mon-thu': ['18:00-24:00'], 'fri-sat': ['18:00-02:00'] },
  holidays: ['2027-12-25'],
})

bar.slots('2027-12-24', '2027-12-26', { as: 'local' }).map((s) => s.start)
// Christmas Eve (a Friday) runs from 18:00 to 02:00 on Christmas morning; Christmas night is closed:
// ['2027-12-24T18:00:00', … '2027-12-24T23:00:00', '2027-12-25T00:00:00', '2027-12-25T01:00:00']

bar.check('2027-12-25T01:00').ok          // true: part of Christmas Eve
bar.check('2027-12-25T19:00').reason      // 'closed'
bar.hoursOn('2027-12-25').carriedOver     // [{ from: '00:00', to: '02:00' }]
```

- `'24:00'` is the end of a day. A window is at most 24 hours; `'00:00-24:00'` is the whole day.
- Breaks apply by the day the window opens too: `breaks: { daily: ['23:30-00:00'] }` cuts a `'22:00-02:00'` window.
- A window that runs into the next day's first window is a config problem.
- Daylight saving works as for any time: a skipped time is left out, a repeated one gives its first pass, and a slot is
  always as many real minutes as its `duration`.
- The normalised config writes times after midnight past 24, as transit timetables do: `'22:00-26:00'`.

## Services of different lengths

Give `duration` per query when one schedule offers services of different lengths, such as a 30-minute intro and a
90-minute assessment with the same coach. Set the start-time grid once with `step`; `duration` can be left out of the
config, and slots are then one step long.

```js
const coach = createSlotEngine({
  tz: 'Asia/Kolkata', step: 30,
  hours: { 'mon-fri': ['06:00-10:00', '17:00-20:00'] },
})

const bookings = [{ start: '2027-03-16T18:00', end: '2027-03-16T19:30' }]

coach.slots('2027-03-16', '2027-03-17', { bookings, as: 'local' })
// 30 minutes each: 06:00, 06:30, … 09:30, 17:00, 17:30, 19:30
coach.slots('2027-03-16', '2027-03-17', { bookings, duration: 90, as: 'local' })
// 90 minutes each: 06:00, 06:30, … 08:30 (ending by 10:00), and none in the evening
coach.check('2027-03-16T09:00', { duration: 'PT90M' })   // { ok: false, reason: 'outside-hours', ... }
```

- `duration` takes minutes, an ISO duration (`'PT90M'`) or `{ minutes: 90 }`, in `slots()`, `count()`, `next()`,
  `check()` and `verify()`. It overrides the window's length; start times stay on the window's grid.
- A slot never runs past its window or into a break. A booking blocks every start whose slot it overlaps.
- A `step` shorter than `duration` is allowed: starts every 30 minutes, 90 minutes each.

## Capacity

By default each slot takes one booking. Set `capacity` for classes, seminars, shows and anything else that many
people book at once. Set it at the top, on a window, or in `dates` and `periods`.

```js
const yoga = createSlotEngine({
  tz: 'Europe/London', duration: 60, capacity: 12,
  hours: { 'mon-fri': ['07:00-08:00', '18:00-19:00'] },
})

const bookings = [{ start: '2027-03-16T18:00Z', end: '2027-03-16T19:00Z', seats: 10 }]   // seats defaults to 1

yoga.slots('2027-03-16', '2027-03-17', { bookings, as: 'local' })
// [{ start: '2027-03-16T07:00:00', ..., capacity: 12, remaining: 12 },
//  { start: '2027-03-16T18:00:00', ..., capacity: 12, remaining: 2 }]

yoga.check('2027-03-16T18:00', { bookings, seats: 3 })   // { ok: false, reason: 'booked', ... }
yoga.check('2027-03-16T18:00', { bookings, seats: 2 })   // { ok: true, remaining: 2, ... }
```

Places per type, such as ticket classes, use an object. A booking's `type` takes places of that type only; a booking
without a `type` takes places from every type.

```js
const show = createSlotEngine({
  tz: 'Asia/Kolkata', duration: 165, capacity: { standard: 150, vip: 20 },
  hours: { daily: ['18:00-20:45'] },
})

show.check('2027-03-16T18:00', { bookings, type: 'vip' })       // 'booked' when the 20 VIP places are gone
show.check('2027-03-16T18:00', { bookings, type: 'balcony' })   // 'invalid': this show has no balcony
// remaining: { standard: 150, vip: 0 }
```

- `slots()`, `count()` and `next()` take `seats` and `type` too, and skip slots without enough places.
- Overlapping bookings count at their busiest moment, not added up: two 30-minute bookings one after the other in a
  60-minute class take one place, not two.
- `capacity` and `remaining` appear on slots and check results only when the config uses capacity. Configs without it
  keep the same `version` as in 0.1.
- The engine counts places; it doesn't pick seat numbers. Store seat numbers with the booking if you need them.

## Sessions

For shows, classes and events at set times, list them as `sessions`: each is one slot at its own start, with its own
length, label and capacity. Sessions can overlap (two screens at 19:00), sit next to weekly `hours`, or replace them.

```js
const cinema = createSlotEngine({
  tz: 'Asia/Kolkata',
  sessions: [
    { id: 's1-1900', start: '2027-04-09T19:00', duration: 165, label: 'Space Saga', capacity: { standard: 150, recliner: 24 } },
    { id: 's2-1915', start: '2027-04-09T19:15', duration: 135, label: 'Comedy', capacity: 80 },
  ],
})

const bookings = [{ session: 's1-1900', type: 'recliner', seats: 24 }]   // sold out of recliners

cinema.slots('2027-04-09', '2027-04-10', { bookings, as: 'local' })
// [{ start: '2027-04-09T19:00:00', label: 'Space Saga', session: 's1-1900', remaining: { standard: 150, recliner: 0 }, ... },
//  { start: '2027-04-09T19:15:00', label: 'Comedy', session: 's2-1915', remaining: 80, ... }]

cinema.check('2027-04-09T19:00', { bookings, type: 'recliner' })   // { ok: false, reason: 'booked', ... }
cinema.check('2027-04-09T19:15', { bookings, seats: 4 })           // { ok: true, session: 's2-1915', ... }
```

- A booking with `session: id` counts in that session only, whatever its times. A booking with `start` and `end`
  takes every session and slot it overlaps, as anywhere else.
- When several sessions start at the same time, `check()` gives the first that fits. Pass `session: id` to
  `check()` or `verify()` to ask about one.
- Weekly hours and their breaks don't cut sessions. Holidays and closed `dates` close the sessions on that day;
  `blocked` ranges block the sessions they overlap.
- `duration` defaults to the config's `duration`, then its `step`. `capacity` defaults to the config's.
- `hoursOn()` lists the day's `sessions`. The normalised config writes each start with its offset
  (`'2027-04-09T19:00+05:30'`), so a time in a repeated hour keeps its pass.

## When booking opens

`maxAdvance` counts from now. For a concert or a course, booking opens at a fixed time instead: set `salesOpen`. Set
it at the top, on a window, in `periods` or on a session; the most specific one wins. Sales close with `minNotice`.

```js
const gig = createSlotEngine({
  tz: 'Asia/Kolkata', capacity: 2000, minNotice: 'PT1H',
  salesOpen: '2027-03-01T10:00',
  sessions: [
    { id: 'main', start: '2027-05-12T20:00', duration: 180, label: 'Main show' },
    { id: 'late', start: '2027-05-12T23:30', duration: 60, label: 'Late set', salesOpen: '2027-04-01T10:00' },
  ],
})

gig.check('2027-05-12T20:00', { now: '2027-02-20T12:00' }).reason   // 'not-on-sale'

gig.slots('2027-05-12', '2027-05-13', { now: '2027-03-15T12:00', includeTaken: true })
// main is on sale; late is listed with notOnSale: true, so a page can say "on sale 1 April, 10:00"
gig.hoursOn('2027-05-12').sessions[1].salesOpen                      // '2027-04-01T10:00+05:30'
```

- Before `salesOpen`, `check()` gives `'not-on-sale'`, and `slots()`, `count()` and `next()` leave the slot out.
  With `includeTaken`, `slots()` lists it with `notOnSale: true`.
- The reasons come in this order: `too-soon`, then `not-on-sale`, then `too-far`.
- The normalised config writes `salesOpen` on each window and session, with its offset.

## Free time

`freeTime(engine, from, to, options)` gives free time as ranges, ignoring the slot grid: opening hours and sessions,
minus breaks, blocked ranges and bookings, from `now + minNotice` to `now + maxAdvance`. Use it for "free from 11:30
to 13:00" displays, or to find gaps of any length.

```js
import { createSlotEngine, freeTime } from '@neramjs/slots'

const studio = createSlotEngine({
  tz: 'Europe/London', duration: 60,
  hours: { 'mon-fri': ['09:00-13:00', '14:00-18:00'] },
})
const bookings = [{ start: '2027-03-15T10:00', end: '2027-03-15T11:30' }, { start: '2027-03-15T16:00', end: '2027-03-15T18:00' }]

freeTime(studio, '2027-03-15', '2027-03-16', { bookings, as: (d) => d.format('HH:mm') })
// [{ start: '09:00', end: '10:00' }, { start: '11:30', end: '13:00' }, { start: '14:00', end: '16:00' }]
```

- Options: `now`, `bookings`, `as`, and with capacity `seats` and `type`: time is free while that many places are
  left.
- Ranges that touch are merged, such as an overnight window and the next day's hours. Slots not on sale yet
  (`salesOpen`) aren't free time.
- It's a separate function, so apps that don't import it don't carry it (about 0.6 KB).

## Repeat rules

Weekly `hours` can't say "every other Saturday" or "closed the first Monday of the month". `recurring` can: each rule
is an RFC 5545 RRULE, read with `rrule` from [@neramjs/recur](https://www.npmjs.com/package/@neramjs/recur), that gives
its days their own `hours`, closes them (`closed: true`), or adds `breaks`.

```js
import { createSlotEngine } from '@neramjs/slots'
import { rrule } from '@neramjs/recur'

const barber = createSlotEngine({
  tz: 'Europe/London', duration: 30,
  hours: { 'mon-fri': ['10:00-12:00'] },
  recurring: [
    { rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', from: '2027-03-06', hours: ['09:00-11:00'], label: 'Alternate Saturdays' },
    { rule: 'FREQ=MONTHLY;BYDAY=1MO', from: '2027-03-01', closed: true, label: 'Stock day' },
    { rule: 'FREQ=WEEKLY;BYDAY=WE', from: '2027-03-01', breaks: ['10:30-11:00'] },
  ],
}, { rrule })

barber.hoursOn('2027-03-01').recurring   // 'Stock day'
```

- `from` is the first day the rule can hit and the day it counts from; `until` (or the rule's `COUNT`/`UNTIL`) ends it.
- On a day two rules hit, the later one wins. `dates` and `holidays` beat rules; a rule beats `periods` and weekly
  hours. A rule's `hours` take the config's `duration`, `step` and the day's breaks.
- `rrule` is passed in, so apps without rules don't carry an RRULE parser: `createSlotEngine(config, { rrule })` and
  `validateConfig(config, { rrule })`.

## Several resources

`createResourceEngine()` is for staff, rooms, courts or bays, each with its own hours, and services of different
lengths. A service fits where a resource that offers it is free for all of it. `after` is clean-up time: it keeps the
resource busy without showing in the customer's slot.

```js
import { createResourceEngine } from '@neramjs/slots'

const salon = createResourceEngine({
  tz: 'Asia/Kolkata', step: 15,
  services: { haircut: { duration: 45, after: 15 }, colour: { duration: 120 } },
  resources: [
    { id: 'asha', services: ['haircut', 'colour'], hours: { 'tue-sat': ['10:00-18:00'] }, breaks: { daily: ['13:00-14:00'] } },
    { id: 'ravi', services: ['haircut'], hours: { 'wed-sun': ['12:00-20:00'] } },
  ],
})

const bookings = [{ resource: 'asha', service: 'colour', start: '2027-03-17T10:00', end: '2027-03-17T12:00' }]
salon.slots('haircut', '2027-03-17', { bookings, limit: 2, as: (d) => d.format('HH:mm') })
// [{ start: '12:00', end: '12:45', service: 'haircut', label: null, resources: ['asha', 'ravi'] },
//  { start: '12:15', end: '13:00', service: 'haircut', label: null, resources: ['ravi'] }]
salon.verify({ service: 'haircut', start: '2027-03-17T12:00', version: salon.version }, { bookings })
// { ok: true, resource: 'asha', start, end, ... }
```

- A resource takes anything a slot config does: `hours`, `breaks`, `holidays`, `dates`, `periods`, `blocked`,
  `capacity`, `sessions`, `recurring`. `tz`, `step`, `minNotice`, `maxAdvance`, `salesOpen` and `holidays` at the top
  apply to all of them.
- Bookings are `{ resource, start, end, service? }`; each blocks only its own resource, plus its service's `after`.
- `check()`, `slots()` and `next()` take `resource` to ask about one. `verify()` picks who takes the booking:
  `assign: 'first'` (config order, the default) or `'least-busy'` (fewest booked minutes that day).
- `hoursOn(resource, date)`, and `engineFor(resource)` for a resource's own slot engine, such as for `freeTime()`.
- Its own export: about 2 KB on top of `createSlotEngine`, only for apps that import it.

## Holds and bookings

Plain functions for a booking's life: hold a slot while the customer pays, confirm it, cancel it, move it. Nothing is
stored here: save the record each one returns, and pass every record back in as `bookings`.

```js
import { hold, confirm, cancel, reschedule, active } from '@neramjs/slots'

const h = hold(shop, { start: '2027-03-16T10:00', version: shop.version }, { bookings: records, ttl: 'PT10M', id: 'b-1' })
// { ok: true, booking: { id: 'b-1', start, end, status: 'held', heldUntil } }  or  { ok: false, reason: 'booked' }

confirm(h.booking)                                          // status 'confirmed', or reason 'expired' once the hold lapsed
cancel(booking)                                             // status 'cancelled': it stops counting at once
reschedule(shop, booking, '2027-03-16T11:00', { bookings: records })   // checked without counting itself
active(records)                                             // confirmed, no status, or a hold that hasn't lapsed
```

- Works with either engine. With a resource engine, the request names its `service`, and the booking keeps the
  `resource` that `verify()` picked; `reschedule()` takes `resource` to move it to someone else.
- `now` is epoch milliseconds, a `Date` or ISO text with an offset. `hold()` and `reschedule()` also read text without
  an offset in the engine's zone, as the engine does.
- Two requests at the same moment can both pass `hold()`: save holds inside a transaction or behind a unique index,
  as [examples/api](examples/api) does.

## Config problems

`createSlotEngine()` throws a `SlotConfigError` (a `RangeError`) listing every problem. `validateConfig()` returns them
without throwing, for an admin form.

```js
import { validateConfig } from '@neramjs/slots'

validateConfig({ tz: 'Asia/Kolkata', duraton: 30, hours: { mon: ['17:00-17:00'] } }).issues
// [
//   { path: 'duraton', message: 'unknown key: did you mean "duration"?' },
//   { path: 'hours.mon[0]', message: '"17:00-17:00" starts and ends at the same time: for the whole day, write "00:00-24:00"' },
//   { path: 'hours.mon[0].duration', message: 'is required: set it (or step) on the window, or as duration at the top of the config' },
// ]
```

A JSON Schema for the config ships as `@neramjs/slots/schema.json`, for form builders and editor autocomplete.

## Example API

[examples/api](examples/api) is a booking server with no dependencies (`node:http` and `node:sqlite`, Node 24). It
shows double-booking protection, tamper checks, config changes and calendar export.

```bash
npm run build && node examples/api/client.js
```

## License

MIT
