/**
 * Runs neramjs in real browser engines (Chromium, Firefox and WebKit, which is Safari's engine) and checks that
 * every answer matches Node's. Uses the script builds, loaded in order as a page would: dist/neram.global.js, then
 * @neramjs/recur's and @neramjs/cron's. Run `npm run build` here and in packages/recur and packages/cron first.
 *
 *   npm run test:browsers                  all three engines
 *   BROWSERS=webkit npm run test:browsers  one engine
 *
 * Each engine runs in three host time zones, and every IANA zone's offset is compared with the offset the
 * engine's own Intl gives, at dates from 1900 to 2100.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'

const bundle = ['../dist/neram.global.js', '../packages/recur/dist/recur.global.js', '../packages/cron/dist/cron.global.js']
  .map((f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8'))
  .join('\n;\n')

/** Runs in Node and in each browser, with `neram` from the browser build. Returns [name, answer] pairs. */
function checks(neram) {
  const { rrule, cron } = neram.recur
  const out = []
  const check = (name, f) => {
    try {
      out.push([name, JSON.stringify(f())])
    } catch (e) {
      out.push([name, `threw ${e?.name}`]) // engines word error messages differently
    }
  }
  check('wall time in a zone', () => neram.tz('2026-12-04 15:30', 'Asia/Kolkata').toISOString())
  check('convert to a zone', () => neram('2026-12-04T09:00:00Z').tz('Asia/Tokyo').format('YYYY-MM-DD HH:mm'))
  check('DST spring forward', () => neram('2027-03-14T07:30:00Z').tz('America/New_York').format('YYYY-MM-DD HH:mm Z'))
  check('skipped wall time', () => neram.tz('2026-03-08 02:30', 'America/New_York').format())
  check('repeated wall time, later', () =>
    neram.tz('2026-11-01 01:30', 'America/New_York', { disambiguation: 'later' }).format())
  check('Lord Howe half-hour DST', () => neram('2026-10-04T12:00:00Z').tz('Australia/Lord_Howe').format('HH:mm Z'))
  check('Kathmandu +05:45', () => neram('2026-12-04T00:00:00Z').tz('Asia/Kathmandu').format('HH:mm Z'))
  check('add 1 month from Jan 31', () => neram('2026-01-31').add(1, 'month').format('YYYY-MM-DD'))
  check('add in a zone across DST', () => neram.tz('2026-03-07 09:00', 'America/New_York').add(1, 'day').format())
  check('startOf day in a zone', () => neram('2026-12-04T03:00:00Z').tz('America/Los_Angeles').startOf('day').format())
  check('custom format parse', () => neram('04/12/2026', 'DD/MM/YYYY').format('YYYY-MM-DD'))
  check('invalid date', () => neram('2026-02-30').isValid())
  check('diff in days', () => neram('2026-12-10').diff('2026-12-04', 'day'))
  check('business days', () =>
    neram.utc('2026-12-04').addBusinessDays(3, { holidays: ['2026-12-08'] }).format('YYYY-MM-DD'))
  check('ISO week', () => [neram('2026-12-31').isoWeek(), neram('2027-01-01').isoWeek()])
  check('relative time', () => neram('2026-12-01').from('2026-12-04'))
  check('French format', () => neram.utc('2026-12-04').locale('fr').format('dddd D MMMM YYYY'))
  check('Tamil month', () => neram.utc('2026-12-04').locale('ta').format('MMMM'))
  check('Japanese format', () => neram.utc('2026-12-04').locale('ja').format('YYYY年M月D日 dddd'))
  check('duration', () => [neram.duration('PT1H30M').asMinutes(), neram.duration({ hours: 2 }).humanize()])
  check('ISO week and ordinal dates', () => [neram.utc('2026-W50-3').format('YYYY-MM-DD'), neram.utc('2026-344').format('YYYY-MM-DD')])
  check('HTTP date', () => neram('Thu, 10 Dec 2026 10:00:00 GMT').toISOString())
  check('fallback off', () => neram('Dec 10 2026', { fallback: false }).isValid())
  check('week tokens parse', () => neram.utc('2026 50 3', 'gggg ww d').format('YYYY-MM-DD'))
  check('week of month', () => neram.utc('2026-11-30').weekStart(1).weekOfMonth())
  check('interval split across DST', () =>
    neram.interval(neram.tz('2026-03-07', 'America/New_York'), neram.tz('2026-03-10', 'America/New_York')).splitBy({ days: 1 }).map((i) => i.length('hour')))
  check('interval difference', () =>
    neram.interval('2026-12-10T08:00Z/2026-12-10T18:00Z').difference(neram.interval('2026-12-10T09:00Z/PT2H')).map((i) => [i.start.toISOString(), i.end.toISOString()]))
  check('interval in the locale', () => [
    neram.interval(neram.utc('2026-12-10'), neram.utc('2026-12-12')).toLocaleString({ dateStyle: 'medium' }),
    neram.interval(neram.utc('2026-12-10 09:00'), 'PT2H30M').toLocaleString({ hour: 'numeric', minute: '2-digit' }),
  ])
  check('weekly rule across DST', () =>
    rrule({ freq: 'weekly', dtstart: '2026-03-01 09:00', tz: 'America/New_York', count: 3 }).all().map((d) => d.format()))
  check('rule text round trip', () =>
    rrule({ freq: 'monthly', byDay: '-1FR', dtstart: '2026-12-01 10:00', tz: 'Europe/London', count: 4 })
      .toString())
  check('cron in a zone', () =>
    cron('30 9 * * MON-FRI', { tz: 'Asia/Kolkata' }).take(3, { from: '2026-12-04 10:00', as: 'iso' }))
  return out
}

