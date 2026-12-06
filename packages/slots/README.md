# @neramjs/slots

Booking slots from opening hours. Describe your hours once as plain JSON, then:

- list the free slots between two dates, or the next 10
- check whether a time can be booked, and why not, in well under a microsecond
- keep the browser and the server in step with one config and a version hash

Time zones and daylight saving are handled by [neramjs](https://www.npmjs.com/package/neramjs).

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
| Opening hours | Windows per day group (`mon-fri`, `sat,sun`, `daily`), each with its own slot length, gap and label |
| Breaks | Per day group or per window. Slots restart after a break. |
| Special days | `holidays`, `dates` for one-off hours, `periods` for temporary or permanent changes |
| Limits | `minNotice`, `maxAdvance`, and `blocked` ranges |
| Bookings | Any list of `{ start, end }`, such as your bookings or Google Calendar busy times |
| Reasons | `invalid`, `closed`, `outside-hours`, `off-grid`, `too-soon`, `too-far`, `blocked`, `booked`, plus `stale-config` and `mismatch` from `verify()` |
| Sync | `engine.config` and `engine.version` for the browser, `verify()` on the server |
| Output | `as` takes the same formats as `@neramjs/recur`: `'iso'`, `'local'`, `'epoch'`, a function, … |
| Validation | Every problem in a config at once, with its path, such as `hours.mon[0].duration` |
| Types | Full TypeScript types: day keys, time ranges, and slot types that follow `as` |

## Config problems

`createSlotEngine()` throws a `SlotConfigError` (a `RangeError`) listing every problem. `validateConfig()` returns them
without throwing, for an admin form.

```js
import { validateConfig } from '@neramjs/slots'

validateConfig({ tz: 'Asia/Kolkata', duraton: 30, hours: { mon: ['17:00-09:00'] } }).issues
// [
//   { path: 'duraton', message: 'unknown key: did you mean "duration"?' },
//   { path: 'hours.mon[0]', message: '"17:00-09:00" must end after it starts (windows can\'t cross midnight yet)' },
//   { path: 'hours.mon[0].duration', message: 'is required: set it on the window, or as duration at the top of the config' },
// ]
```

A JSON Schema for the config ships as `@neramjs/slots/schema.json`, for form builders and editor autocomplete.

## Example API

[examples/api](examples/api) is a booking server with no dependencies (`node:http` and `node:sqlite`, Node 24). It
shows double-booking protection, tamper checks, config changes and calendar export.

```bash
npm run build && node examples/api/client.js
```

## Limits in 0.1

- Windows can't cross midnight.
- Each slot holds one booking. There's no capacity setting yet.

## License

MIT
