/**
 * Edge cases for cron: expressions that can't work, DST, impossible schedules.
 * Moved from neramjs's test/edge-cases.test.ts when cron became its own package.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

// CRON_DIST=1 runs the same suite against the compiled package in dist/.
const { cron }: typeof import('../src/index.ts') = await import(process.env.CRON_DIST ? '../dist/index.js' : '../src/index.ts')

const NY = 'America/New_York'

describe('cron validation and correctness', () => {
  test('rejects expressions that cannot work', () => {
    for (const e of ['', '* * * *', '* * * * * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '*/0 * * * *', '* * * * MON#6', '* * L-40 * *', '* * 0W * *', '* * 32W * *', '1,,2 * * * *', '@reboot']) {
      assert.throws(() => cron(e, { tz: 'UTC' }), RangeError, e)
    }
  })
  test('DST: a skipped time runs once, shifted; a repeated time runs once', () => {
    assert.deepEqual(cron('30 2 * * *', { tz: NY }).take(3, { from: '2026-03-07', as: 'local' }), [
      '2026-03-07T02:30:00',
      '2026-03-08T03:30:00',
      '2026-03-09T02:30:00',
    ])
    assert.deepEqual(cron('30 1 * * *', { tz: NY }).take(3, { from: '2026-10-31', as: 'zoned' }), [
      '2026-10-31T01:30:00-04:00[America/New_York]',
      '2026-11-01T01:30:00-04:00[America/New_York]',
      '2026-11-02T01:30:00-05:00[America/New_York]',
    ])
  })
  test('impossible schedules return nothing quickly', () => {
    const t = Date.now()
    assert.equal(cron('0 0 30 2 *', { tz: 'UTC' }).after('2026-01-01'), null)
    assert.ok(Date.now() - t < 1000)
  })
})