/** Runs only in the browser: neramjs offsets against the engine's own Intl, for every zone it knows. */
function offsetSweep(neram) {
  const ref = (ms, zone) => {
    const p = {}
    for (const x of new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(ms)) p[x.type] = x.value
    let y = +p.year
    if (/^b/i.test(p.era)) y = 1 - y
    const d = new Date(0)
    d.setUTCFullYear(y, p.month - 1, +p.day)
    d.setUTCHours(p.hour % 24, +p.minute, +p.second, 0)
    // to the second: offsets before standard time have seconds (-00:16:08 is -16.133… minutes), and neram keeps them
    return Math.round((d.getTime() - (ms - (((ms % 1000) + 1000) % 1000))) / 1000) / 60 || 0
  }
  const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['America/New_York', 'Europe/London']
  const bad = []
  let n = 0
  for (const zone of zones) {
    for (let t = Date.UTC(1900, 0, 1); t < Date.UTC(2100, 0, 1); t += 211 * 86400000 + 4321000) {
      n++
      const a = neram(t).tz(zone).utcOffset(), b = ref(t, zone)
      if (a !== b && bad.length < 5) bad.push(`${zone} at ${new Date(t).toISOString()}: ${a} ≠ ${b}`)
    }
  }
  return { zones: zones.length, n, bad }
}

// Expected answers: the same build, run in Node.
globalThis.window = globalThis
new Function(bundle)()
const expected = checks(globalThis.neram)
const broken = expected.filter(([, v]) => v.startsWith('threw'))
if (broken.length) throw new Error(`checks that fail in Node too: ${broken.map(([k]) => k).join(', ')}`)
if (process.env.SHOW) for (const [k, v] of expected) console.log(`${k.padEnd(28)} ${v}`)

const engines = { chromium, firefox, webkit }
const only = process.env.BROWSERS?.split(',')
let failed = 0
for (const [name, engine] of Object.entries(engines)) {
  if (only && !only.includes(name)) continue
  const browser = await engine.launch()
  const version = browser.version()
  for (const timezoneId of ['UTC', 'America/Santiago', 'Asia/Kolkata']) {
    const page = await (await browser.newContext({ timezoneId, locale: 'en-US' })).newPage()
    await page.addScriptTag({ content: bundle })
    const got = await page.evaluate(`(${checks})(window.neram)`)
    const diffs = got.filter(([k, v], i) => v !== expected[i][1]).map(([k, v]) => {
      return `    ${k}: ${v}\n      Node: ${expected.find(([e]) => e === k)[1]}`
    })
    let sweep = ''
    if (timezoneId === 'UTC') {
      const s = await page.evaluate(`(${offsetSweep})(window.neram)`)
      sweep = `, offsets ${s.n.toLocaleString('en')} in ${s.zones} zones`
      for (const b of s.bad) diffs.push(`    offset: ${b}`)
    }
    console.log(`${diffs.length ? '✖' : '✔'} ${name} ${version}, host zone ${timezoneId}: ${got.length} checks${sweep}`)
    if (diffs.length) console.log(diffs.join('\n'))
    failed += diffs.length
    await page.close()
  }
  await browser.close()
}
if (failed) {
  console.error(`\n${failed} differences from Node`)
  process.exit(1)
}
