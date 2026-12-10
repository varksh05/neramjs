/**
 * Checks the package as npm would publish it (run after build):
 *   - only dist/ and the docs files are packed
 *   - import and require both work, and give the same answers
 *   - neramjs is not bundled in (it's a peer dependency)
 *   - the size stays within budget (min+gzip, neramjs excluded)
 *   - TypeScript users of require() get types
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = resolve(import.meta.dirname, '..')
const require = createRequire(join(root, 'package.json'))
// bytes, min+gzip, without neramjs, @neramjs/recur and @neramjs/calendar. About a third is the Windows zone table.
const BUDGET = 10_000

const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }))
const files = pack.files.map((f) => f.path).sort()
for (const f of files) assert.match(f, /^(dist\/|README\.md$|LICENSE$|CHANGELOG\.md$|package\.json$)/, `unexpected file in the package: ${f}`)
for (const f of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'README.md', 'LICENSE', 'CHANGELOG.md']) assert.ok(files.includes(f), `missing from the package: ${f}`)

const esm = await import(pathToFileURL(join(root, 'dist/index.js')).href)
const cjs = require(join(root, 'dist/index.cjs'))
const NAMES = ['parseICS', 'toICS', 'occurrences', 'expand', 'resolveZone']
for (const name of NAMES) {
  assert.equal(typeof esm[name], 'function', `import: ${name}`)
  assert.equal(typeof cjs[name], 'function', `require: ${name}`)
}
const ics = (m) => m.toICS([{ uid: 'x', summary: 'Standup', start: '2026-12-07 09:00', zone: 'Asia/Kolkata', duration: 'PT15M', rrule: 'FREQ=DAILY;COUNT=3' }], { now: '2026-12-10T00:00:00Z', vtimezone: true })
assert.equal(ics(cjs), ics(esm))
assert.deepEqual(cjs.expand(cjs.parseICS(ics(cjs)), '2026-12-01', '2027-01-01').map((o) => o.start.format('DD HH:mm')), ['07 09:00', '08 09:00', '09 09:00'])
assert.equal(cjs.resolveZone('W. Europe Standard Time'), 'Europe/Berlin')

const cjsText = readFileSync(join(root, 'dist/index.cjs'), 'utf8')
assert.match(cjsText, /require\("neramjs"\)/, 'index.cjs should require neramjs')
assert.match(cjsText, /require\("@neramjs\/recur"\)/, 'index.cjs should require @neramjs/recur')
assert.match(cjsText, /require\("@neramjs\/calendar"\)/, 'index.cjs should require @neramjs/calendar')
assert.ok(!/weekdaysShort\s*\(\)\s*\{/.test(cjsText), 'neramjs code looks bundled into index.cjs')

const { build } = await import(pathToFileURL(require.resolve('esbuild')).href)
const out = await build({
  stdin: { contents: `export { ${NAMES.join(', ')} } from './dist/index.js'`, resolveDir: root, loader: 'js' },
  bundle: true, minify: true, format: 'esm', external: ['neramjs', 'neramjs/*', '@neramjs/*'], write: false, logLevel: 'silent',
})
const size = gzipSync(out.outputFiles[0].contents).length
assert.ok(size <= BUDGET, `size ${size} B is over the ${BUDGET} B budget`)

const tmp = mkdtempSync(join(root, '.types-check-'))
try {
  writeFileSync(join(tmp, 'use.cts'), `import ical = require('../dist/index.cjs')
const cal: ical.ICalendar = ical.parseICS('')
const ev: ical.ICalEvent | undefined = cal.events[0]
const text: string = ical.toICS(cal, { vtimezone: true })
// @ts-expect-error not an option
ical.toICS(cal, { timezones: true })
export { ev, text }
`)
  writeFileSync(join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ['use.cts'] }))
  execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', tmp], { stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(`package ok: ${files.length} files; ${size} B min+gzip (budget ${BUDGET} B); import and require agree`)
