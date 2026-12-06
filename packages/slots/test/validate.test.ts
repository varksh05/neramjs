// Config validation: every problem is found at once, with its path, and nothing that could be a mistake passes silently.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { createSlotEngine, validateConfig, SlotConfigError } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const base = { tz: 'Asia/Kolkata', duration: 30, hours: { 'mon-fri': ['09:00-13:00'] } }
const problems = (config: unknown) => validateConfig(config).issues.map((i: { path: string; message: string }) => `${i.path}: ${i.message}`)
const paths = (config: unknown) => validateConfig(config).issues.map((i: { path: string }) => i.path)

test('a good config has no problems, and neither does its normalised form', () => {
  const config = {
    ...base, gap: 10, minNotice: 'PT2H', maxAdvance: { days: 30 },
    hours: { 'tue-sat': [{ time: '09:00-13:00', label: 'Morning' }, { time: '17:00-21:00', duration: 15, gap: 5 }], mon: ['10:00-16:00'] },
    breaks: { daily: ['11:00-11:15'] },
    holidays: ['2026-12-25'],
    dates: { '2026-12-27': ['10:00-12:00'] },
    periods: [{ from: '2027-01-01', until: '2027-01-31', hours: { daily: ['08:00-10:00'] } }],
    blocked: [{ start: '2026-12-09T15:00', end: '2026-12-09T16:00' }],
  }
  assert.deepEqual(validateConfig(config), { ok: true, issues: [] })
  const engine = createSlotEngine(config)
  assert.deepEqual(validateConfig(JSON.parse(JSON.stringify(engine.config))), { ok: true, issues: [] })
  assert.equal(createSlotEngine(engine.config).version, engine.version)
})

test('every problem is reported at once, and createSlotEngine throws them all', () => {
  const config = { tz: 'Mars/Base', duraton: 30, hours: { mon: ['09:00-08:00'], funday: ['09:00-10:00'] }, minNotise: 'PT1H' }
  // The misspelt duration also leaves the window without one, so that's reported too.
  assert.deepEqual(paths(config), ['duraton', 'minNotise', 'tz', 'hours.mon[0]', 'hours.mon[0].duration', 'hours.funday'])
  let error: InstanceType<typeof SlotConfigError> | undefined
  try {
    createSlotEngine(config)
  } catch (e) {
    error = e as InstanceType<typeof SlotConfigError>
  }
  assert.ok(error instanceof SlotConfigError)
  assert.ok(error instanceof RangeError) // bad settings throw RangeError, as in neramjs
  assert.equal(error.name, 'SlotConfigError')
  assert.equal(error.issues.length, 6)
  assert.match(error.message, /^@neramjs\/slots: the config has 6 problems\n  duraton: unknown key: did you mean "duration"\?/)
})

test('unknown keys, with a suggestion when one is close', () => {
  assert.deepEqual(problems({ ...base, minNotise: 'PT2H' }), ['minNotise: unknown key: did you mean "minNotice"?'])
  assert.deepEqual(problems({ ...base, hours: { mon: [{ time: '09:00-10:00', duraton: 15 }] } }), ['hours.mon[0].duraton: unknown key: did you mean "duration"?'])
  assert.deepEqual(problems({ ...base, periods: [{ from: '2027-01-01', untill: '2027-02-01', hours: {} }] }), ['periods[0].untill: unknown key: did you mean "until"?'])
  assert.deepEqual(problems({ ...base, blocked: [{ start: '2026-12-09T15:00', end: '2026-12-09T16:00', reason: 'x' }] }), ['blocked[0].reason: unknown key. Allowed: start, end'])
  assert.match(problems({ ...base, colour: 'red' })[0], /^colour: unknown key\. Allowed: tz, duration/)
})

test('blocked ranges that are not times, or end before they start', () => {
  assert.deepEqual(problems({ ...base, blocked: [{ start: 'soon', end: '2026-12-09T16:00' }, ['2026-12-09T16:00', '2026-12-09T15:00'], 42] }), [
    'blocked[2]: must be { start, end } or [start, end]',
    'blocked[0]: start and end must be times, such as "2026-12-09T15:00"',
    'blocked[1]: must end after it starts',
  ])
})

