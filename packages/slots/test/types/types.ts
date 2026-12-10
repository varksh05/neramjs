// Compile-time checks: `npm run typecheck`. Each @ts-expect-error must be an error, or tsc fails.
import {
  createSlotEngine, freeTime, validateConfig, SlotConfigError, createResourceEngine, hold, confirm, cancel, reschedule, active,
  type SlotConfig, type Slot, type CheckResult, type Reason, type FreeRange, type RecurringSpec, type ResourceSlot, type VerifyReason,
  type BookingRecord, type LifecycleReason,
} from '../../src/index.ts'
import type { Neram } from 'neramjs'
import { rrule } from '@neramjs/recur'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
const expect = <T extends true>() => {}

// --- configs -----------------------------------------------------------------
const config: SlotConfig = {
  tz: 'Asia/Kolkata',
  duration: 30, gap: { minutes: 10 }, minNotice: 'PT2H', maxAdvance: null,
  hours: {
    'tue-sat': [{ time: '09:00-13:00', label: 'Morning' }, { from: '17:00', to: '21:00', duration: 15 }],
    mon: ['10:00-16:00'],
    'sat,sun': [],
    daily: ['07:00-08:00'],
  },
  breaks: { 'mon-fri': ['13:00-14:00'] },
  holidays: ['2026-12-25'],
  dates: { '2026-12-24': ['09:00-12:00'] },
  periods: [{ from: '2027-04-01', until: '2027-06-30', label: 'Summer', hours: { 'mon-sat': ['07:00-12:00'] } }, { from: '2027-07-01', hours: {} }],
  blocked: [{ start: '2026-12-09T15:00', end: new Date() }, ['2026-12-10T09:00', 1796730600000]],
}
const engine = createSlotEngine(config)
createSlotEngine(engine.config) // the normalised config is a config too

// @ts-expect-error tz is required
createSlotEngine({ hours: {} })
// @ts-expect-error hours is required
createSlotEngine({ tz: 'UTC' })
createSlotEngine({ tz: 'UTC', sessions: [{ start: '2027-04-09T19:15', duration: 120, id: 'a', capacity: { vip: 10 } }] })
createSlotEngine({ tz: 'UTC', hours: {}, sessions: [] })
const sessionSlot = createSlotEngine({ tz: 'UTC', sessions: [] }).slots('2027-04-09', '2027-04-10')[0]
const sessionId: string | undefined = sessionSlot?.session
void sessionId
// @ts-expect-error not a day key
createSlotEngine({ tz: 'UTC', hours: { funday: ['09:00-10:00'] } })
// @ts-expect-error not a time range
createSlotEngine({ tz: 'UTC', hours: { mon: ['9am to 5pm'] } })
// @ts-expect-error unknown window key
createSlotEngine({ tz: 'UTC', hours: { mon: [{ time: '09:00-10:00', duraton: 30 }] } })
// @ts-expect-error a period needs from
createSlotEngine({ tz: 'UTC', hours: {}, periods: [{ hours: {} }] })

// --- results -----------------------------------------------------------------
expect<Equal<ReturnType<typeof engine.slots<'iso'>>, Slot<string>[]>>()
const asNeram = engine.slots('2026-12-08', '2026-12-09')
expect<Equal<typeof asNeram, Slot<Neram>[]>>()
const asEpoch = engine.slots('2026-12-08', { limit: 10, as: 'epoch' })
expect<Equal<typeof asEpoch, Slot<number>[]>>()
const asText = engine.slots('2026-12-08', '2026-12-09', { as: (d) => d.format('HH:mm') })
expect<Equal<typeof asText, Slot<string>[]>>()
const nextText = engine.next('2026-12-08', { as: (d) => d.hour() })
expect<Equal<typeof nextText, Slot<number> | null>>()
const openText = engine.slots('2026-12-08', { limit: 3, as: (d) => d.format('HH:mm') })
expect<Equal<typeof openText, Slot<string>[]>>()
const asRecord = engine.next('2026-12-08', { as: 'record' })
expect<Equal<NonNullable<typeof asRecord>['start']['local'], string>>()

// @ts-expect-error the count form needs a limit
engine.slots('2026-12-08', { as: 'iso' })
// @ts-expect-error not an output format
engine.slots('2026-12-08', '2026-12-09', { as: 'HH:mm' })

const r: CheckResult = engine.check('2026-12-08T09:40')
if (r.ok) {
  expect<Equal<typeof r.start, number>>()
  expect<Equal<typeof r.label, string | null>>()
} else {
  expect<Equal<typeof r.reason, Reason>>()
  expect<Equal<typeof r.start, null>>()
}
const v = engine.verify({ start: '2026-12-08T09:40', version: engine.version })
if (!v.ok) expect<Equal<typeof v.reason, Reason | 'stale-config' | 'mismatch'>>()

