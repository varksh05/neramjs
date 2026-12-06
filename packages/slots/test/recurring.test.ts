// recurring: repeat rules (RRULE) for days a weekly table can't say, with rrule from @neramjs/recur.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rrule } from '@neramjs/recur'
const { createSlotEngine, validateConfig } = await import(process.env.SLOTS_DIST ? '../dist/index.js' : '../src/index.ts')

const NOW = '2027-03-01T00:00'
const hhmm = (d) => d.format('HH:mm')
const day = (e, date, opts = {}) => e.slots(date, date.slice(0, 8) + String(+date.slice(8) + 1).padStart(2, '0'), { now: NOW, as: hhmm, ...opts }).map((s) => s.start)

// A barber: weekdays 10-12. Alternate Saturdays from 6 March 2027 open 09-11; the first Monday of the month is
// closed; Wednesdays have a 10:30-11:00 break.
const barber = (extra = {}) => createSlotEngine({
  tz: 'Europe/London',
  duration: 30,
  hours: { 'mon-fri': ['10:00-12:00'] },
  recurring: [
    { rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', from: '2027-03-06', hours: ['09:00-11:00'], label: 'Alternate Saturdays' },
    { rule: 'FREQ=MONTHLY;BYDAY=1MO', from: '2027-03-01', closed: true, label: 'Stock day' },
    { rule: 'FREQ=WEEKLY;BYDAY=WE', from: '2027-03-01', breaks: ['10:30-11:00'] },
  ],
  ...extra,
}, { rrule })

test('a rule gives its days their own hours, closes them, or adds breaks', () => {
  const e = barber()
  assert.deepEqual(day(e, '2027-03-06'), ['09:00', '09:30', '10:00', '10:30'])   // first alternate Saturday
  assert.deepEqual(day(e, '2027-03-13'), [])                                     // the Saturday between
  assert.deepEqual(day(e, '2027-03-20'), ['09:00', '09:30', '10:00', '10:30'])
  assert.deepEqual(day(e, '2027-03-01'), [])                                     // first Monday: closed
  assert.deepEqual(day(e, '2027-03-08'), ['10:00', '10:30', '11:00', '11:30'])   // second Monday: usual hours
  assert.deepEqual(day(e, '2027-03-03'), ['10:00', '11:00', '11:30'])            // Wednesday: the break cuts 10:30
  assert.equal(e.check('2027-03-01T10:00', { now: NOW }).reason, 'closed')
  assert.equal(e.hoursOn('2027-03-06').recurring, 'Alternate Saturdays')
  assert.equal(e.hoursOn('2027-03-03').recurring, 'FREQ=WEEKLY;BYDAY=WE')
  assert.equal(e.hoursOn('2027-03-04').recurring, undefined)
})

test('a later rule wins on a day two rules hit; dates beat rules; holidays close', () => {
  const e = barber({
    recurring: [
      { rule: 'FREQ=WEEKLY;BYDAY=FR', from: '2027-03-01', hours: ['14:00-15:00'] },
      { rule: 'FREQ=MONTHLY;BYDAY=-1FR', from: '2027-03-01', hours: ['16:00-17:00'], label: 'Last Friday' },
    ],
    dates: { '2027-03-12': ['08:00-09:00'] },
    holidays: ['2027-03-19'],
  })
  assert.deepEqual(day(e, '2027-03-05'), ['14:00', '14:30'])
  assert.deepEqual(day(e, '2027-03-26'), ['16:00', '16:30'])     // last Friday: the later rule
  assert.deepEqual(day(e, '2027-03-12'), ['08:00', '08:30'])     // dates win
  assert.deepEqual(day(e, '2027-03-19'), [])                     // holiday
})

test('from and until bound a rule', () => {
  const e = barber({ recurring: [{ rule: 'FREQ=WEEKLY;BYDAY=TU', from: '2027-03-09', until: '2027-03-16', closed: true }] })
  assert.equal(day(e, '2027-03-02').length, 4)
  assert.equal(day(e, '2027-03-09').length, 0)
  assert.equal(day(e, '2027-03-16').length, 0)
  assert.equal(day(e, '2027-03-23').length, 4)
})

test('a rule reaches years ahead, past the first block of days', () => {
  const e = barber()
  assert.deepEqual(day(e, '2028-08-07', { now: '2028-08-01T00:00' }), [])           // the first Monday of Aug 2028
  assert.equal(day(e, '2028-08-14', { now: '2028-08-01T00:00' }).length, 4)
})

test('the config reads back to the same version and the same slots', () => {
  const e = barber({ periods: [{ from: '2027-06-01', until: '2027-08-31', hours: { 'mon-fri': ['09:00-11:00'] }, breaks: {} }] })
  const again = createSlotEngine(JSON.parse(JSON.stringify(e.config)), { rrule })
  assert.equal(again.version, e.version)
  for (const d of ['2027-03-03', '2027-03-06', '2027-03-01', '2027-06-02', '2027-06-07', '2027-06-12']) assert.deepEqual(day(again, d), day(e, d), d)
})

test('a config without recurring keeps its version and needs no rrule', () => {
  const plain = { tz: 'UTC', duration: 30, hours: { mon: ['09:00-10:00'] } }
  assert.equal(createSlotEngine(plain).version, createSlotEngine(plain, { rrule }).version)
  assert.equal('recurring' in createSlotEngine(plain).config, false)
})

test('problems: no rrule, bad rules, bad shapes', () => {
  const problems = (recurring, options = { rrule }) =>
    validateConfig({ tz: 'UTC', hours: { mon: ['09:00-10:00'] }, recurring }, options).issues.map((i) => `${i.path}: ${i.message}`)
  assert.match(problems([{ rule: 'FREQ=WEEKLY', from: '2027-03-01', closed: true }], {}).join(), /needs rrule from @neramjs\/recur/)
  assert.ok(problems([{ rule: 'FREQ=NOPE', from: '2027-03-01', closed: true }]).some((p) => p.startsWith('recurring[0].rule')))
  assert.ok(problems([{ rule: 'FREQ=WEEKLY', closed: true }]).some((p) => p.startsWith('recurring[0].from')))
  assert.ok(problems([{ rule: 'FREQ=WEEKLY', from: '2027-03-01' }]).some((p) => p.startsWith('recurring[0]')))
  assert.ok(problems([{ rule: 'FREQ=WEEKLY', from: '2027-03-01', closed: true, colour: 'red' }]).some((p) => p.startsWith('recurring[0].colour')))
  assert.ok(problems('weekly').some((p) => p.startsWith('recurring')))
})

test('an overnight window from a rule runs into the next day', () => {
  const e = createSlotEngine({
    tz: 'UTC', duration: 60, hours: {},
    recurring: [{ rule: 'FREQ=MONTHLY;BYDAY=1FR', from: '2027-03-01', hours: ['22:00-02:00'], label: 'Late night' }],
  }, { rrule })
  assert.deepEqual(e.slots('2027-03-05', '2027-03-07', { now: NOW, as: hhmm }).map((s) => s.start), ['22:00', '23:00', '00:00', '01:00'])
  assert.equal(e.check('2027-03-06T01:00', { now: NOW }).ok, true)
})
