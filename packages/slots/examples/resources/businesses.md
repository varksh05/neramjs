# One resource model, many businesses

The same code ([team.js](team.js)) works for any business where **resources** (people, rooms, courts, bays, machines)
each have their own hours, and customers book **services** of different lengths. Only the config changes.

Every config below is in [businesses.mjs](businesses.mjs). Run them all:

```bash
npm run build && node examples/resources/businesses.mjs
```

## The shape of every config

```js
{
  tz: 'Asia/Kolkata',           // the business's zone
  grid: 15,                     // start times every 15 minutes; every service length is a multiple of it
  minNotice: 'PT2H',            // optional: how soon people can book
  maxAdvance: 'P14D',           // optional: how far ahead
  holidays: ['2027-01-14'],     // optional: closed for everyone
  services: {
    consult: { duration: 15 },  // any fields you like (name, price, ...); team.js reads `duration`
  },
  resources: [
    {
      id: 'dr-rao',
      services: ['consult'],    // what this resource can do
      schedule: {               // a normal @neramjs/slots config: hours, breaks, holidays, dates, periods, blocked
        hours: { 'mon-sat': ['09:00-13:00', '17:00-20:00'] },
      },
    },
  ],
}
```

## The code is the same for every business

```js
import { createTeam } from './team.js'

const team = createTeam(config)

// Free start times, with who or what is free at each one. `bookings` come from your database: { resource, start, end }
team.slots('full-checkup', '2027-03-16', '2027-03-17', { bookings })
team.slots('full-checkup', '2027-03-16', '2027-03-17', { bookings, resource: 'dr-rao' })   // one resource only

// On the server, inside a transaction, before saving
team.verify({ service: 'full-checkup', start, resource: 'any', version }, { bookings })
// → { ok: true, resource: 'dr-rao', start, end }  or  { ok: false, reason: 'booked' | 'stale-config' | ... }
```

---

## Clinic: doctors and a test room

Two doctors with different days, an ECG room that's a resource like a doctor, and short and long appointments.

```js
{
  tz: 'Asia/Kolkata', grid: 15, minNotice: 'PT2H',
  services: {
    consult:        { duration: 15 },
    followup:       { duration: 15 },
    'full-checkup': { duration: 45 },
    ecg:            { duration: 30 },
  },
  resources: [
    { id: 'dr-rao', services: ['consult', 'followup', 'full-checkup'],
      schedule: { hours: { 'mon-sat': ['09:00-13:00', '17:00-20:00'] }, holidays: ['2027-03-20'] } },
    { id: 'dr-iyer', services: ['consult', 'followup'],
      schedule: { hours: { 'mon,wed,fri': ['10:00-14:00'] } } },
    { id: 'ecg-room', services: ['ecg'],
      schedule: { hours: { 'mon-sat': ['08:00-12:00'] } } },
  ],
}
```

Full check-up on Tuesday 16 March: **24 start times**, 09:00 to 12:15 and 17:00 to 19:15, all with Dr Rao (Dr Iyer
doesn't do check-ups and doesn't work Tuesdays).

## Gym: personal trainers

Split shifts, a lunch break, and a 90-minute assessment that only one coach does.

```js
{
  tz: 'Europe/London', grid: 30,
  services: {
    'pt-session': { duration: 60 },
    assessment:   { duration: 90 },
    intro:        { duration: 30 },
  },
  resources: [
    { id: 'coach-sam', services: ['pt-session', 'assessment', 'intro'],
      schedule: { hours: { 'mon-fri': ['06:00-10:00', '17:00-21:00'], sat: ['08:00-12:00'] } } },
    { id: 'coach-ana', services: ['pt-session', 'intro'],
      schedule: { hours: { 'tue,thu': ['07:00-19:00'] }, breaks: { daily: ['12:00-13:00'] } } },
  ],
}
```

Assessment on Tuesday 16 March: **12 start times**, 06:00 to 08:30 and 17:00 to 19:30, all with Sam.

## Tennis club: courts

Courts are resources with no breaks. One is closed for maintenance one morning, one only opens at weekends, and
bookings open 14 days ahead.

