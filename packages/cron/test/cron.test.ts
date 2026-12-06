import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

// CRON_DIST=1 runs the same suite against the compiled package in dist/.
const { cron }: typeof import('../src/index.ts') = await import(process.env.CRON_DIST ? '../dist/index.js' : '../src/index.ts')

const NY = 'America/New_York'
const IST = 'Asia/Kolkata'

describe('cron', () => {
  const take = (expr: string, from: string, n = 3, tz = 'UTC', fmt = 'YYYY-MM-DD HH:mm:ss') =>
    cron(expr, { tz }).take(n, { from, as: (d) => d.format(fmt) })

  test('weekdays at 9 in Kolkata', () => {
    assert.deepEqual(cron('0 9 * * MON-FRI', { tz: IST }).take(3, { from: '2026-12-04 10:00', as: 'iso' }), [
      '2026-12-07T03:30:00.000Z', '2026-12-08T03:30:00.000Z', '2026-12-09T03:30:00.000Z',
    ])
  })

  test('steps, lists, ranges, names, 7 = Sunday', () => {
    assert.deepEqual(take('*/15 9-10 * * *', '2026-12-07 09:50'), ['2026-12-07 10:00:00', '2026-12-07 10:15:00', '2026-12-07 10:30:00'])
    assert.deepEqual(take('0 0 1 JAN,JUL *', '2026-02-01'), ['2026-07-01 00:00:00', '2027-01-01 00:00:00', '2027-07-01 00:00:00'])
    assert.deepEqual(take('0 12 * * 7', '2026-12-01', 1, 'UTC', 'ddd'), ['Sun'])
    assert.deepEqual(take('0 12 * * FRI-MON', '2026-12-01', 4, 'UTC', 'ddd'), ['Fri', 'Sat', 'Sun', 'Mon'])
  })

  test('seconds field and macros', () => {
    assert.deepEqual(take('*/20 * * * * *', '2026-12-07 10:00:05'), ['2026-12-07 10:00:20', '2026-12-07 10:00:40', '2026-12-07 10:01:00'])
    assert.deepEqual(take('@daily', '2026-12-07 10:00', 1), ['2026-12-08 00:00:00'])
    assert.deepEqual(take('@hourly', '2026-12-07 10:00', 1), ['2026-12-07 11:00:00'])
  })

  test('Quartz extras: L, L-2, 15W, LW, 5L, 5#3', () => {
    assert.deepEqual(take('0 0 L * *', '2026-01-15', 2, 'UTC', 'MM-DD'), ['01-31', '02-28'])
    assert.deepEqual(take('0 0 L-2 * *', '2026-02-01', 1, 'UTC', 'MM-DD'), ['02-26'])
    assert.deepEqual(take('0 0 15W * *', '2026-08-01', 1, 'UTC', 'ddd MM-DD'), ['Fri 08-14']) // 15 Aug 2026 is a Saturday
    assert.deepEqual(take('0 0 LW * *', '2026-05-01', 1, 'UTC', 'ddd MM-DD'), ['Fri 05-29'])
    assert.deepEqual(take('0 0 * * 5L', '2026-12-01', 1, 'UTC', 'MM-DD'), ['12-25'])
    assert.deepEqual(take('0 10 * * FRI#3', '2026-12-01', 2, 'UTC', 'YYYY-MM-DD'), ['2026-12-18', '2027-01-15'])
  })

  test('day-of-month OR day-of-week when both are set; AND when one is *', () => {
    assert.deepEqual(take('0 0 13 * FRI', '2026-02-01', 3, 'UTC', 'MM-DD ddd'), ['02-06 Fri', '02-13 Fri', '02-20 Fri'])
    assert.deepEqual(take('0 0 */10 * MON', '2026-12-01', 1, 'UTC', 'MM-DD ddd'), ['12-21 Mon'])
  })

  test('DST: skipped time runs shifted, repeated time runs once', () => {
    assert.deepEqual(take('30 2 * * *', '2026-03-07', 3, NY, 'MM-DD HH:mm Z'), ['03-07 02:30 -05:00', '03-08 03:30 -04:00', '03-09 02:30 -04:00'])
    assert.deepEqual(take('30 1 * * *', '2026-10-31', 3, NY, 'MM-DD HH:mm Z'), ['10-31 01:30 -04:00', '11-01 01:30 -04:00', '11-02 01:30 -05:00'])
  })

  test('start, end, between, before, all', () => {
    const c = cron('0 9 * * *', { tz: IST, start: '2026-12-01', end: '2026-12-03 23:59' })
    assert.deepEqual(c.all({ as: 'local' }), ['2026-12-01T09:00:00', '2026-12-02T09:00:00', '2026-12-03T09:00:00'])
    assert.equal(c.between('2026-12-02', '2026-12-31').length, 2)
    // A fixed start: without one, before() never looks earlier than now, so this would depend on today's date.
    assert.equal(cron('0 9 * * *', { tz: IST, start: '2026-12-01' }).before('2026-12-07 08:00', { as: 'local' }), '2026-12-06T09:00:00')
    assert.throws(() => cron('0 9 * * *').all(), RangeError)
  })

  test('impossible schedules end instead of hanging', () => {
    assert.deepEqual(take('0 0 30 2 *', '2026-01-01'), [])
  })

  test('invalid expressions throw', () => {
    for (const bad of ['', '* * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '*/0 * * * *', '* * * * FOO']) {
      assert.throws(() => cron(bad), RangeError, bad)
    }
  })

  test('serialises', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(cron('0 9 * * 1-5', { tz: IST }))), { expression: '0 9 * * 1-5', tz: IST })
  })
})
