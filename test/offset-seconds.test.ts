import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
const { neram }: typeof import('../src/index.ts') = await import(process.env.NERAM_DIST ? '../dist/index.js' : '../src/index.ts')

/** The wall time Intl gives for an instant in a zone, to the second. */
function intlWall(ms: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms))
  const v = (t: string) => parts.find((p) => p.type === t)!.value
  return `${v('year')}-${v('month')}-${v('day')} ${v('hour')}:${v('minute')}:${v('second')}`
}

describe('offsets with seconds (local mean time before standard time)', () => {
  test('a wall time is read with the exact offset, as Temporal reads it', () => {
    const d = neram.tz('1903-03-09 23:42', 'America/Argentina/Ushuaia')
    assert.equal(d.toISOString(), '1903-03-10T03:58:48.000Z')
    assert.equal(d.utcOffset(), -256.8)
    assert.equal(d.format('HH:mm:ss'), '23:42:00')
  })

  test('Z and ZZ write the seconds, and the text reads back to the same instant', () => {
    const d = neram.tz('1903-03-09 23:42', 'America/Argentina/Ushuaia')
    assert.equal(d.format(), '1903-03-09T23:42:00-04:16:48')
    assert.equal(d.format('ZZ'), '-041648')
    assert.equal(neram(d.format()).valueOf(), d.valueOf())
    assert.equal(neram('1903-03-09 23:42:00 -04:16:48', 'YYYY-MM-DD HH:mm:ss Z').valueOf(), d.valueOf())
  })

  test('offsets in whole minutes are written as before', () => {
    assert.equal(neram.tz('2026-12-04 09:00', 'Asia/Kolkata').format(), '2026-12-04T09:00:00+05:30')
    assert.equal(neram.tz('2026-07-04 09:00', 'America/New_York').utcOffset(), -240)
  })

  test('a fixed offset with seconds works as a zone and with utcOffset()', () => {
    assert.equal(neram.tz('1903-03-10T03:58:48Z', '-04:16:48').format(), '1903-03-09T23:42:00-04:16:48')
    assert.equal(neram('2026-12-04T10:00Z').utcOffset('-04:16:48').format('HH:mm:ss'), '05:43:12')
  })

  test('adding months across a change of old offsets keeps the wall time', () => {
    // Algiers moved from local mean time (+00:12:12) to Paris Mean Time (+00:09:21) in 1891.
    const d = neram.tz('1891-11-03 18:32', 'Africa/Algiers')
    assert.equal(d.subtract(13, 'month').format('YYYY-MM-DD HH:mm:ss'), '1890-10-03 18:32:00')
    assert.equal(d.subtract(13, 'month').add(13, 'month').valueOf(), d.valueOf())
  })

  test('wall times match Intl to the second in every zone, 1800 to 1970', () => {
    for (const zone of Intl.supportedValuesOf('timeZone')) {
      for (let t = Date.UTC(1800, 0, 1); t < Date.UTC(1970, 0, 1); t += 397 * 86400000 + 4321987) {
        const got = neram.tz(t, zone).format('YYYY-MM-DD HH:mm:ss')
        if (got !== intlWall(t, zone)) assert.fail(`${zone} at ${new Date(t).toISOString()}: ${got} ≠ ${intlWall(t, zone)}`)
      }
    }
  })

  test('a wall time read in a zone gives back the same wall time, 1800 to 1970', () => {
    for (const zone of ['America/Argentina/Ushuaia', 'Africa/Algiers', 'Europe/Amsterdam', 'Asia/Kolkata', 'Africa/Monrovia']) {
      for (let t = Date.UTC(1800, 0, 1); t < Date.UTC(1970, 0, 1); t += 89 * 86400000 + 3600000) {
        const wall = intlWall(t, zone)
        assert.equal(neram.tz(wall, zone).format('YYYY-MM-DD HH:mm:ss'), wall, `${zone} ${wall}`)
      }
    }
  })
})