test('maxAdvance shorter than minNotice, and step shorter than duration', () => {
  assert.deepEqual(problems({ ...base, minNotice: { days: 2 }, maxAdvance: { days: 1 } }), ['maxAdvance: (1440 min) is shorter than minNotice (2880 min), so nothing could ever be booked'])
  assert.deepEqual(problems({ ...base, step: 20 }), ['step: (20 min) is shorter than duration (30 min), so slots would overlap'])
  assert.deepEqual(problems({ ...base, hours: { mon: [{ time: '09:00-10:00', duration: 30, step: 15 }] } }), ['hours.mon[0].step: step (15 min) is shorter than duration (30 min), so slots would overlap'])
  assert.deepEqual(problems({ ...base, periods: [{ from: '2027-01-01', duration: 40, step: 30, hours: { mon: ['09:00-10:00'] } }] }), ['periods[0].step: (30 min) is shorter than duration (40 min), so slots would overlap'])
})

test('a window that can never offer a slot', () => {
  assert.deepEqual(problems({ ...base, hours: { mon: ['09:00-09:20'] } }), ['hours.mon[0]: never offers a slot: the slot is longer than the window, or than every part of it between breaks'])
  assert.deepEqual(paths({ ...base, hours: { mon: ['09:00-10:00'] }, breaks: { mon: ['09:20-09:45'] } }), ['hours.mon[0]']) // 20 + 15 minutes either side
  assert.deepEqual(paths({ ...base, dates: { '2026-12-27': ['10:00-10:15'] } }), ['dates.2026-12-27[0]'])
  // A piece too short for a slot is dropped, so the normalised config never lists one.
  const e = createSlotEngine({ ...base, hours: { mon: ['09:00-10:30'] }, breaks: { mon: ['09:50-10:00'] } })
  assert.deepEqual(e.config.hours.mon.map((w: { time: string }) => w.time), ['09:00-09:50', '10:00-10:30'])
  const f = createSlotEngine({ ...base, hours: { mon: ['09:00-10:30'] }, breaks: { mon: ['10:05-10:10'] } })
  assert.deepEqual(f.config.hours.mon.map((w: { time: string }) => w.time), ['09:00-10:05']) // 10:10-10:30 can't hold 30 minutes
})

test('a break outside the opening hours on every day it covers', () => {
  assert.deepEqual(problems({ ...base, breaks: { 'mon-fri': ['14:00-15:00'] } }), ['breaks.mon-fri[0]: falls outside the opening hours on every day it covers, so it has no effect'])
  assert.deepEqual(problems({ ...base, breaks: { daily: ['11:00-11:15'] } }), []) // closed at the weekend, used on weekdays
  assert.deepEqual(paths({ ...base, periods: [{ from: '2027-01-01', hours: { mon: ['09:00-10:00'] }, breaks: { mon: ['12:00-12:30'] } }] }), ['periods[0].breaks.mon[0]'])
})

test('holidays that are also special dates, and periods that clash', () => {
  assert.deepEqual(paths({ ...base, holidays: ['2026-12-25'], dates: { '2026-12-25': ['09:00-12:00'] } }), ['dates.2026-12-25'])
  assert.deepEqual(paths({ ...base, holidays: ['2026-12-25'], dates: { '2026-12-25': [] } }), []) // both say closed
  const p = (from: string, until?: string) => ({ from, until, hours: { mon: ['09:00-10:00'] } })
  assert.deepEqual(problems({ ...base, periods: [p('2027-01-01'), p('2027-01-01', '2027-02-01')] }), [
    'periods[1].from: starts on the same day as periods[0], so only the one listed later is used',
  ])
  assert.deepEqual(problems({ ...base, periods: [p('2027-01-10', '2027-01-20'), p('2027-01-01')] }), []) // the later-starting one sits inside
  assert.deepEqual(problems({ ...base, periods: [p('2027-02-01', '2027-01-01')] }), ['periods[0].until: is before from ("2027-02-01")'])
})

test('values of the wrong kind never throw from validateConfig', () => {
  for (const config of [null, 42, 'x', [], {}, { tz: 1 }, { tz: 'UTC', hours: [] }, { tz: 'UTC', hours: { mon: [null, 1, {}] } }]) {
    const r = validateConfig(config)
    assert.equal(r.ok, false, JSON.stringify(config))
    assert.ok(r.issues.length > 0)
  }
  assert.deepEqual(problems(null), ['(config): must be an object with tz and hours, got null'])
  assert.deepEqual(problems({ tz: 'UTC', hours: { mon: [{}] } }), ['hours.mon[0]: needs a time, such as { time: "09:00-13:00" }'])
})