const day = engine.hoursOn('2026-12-08')
expect<Equal<typeof day extends null ? true : false, false>>()
const checked = validateConfig({})
if (!checked.ok) checked.issues[0].path satisfies string
const e = new SlotConfigError([{ path: 'tz', message: 'is required' }])
e satisfies RangeError

// --- 0.2.0: salesOpen, not-on-sale, freeTime ------------------------------------
createSlotEngine({
  tz: 'UTC', salesOpen: '2027-03-01T10:00',
  hours: { mon: [{ time: '09:00-10:00', salesOpen: new Date() }] },
  periods: [{ from: '2027-06-01', hours: {}, salesOpen: 1_800_000_000_000 }],
  sessions: [{ start: '2027-04-09T19:15', duration: 60, salesOpen: '2027-03-01T10:00' }],
})
// @ts-expect-error salesOpen is a time
createSlotEngine({ tz: 'UTC', hours: {}, salesOpen: true })
expect<Equal<Extract<Reason, 'not-on-sale'>, 'not-on-sale'>>()
const listed = engine.slots('2026-12-08', '2026-12-09', { includeTaken: true })[0]
const notOnSale: true | undefined = listed?.notOnSale
void notOnSale

expect<Equal<ReturnType<typeof freeTime<'iso'>>, FreeRange<string>[]>>()
const ranges = freeTime(engine, '2026-12-08', '2026-12-09', { as: 'epoch', seats: 2, type: 'vip' })
expect<Equal<typeof ranges, FreeRange<number>[]>>()
const freeNeram = freeTime(engine, '2026-12-08', '2026-12-09')
expect<Equal<typeof freeNeram, FreeRange<Neram>[]>>()
const asFn = freeTime(engine, '2026-12-08', '2026-12-09', { as: (d) => d.format('HH:mm') })
expect<Equal<typeof asFn, FreeRange<string>[]>>()
// @ts-expect-error not an output format
freeTime(engine, '2026-12-08', '2026-12-09', { as: 'HH:mm' })
// @ts-expect-error freeTime takes an engine
freeTime({}, '2026-12-08', '2026-12-09')

// --- recurring ----------------------------------------------------------------
const barber = createSlotEngine({
  tz: 'Europe/London', duration: 30,
  recurring: [
    { rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', from: '2027-03-06', hours: ['09:00-11:00'] },
    { rule: 'FREQ=MONTHLY;BYDAY=1MO', from: '2027-03-01', closed: true, label: 'Stock day' },
  ],
}, { rrule })
void barber
// @ts-expect-error a rule needs hours, closed or breaks
const noAction: RecurringSpec = { rule: 'FREQ=WEEKLY', from: '2027-03-01' }
void noAction

// --- createResourceEngine ------------------------------------------------------
const salon = createResourceEngine({
  tz: 'Asia/Kolkata', step: 15, assign: 'least-busy',
  services: { haircut: { duration: 45, after: 15 }, colour: { duration: 'PT2H' } },
  resources: [{ id: 'asha', services: ['haircut', 'colour'], hours: { 'tue-sat': ['10:00-18:00'] } }],
})
const rs = salon.slots('haircut', '2027-03-16', '2027-03-17', { as: 'local' })
expect<Equal<typeof rs, ResourceSlot<string>[]>>()
const rsNext = salon.slots('haircut', '2027-03-16', { limit: 3 })
expect<Equal<typeof rsNext, ResourceSlot<Neram>[]>>()
const rv = salon.verify({ service: 'haircut', start: '2027-03-16T10:00' })
if (rv.ok) { const who: string = rv.resource; void who } else { const why: VerifyReason = rv.reason; void why }
// @ts-expect-error assign is 'first' or 'least-busy'
createResourceEngine({ tz: 'UTC', assign: 'random', services: {}, resources: [] })
// A resource takes the same date exceptions as a slot config.
createResourceEngine({
  tz: 'UTC', services: { cut: { duration: 60 } },
  resources: [{
    id: 'a', services: ['cut'], hours: { mon: ['09:00-12:00'] },
    holidays: ['2027-01-04'],
    dates: { '2027-01-11': ['09:00-10:00'] },
    periods: [{ from: '2027-02-01', until: '2027-02-28', hours: { mon: ['10:00-12:00'] } }],
    blocked: [{ start: '2027-01-18T09:00', end: '2027-01-18T10:00' }],
  }],
})

// --- lifecycle ------------------------------------------------------------------
const held = hold(engine, { start: '2026-12-08T09:00' }, { ttl: 'PT5M' })
if (held.ok) {
  const b: BookingRecord = held.booking
  const done = confirm(b, { now: Date.now() })
  if (!done.ok) { const r: LifecycleReason = done.reason; void r }
  void cancel(b)
  void reschedule(salon, b, '2027-03-16T11:00', { bookings: active([b]) })
}
// @ts-expect-error hold needs an engine
hold({}, { start: '2026-12-08T09:00' })
