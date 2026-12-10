/**
 * Checks the package as npm would publish it (run after build):
 *   - only dist/ and the docs files are packed
 *   - import and require both work, share neramjs's copy, and give the same answers
 *   - neramjs is not bundled in (it's a peer dependency)
 *   - the script build works after neram.global.js
 *   - TypeScript users of require() get types
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'

const root = resolve(import.meta.dirname, '..')
const require = createRequire(join(root, 'package.json'))

// 1. What gets packed
const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }))
const files = pack.files.map((f) => f.path.replaceAll('\\', '/')).sort()
for (const f of files) assert.match(f, /^(dist\/|README\.md$|LICENSE$|CHANGELOG\.md$|package\.json$)/, `unexpected file in the package: ${f}`)
for (const f of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'dist/recur.global.js']) assert.ok(files.includes(f), `missing: ${f}`)

// 2. import and require
const esm = await import(pathToFileURL(join(root, 'dist/index.js')).href)
const cjs = require(join(root, 'dist/index.cjs'))
const { neram } = await import('neramjs')
const rule = { freq: 'weekly', byDay: ['MO', 'WE', 'FR'], dtstart: '2026-12-07 09:00', tz: 'Asia/Kolkata' }
assert.deepEqual(cjs.rrule(rule).take(3, { as: 'iso' }), esm.rrule(rule).take(3, { as: 'iso' }))
assert.ok(neram.isNeram(esm.rrule(rule).all({ limit: 1 })[0]), 'ESM results are values of the installed neramjs')

// 3. neramjs stays external
const cjsText = readFileSync(join(root, 'dist/index.cjs'), 'utf8')
assert.match(cjsText, /require\("neramjs\/internal"\)/)
assert.ok(!cjsText.includes('function wallToEpoch'), 'neramjs internals look bundled into index.cjs')

// 4. Script tag, after neram.global.js
const sandbox = { Intl, Date, Math }
sandbox.globalThis = sandbox
runInNewContext(readFileSync(require.resolve('neramjs/global'), 'utf8'), sandbox)
runInNewContext(readFileSync(join(root, 'dist/recur.global.js'), 'utf8'), sandbox)
assert.deepEqual([...sandbox.neram.recur.rrule(rule).all({ limit: 2, as: 'local' })], ['2026-12-07T09:00:00', '2026-12-09T09:00:00']) // copied: the sandbox's arrays are from another realm
assert.ok(sandbox.neram.isNeram(sandbox.neram.recur.rrule(rule).all({ limit: 1 })[0]), 'the script build shares the page\'s neramjs')
assert.ok(!readFileSync(join(root, 'dist/recur.global.js'), 'utf8').includes('function wallToEpoch'), 'neramjs bundled into recur.global.js')

// 5. Types for a CommonJS TypeScript project
const tmp = mkdtempSync(join(root, '.types-check-'))
try {
  writeFileSync(join(tmp, 'use.cts'), `import recur = require('../dist/index.cjs')
const r: recur.RRule = recur.rrule({ freq: 'weekly', byDay: ['MO'], dtstart: '2026-12-07 09:00', tz: 'UTC' })
const iso: string[] = r.take(2, { from: '2026-12-01', as: 'iso' })
const opts: recur.RRuleJSON = r.toJSON()
const override: recur.RRuleOverrideJSON | undefined = opts.overrides?.[0]
// @ts-expect-error freq is required
recur.rrule({ dtstart: '2026-01-01' })
export { iso, override }
`)
  writeFileSync(join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ['use.cts'] }))
  execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', tmp], { stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(`package ok: ${files.length} files, import, require and the script build agree and share neramjs`)