```js
{
  tz: 'America/New_York', grid: 30, maxAdvance: 'P14D',
  services: {
    singles: { duration: 60 },
    doubles: { duration: 90 },
  },
  resources: [
    { id: 'court-1', services: ['singles', 'doubles'], schedule: { hours: { daily: ['07:00-22:00'] } } },
    { id: 'court-2', services: ['singles', 'doubles'],
      schedule: { hours: { daily: ['07:00-22:00'] },
                  blocked: [{ start: '2027-03-16T09:00', end: '2027-03-16T12:00' }] } },   // maintenance
    { id: 'court-3', services: ['singles'], schedule: { hours: { 'sat,sun': ['08:00-18:00'] } } },
  ],
}
```

Doubles on Tuesday 16 March: **28 start times**. 07:00 and 07:30 on courts 1 and 2, then only court 1 while court 2 is
under maintenance.

## Garage: service bays

A 2-hour service that must not run into the bay's lunch break, and a second bay for quick jobs only.

```js
{
  tz: 'Australia/Sydney', grid: 30,
  services: {
    'oil-change': { duration: 30 },
    service:      { duration: 120 },
    tyres:        { duration: 60 },
  },
  resources: [
    { id: 'bay-1', services: ['oil-change', 'service', 'tyres'],
      schedule: { hours: { 'mon-fri': ['08:00-17:00'] }, breaks: { daily: ['12:30-13:00'] } } },
    { id: 'bay-2', services: ['oil-change', 'tyres'],
      schedule: { hours: { 'mon-sat': ['08:00-17:00'] } } },
  ],
}
```

Full service on Tuesday 16 March: **11 start times**, 08:00 to 10:30 (ending by the 12:30 break) and 13:00 to 15:00
(ending by 17:00).

## Meeting rooms

Rooms with bookings of 30 minutes, an hour or half a day. Only the boardroom takes half days.

```js
{
  tz: 'America/Los_Angeles', grid: 30,
  services: {
    '30-min':   { duration: 30 },
    '1-hour':   { duration: 60 },
    'half-day': { duration: 240 },
  },
  resources: [
    { id: 'room-small', services: ['30-min', '1-hour'], schedule: { hours: { 'mon-fri': ['08:00-18:00'] } } },
    { id: 'room-board', services: ['30-min', '1-hour', 'half-day'], schedule: { hours: { 'mon-fri': ['08:00-18:00'] } } },
  ],
}
```

Half day on Tuesday 16 March: **13 start times**, 08:00 to 14:00, in the boardroom.

## Tutoring: teachers with term and holiday hours

Afternoons in term time, and longer days during the school holidays, using `periods`.

```js
{
  tz: 'Asia/Singapore', grid: 15,
  services: {
    'maths-45':   { duration: 45 },
    'english-60': { duration: 60 },
    trial:        { duration: 15 },
  },
  resources: [
    { id: 'ms-tan', services: ['maths-45', 'trial'],
      schedule: {
        hours: { 'mon-fri': ['15:00-20:00'], sat: ['09:00-17:00'] },
        periods: [{ from: '2027-06-01', until: '2027-06-30', hours: { 'mon-sat': ['09:00-17:00'] }, label: 'School holidays' }],
      } },
    { id: 'mr-lee', services: ['english-60', 'trial'],
      schedule: { hours: { 'tue,thu,sat': ['16:00-21:00'] } } },
  ],
}
```

English on Tuesday 16 March: **17 start times**, 16:00 to 20:00, with Mr Lee.

---

## Which businesses fit, and which don't yet

| Business | Fits today? | Why |
|---|---|---|
| Clinics, dentists, therapists, vets | ✅ | One customer per resource at a time |
| Salons, spas, barbers | ✅ | Same |
| Personal trainers, tutors, coaches | ✅ | Same |
| Courts, meeting rooms, studios, bays | ✅ | A room or court is a resource like a person |
| Group classes, workshops, events | ❌ | Need capacity (12 people per class): planned for slots 0.2.0 |
| Hotels, night shifts, 24-hour services | ⚠️ | Need windows that cross midnight: planned for slots 0.2.0 |
| A service needing two things at once (doctor + room) | ❌ | Not in this model yet |
| A clean-up time after each booking | ❌ | Not yet: add it to the service length for now |
| Service lengths that aren't a multiple of `grid` | ❌ | Needs a per-query `duration`: planned for slots 0.2.0 |
