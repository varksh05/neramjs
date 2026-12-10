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
const BUDGET = 2_000 // bytes, min+gzip, without neramjs

const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }))
const files = pack.files.map((f) => f.path).sort()
for (const f of files) assert.match(f, /^(dist\/|README\.md$|LICENSE$|CHANGELOG\.md$|package\.json$)/, `unexpected file in the package: ${f}`)
for (const f of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'README.md', 'LICENSE', 'CHANGELOG.md']) assert.ok(files.includes(f), `missing from the package: ${f}`)

const esm = await import(pathToFileURL(join(root, 'dist/index.js')).href)
const cjs = require(join(root, 'dist/index.cjs'))
const NAMES = ['monthGrid', 'zoneInfo', 'transitions', 'isValidZone', 'isValidLocale']
for (const name of NAMES) {
  assert.equal(typeof esm[name], 'function', `import: ${name}`)
  assert.equal(typeof cjs[name], 'function', `require: ${name}`)
}
const keys = (m) => m.monthGrid('2026-12-10', { zone: 'UTC', locale: 'en-GB' }).days.map((d) => d.key)
assert.deepEqual(keys(cjs), keys(esm))
assert.deepEqual(cjs.transitions('Europe/Paris', '2026-01-01', '2027-01-01').map((t) => t.wallBefore), ['2026-03-29T02:00:00', '2026-10-25T03:00:00'])

const cjsText = readFileSync(join(root, 'dist/index.cjs'), 'utf8')
assert.match(cjsText, /require\("neramjs"\)/, 'index.cjs should require neramjs')
assert.ok(!/weekdaysShort\s*\(\)\s*\{/.test(cjsText), 'neramjs code looks bundled into index.cjs')

const { build } = await import(pathToFileURL(require.resolve('esbuild')).href)
const out = await build({
  stdin: { contents: `export { ${NAMES.join(', ')} } from './dist/index.js'`, resolveDir: root, loader: 'js' },
  bundle: true, minify: true, format: 'esm', external: ['neramjs', 'neramjs/*'], write: false, logLevel: 'silent',
})
const size = gzipSync(out.outputFiles[0].contents).length
assert.ok(size <= BUDGET, `size ${size} B is over the ${BUDGET} B budget`)

const tmp = mkdtempSync(join(root, '.types-check-'))
try {
  writeFileSync(join(tmp, 'use.cts'), `import cal = require('../dist/index.cjs')
const grid: cal.MonthGrid = cal.monthGrid('2026-12-10', { weekStart: 1 })
const day: cal.CalendarDay = grid.weeks[0][0]
const info: cal.ZoneInfo = cal.zoneInfo('Asia/Kolkata')
// @ts-expect-error weekStart is a number
cal.monthGrid('2026-12-10', { weekStart: 'mon' })
export { day, info }
`)
  writeFileSync(join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ['use.cts'] }))
  execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', tmp], { stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(`package ok: ${files.length} files; ${size} B min+gzip (budget ${BUDGET} B); import and require agree`)
