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
const BUDGET = 5_500 // bytes, min+gzip, without neramjs

const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }))
const files = pack.files.map((f) => f.path).sort()
for (const f of files) assert.match(f, /^(dist\/|README\.md$|LICENSE$|CHANGELOG\.md$|package\.json$)/, `unexpected file in the package: ${f}`)
for (const f of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'README.md', 'LICENSE', 'CHANGELOG.md']) assert.ok(files.includes(f), `missing from the package: ${f}`)

const esm = await import(pathToFileURL(join(root, 'dist/index.js')).href)
const cjs = require(join(root, 'dist/index.cjs'))
const NAMES = ['parseDate', 'findDates', 'Context', 'hour24']
for (const name of NAMES) {
  assert.equal(typeof esm[name], 'function', `import: ${name}`)
  assert.equal(typeof cjs[name], 'function', `require: ${name}`)
}
const run = (m) => m.findDates('fri 2-4pm or next mon at 9', { ref: '2026-12-10 09:00', zone: 'UTC' }).map((r) => [r.text, r.ambiguous, (r.date ?? r.interval.start).toISOString()])
assert.deepEqual(run(cjs), run(esm))
assert.deepEqual(run(cjs)[0], ['fri 2-4pm', false, '2026-12-11T14:00:00.000Z'])
assert.equal(typeof cjs.en.find, 'function')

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
  writeFileSync(join(tmp, 'use.cts'), `import nat = require('../dist/index.cjs')
const r: nat.NaturalResult | null = nat.parseDate('tomorrow', { zone: 'UTC' })
const lang: nat.Language = nat.en
// @ts-expect-error not an option
nat.parseDate('today', { reference: 1 })
export { r, lang }
`)
  writeFileSync(join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ['use.cts'] }))
  execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', tmp], { stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(`package ok: ${files.length} files; ${size} B min+gzip (budget ${BUDGET} B); import and require agree`)
