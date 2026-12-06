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
for (const f of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'dist/cron.global.js']) assert.ok(files.includes(f), `missing: ${f}`)

// 2. import and require
const esm = await import(pathToFileURL(join(root, 'dist/index.js')).href)
const cjs = require(join(root, 'dist/index.cjs'))
const { neram } = await import('neramjs')
const expr = ['0 9 * * MON-FRI', { tz: 'Asia/Kolkata' }]
assert.deepEqual(cjs.cron(...expr).take(3, { from: '2026-12-04', as: 'iso' }), esm.cron(...expr).take(3, { from: '2026-12-04', as: 'iso' }))
assert.ok(neram.isNeram(esm.cron(...expr).after('2026-12-04 10:00')), 'ESM results are values of the installed neramjs')
assert.equal(esm.cron(...expr).after('2026-12-04 10:00', { as: 'iso' }), '2026-12-07T03:30:00.000Z')

// 3. neramjs stays external
const cjsText = readFileSync(join(root, 'dist/index.cjs'), 'utf8')
assert.match(cjsText, /require\("neramjs\/internal"\)/)
assert.ok(!cjsText.includes('function wallToEpoch'), 'neramjs internals look bundled into index.cjs')

// 4. Script tag, after neram.global.js
const sandbox = { Intl, Date, Math }
sandbox.globalThis = sandbox
runInNewContext(readFileSync(require.resolve('neramjs/global'), 'utf8'), sandbox)
runInNewContext(readFileSync(join(root, 'dist/cron.global.js'), 'utf8'), sandbox)
assert.deepEqual([...sandbox.neram.recur.cron(...expr).take(2, { from: '2026-12-04', as: 'local' })], ['2026-12-04T09:00:00', '2026-12-07T09:00:00']) // copied: the sandbox's arrays are from another realm
assert.ok(sandbox.neram.isNeram(sandbox.neram.recur.cron(...expr).after('2026-12-04')), 'the script build shares the page\'s neramjs')
assert.ok(!readFileSync(join(root, 'dist/cron.global.js'), 'utf8').includes('function wallToEpoch'), 'neramjs bundled into recur.global.js')

// 5. Types for a CommonJS TypeScript project
const tmp = mkdtempSync(join(root, '.types-check-'))
try {
  writeFileSync(join(tmp, 'use.cts'), `import cron = require('../dist/index.cjs')
const c: cron.Cron = cron.cron('0 9 * * *', { tz: 'UTC' })
const iso: string[] = c.take(2, { from: '2026-12-01', as: 'iso' })
const opts: cron.CronOptions = { tz: 'UTC' }
// @ts-expect-error the expression is required
cron.cron()
export { iso, opts }
`)
  writeFileSync(join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ['use.cts'] }))
  execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', tmp], { stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(`package ok: ${files.length} files, import, require and the script build agree and share neramjs`)
