/**
 * Checks the package as npm would publish it (run after build):
 *   - only dist/, schema.json and the docs files are packed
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
// Bytes, min+gzip, without neramjs, per export. createSlotEngine: 7.2 kB in 0.1.0; capacity, per-query duration,
// overnight windows, sessions and salesOpen took it to 10.5 kB in 0.2.0; recurring rules to 11.6 kB in 0.3.0. freeTime is its own export, measured as what
// it adds on top, so apps that don't use it don't pay for it.
const BUDGET = 11_700
const FREE_BUDGET = 1_000
// createResourceEngine and the lifecycle helpers (hold, confirm, cancel, reschedule, active) are their own exports too.
const RESOURCES_BUDGET = 2_200
const LIFECYCLE_BUDGET = 800

// 1. What gets packed
const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }))
const files = pack.files.map((f) => f.path).sort()
for (const f of files) assert.match(f, /^(dist\/|schema\.json$|README\.md$|LICENSE$|CHANGELOG\.md$|package\.json$)/, `unexpected file in the package: ${f}`)
for (const f of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'schema.json', 'README.md', 'LICENSE', 'CHANGELOG.md']) assert.ok(files.includes(f), `missing from the package: ${f}`)

// 2. import and require
const esm = await import(pathToFileURL(join(root, 'dist/index.js')).href)
const cjs = require(join(root, 'dist/index.cjs'))
for (const name of ['createSlotEngine', 'validateConfig', 'SlotConfigError', 'freeTime', 'createResourceEngine', 'validateResourceConfig', 'hold', 'confirm', 'cancel', 'reschedule', 'active']) {
  assert.equal(typeof esm[name], 'function', `import: ${name}`)
  assert.equal(typeof cjs[name], 'function', `require: ${name}`)
}
const config = { tz: 'Asia/Kolkata', duration: 30, gap: 10, hours: { 'mon-fri': ['09:00-13:00'] } }
const now = '2026-12-07T08:00'
assert.deepEqual(cjs.createSlotEngine(config).slots('2026-12-08', { now, limit: 3, as: 'local' }), esm.createSlotEngine(config).slots('2026-12-08', { now, limit: 3, as: 'local' }))
assert.equal(cjs.createSlotEngine(config).version, esm.createSlotEngine(config).version)
assert.throws(() => cjs.createSlotEngine({}), cjs.SlotConfigError)

// 3. neramjs stays external
const cjsText = readFileSync(join(root, 'dist/index.cjs'), 'utf8')
assert.match(cjsText, /require\("neramjs"\)/, 'index.cjs should require neramjs')
assert.ok(!/weekdaysShort\s*\(\)\s*\{/.test(cjsText), 'neramjs code looks bundled into index.cjs')

// 4. Size
const { build } = await import(pathToFileURL(require.resolve('esbuild')).href)
const sizeOf = async (names) => {
  const out = await build({
    stdin: { contents: `export { ${names} } from './dist/index.js'`, resolveDir: root, loader: 'js' },
    bundle: true, minify: true, format: 'esm', external: ['neramjs', 'neramjs/*'], write: false, logLevel: 'silent',
  })
  return gzipSync(out.outputFiles[0].contents).length
}
const size = await sizeOf('createSlotEngine, validateConfig, SlotConfigError')
const freeSize = (await sizeOf('createSlotEngine, validateConfig, SlotConfigError, freeTime')) - size
const resourcesSize = (await sizeOf('createSlotEngine, validateConfig, SlotConfigError, createResourceEngine, validateResourceConfig')) - size
const lifecycleSize = (await sizeOf('createSlotEngine, validateConfig, SlotConfigError, hold, confirm, cancel, reschedule, active')) - size
assert.ok(size <= BUDGET, `createSlotEngine: size ${size} B is over the ${BUDGET} B budget`)
assert.ok(freeSize <= FREE_BUDGET, `freeTime adds ${freeSize} B, over its ${FREE_BUDGET} B budget`)
assert.ok(resourcesSize <= RESOURCES_BUDGET, `createResourceEngine adds ${resourcesSize} B, over its ${RESOURCES_BUDGET} B budget`)
assert.ok(lifecycleSize <= LIFECYCLE_BUDGET, `the lifecycle helpers add ${lifecycleSize} B, over their ${LIFECYCLE_BUDGET} B budget`)

// 5. Types for a CommonJS TypeScript project
const tmp = mkdtempSync(join(root, '.types-check-')) // inside the package, so neramjs resolves from its node_modules
try {
  writeFileSync(join(tmp, 'use.cts'), `import slots = require('../dist/index.cjs')
const engine: slots.SlotEngine = slots.createSlotEngine({ tz: 'UTC', duration: 30, hours: { mon: ['09:00-10:00'] } })
const list: slots.Slot<string>[] = engine.slots('2026-12-07', '2026-12-08', { as: 'iso' })
// @ts-expect-error not an output format
engine.slots('2026-12-07', '2026-12-08', { as: 'HH:mm' })
export { list }
`)
  writeFileSync(join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ['use.cts'] }))
  execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', tmp], { stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(`package ok: ${files.length} files; createSlotEngine ${size} B min+gzip (budget ${BUDGET} B), freeTime adds ${freeSize} B (budget ${FREE_BUDGET} B), createResourceEngine ${resourcesSize} B (budget ${RESOURCES_BUDGET} B), lifecycle ${lifecycleSize} B (budget ${LIFECYCLE_BUDGET} B); import and require agree`)
