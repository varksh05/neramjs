/**
 * Checks the package the way users get it: pack the tarball, install it into an empty project, then use
 * every documented import path from ESM, CommonJS, TypeScript and a bundler.
 *
 *   npm run test:package      (builds first)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' })
const ok = (msg) => console.log(`✔ ${msg}`)

// 1. Tarball contents -------------------------------------------------------------------------------
const [packed] = JSON.parse(run(npm, ['pack', '--json', '--pack-destination', tmpdir()], root))
const files = packed.files.map((f) => f.path.replaceAll('\\', '/'))
for (const bad of ['src/', 'test/', 'bench/', 'scripts/', '.github/', 'website/', 'assets/', 'tsconfig.json', 'node_modules/']) {
  assert.ok(!files.some((f) => f.startsWith(bad)), `tarball must not contain ${bad}`)
}
const targets = new Set()
const collect = (entry) => (typeof entry === 'string' ? targets.add(entry) : Object.values(entry).forEach(collect))
collect(pkg.exports)
for (const t of [...targets, pkg.main, pkg.types, pkg.unpkg]) {
  assert.ok(files.includes(t.replace(/^\.\//, '')), `export target ${t} is missing from the tarball`)
}
ok(`tarball: ${files.length} files, ${(packed.size / 1024).toFixed(1)} KB packed, every export target present, no sources or tests`)

// Core size limit (ROADMAP.md): features that don't fit go in their own package.
const CORE_LIMIT = 17 * 1024
const coreGz = gzipSync(readFileSync(join(root, 'dist/neram.min.js'))).length
assert.ok(coreGz <= CORE_LIMIT, `core is ${(coreGz / 1024).toFixed(1)} KB gzipped, over the ${CORE_LIMIT / 1024} KB limit`)
ok(`core size: ${(coreGz / 1024).toFixed(1)} KB gzipped (limit ${CORE_LIMIT / 1024} KB)`)

// 2. Install into an empty project ------------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'neramjs-consumer-'))
const tarball = join(tmpdir(), packed.filename)
try {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }))
  run(npm, ['install', '--no-audit', '--no-fund', '--ignore-scripts', tarball], dir)
  ok('installs into an empty project with no other dependencies')

  // 3. ESM, every import path
  writeFileSync(
    join(dir, 'esm.mjs'),
    `import neramDefault, { neram, duration, Neram } from 'neramjs'
import * as internal from 'neramjs/internal'
import { neram as neramMin } from 'neramjs/min'
import pkg from 'neramjs/package.json' with { type: 'json' }
const out = [
  neram('2026-12-04T09:00:00Z').tz('Asia/Kolkata').format('YYYY-MM-DD HH:mm'),
  neramDefault === neram, neram() instanceof Neram, duration('PT90M').asMinutes(),
  internal.INTERNAL_VERSION, new Date(internal.wallToEpoch({ y: 2026, M: 11, D: 4, h: 9, m: 0, s: 0, ms: 0 }, 'Asia/Kolkata')).toISOString(),
  neramMin.utc('2026-01-01').add(1, 'month').format('YYYY-MM-DD'),
  pkg.name,
]
console.log(JSON.stringify(out))
`,
  )
  assert.deepEqual(JSON.parse(run(process.execPath, ['esm.mjs'], dir)), [
    '2026-12-04 14:30', true, true, 90, 1, '2026-12-04T03:30:00.000Z', '2026-02-01', 'neramjs',
  ])
  ok("ESM: 'neramjs', 'neramjs/internal', 'neramjs/min', 'neramjs/package.json'")

  // 4. CommonJS, Day.js style: require() returns the function itself
  writeFileSync(
    join(dir, 'cjs.cjs'),
    `const neram = require('neramjs')
const { neram: named, duration, Neram } = require('neramjs')
const internal = require('neramjs/internal')
console.log(JSON.stringify([
  typeof neram, named === neram, neram.default === neram, neram() instanceof Neram,
  neram.utc('2026-12-04').add(1, 'day').format('YYYY-MM-DD'), duration('PT1H').asMinutes(),
  internal.INTERNAL_VERSION, typeof internal.wallToEpoch,
]))
`,
  )
  assert.deepEqual(JSON.parse(run(process.execPath, ['cjs.cjs'], dir)), [
    'function', true, true, true, '2026-12-05', 60, 1, 'function',
  ])
  ok("CommonJS: require('neramjs') is the neram function; require('neramjs/internal') loads from the same bundle")

  // 4b. Script tag: window.neram
  {
    const code = readFileSync(join(dir, 'node_modules', 'neramjs', 'dist', 'neram.global.js'), 'utf8')
    const sandbox = { Intl, Date, Math }
    sandbox.globalThis = sandbox
    const { runInNewContext } = await import('node:vm')
    runInNewContext(code, sandbox)
    assert.equal(typeof sandbox.neram, 'function', 'neram.global.js sets window.neram')
    assert.equal(sandbox.neram.utc('2026-12-04').format('YYYY-MM-DD'), '2026-12-04')
    // The internals for the package script builds, on a hidden symbol, not as a visible property.
    assert.equal(typeof sandbox.neram[Symbol.for('neramjs.internal')]?.wallToEpoch, 'function')
    assert.ok(!Object.keys(sandbox.neram).includes('internal'))
    // Every internal except Schedule, which the package script builds bundle themselves.
    const onGlobal = Object.keys(sandbox.neram[Symbol.for('neramjs.internal')]).sort()
    const expected = Object.keys(await import('neramjs/internal')).filter((k) => k !== 'Schedule').sort()
    assert.deepEqual([...onGlobal], expected, 'scripts/entries/global.ts must list every internal but Schedule')
  }
  ok('script tag: neram.global.js sets window.neram, with the internals for @neramjs/recur and @neramjs/cron hidden on a symbol')

  // 5. TypeScript consumers: Node16/NodeNext and bundler resolution, strict
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
  writeFileSync(
    join(dir, 'consumer.mts'),
    `import { neram, type Neram, type NeramInput, type Duration, type NeramLocaleData } from 'neramjs'
import { wallToEpoch, INTERNAL_VERSION, type Wall } from 'neramjs/internal'

const d: Neram = neram.tz('2026-12-04 09:00', 'Asia/Kolkata')
const input: NeramInput = '2026-12-04'
const iso: string = d.add(1, 'day').toISOString()
const n: number = d.diff(input, 'day')
const dur: Duration = neram.duration({ hours: 1 })
const ld: NeramLocaleData = d.localeData()
const months: string[] = ld.months()
const one: string = ld.months(d)
const wall: Wall = { y: 2026, M: 11, D: 4, h: 9, m: 0, s: 0, ms: 0 }
const epoch: number = wallToEpoch(wall, 'Asia/Kolkata')
const internalVersion: number = INTERNAL_VERSION
const strictBooking: Neram = neram.tz('2026-03-08 02:30', 'America/New_York', { disambiguation: 'reject' })
// @ts-expect-error not a disambiguation
neram.tz('2026-03-08 02:30', 'America/New_York', { disambiguation: 'nearest' })
// @ts-expect-error months are numbers
neram().month('December')
// @ts-expect-error unknown unit
neram().add(1, 'fortnight')
export { iso, n, dur, months, one, epoch, internalVersion, strictBooking }
`,
  )
  for (const [module, resolution] of [['nodenext', 'nodenext'], ['esnext', 'bundler'], ['node16', 'node16']]) {
    run(process.execPath, [tsc, '--noEmit', '--strict', '--skipLibCheck', 'false', '--module', module, '--moduleResolution', resolution, '--target', 'es2022', 'consumer.mts'], dir)
  }
  writeFileSync(
    join(dir, 'consumer.cts'),
    `import neram = require('neramjs')
import internal = require('neramjs/internal')

const d: neram.Neram = neram.tz('2026-12-04 09:00', 'Asia/Kolkata')
const input: neram.NeramInput = '2026-12-04'
const n: number = d.diff(input, 'day')
const same: typeof neram = neram.neram
const dur: neram.Duration = neram.duration({ hours: 1 })
const mode: neram.Disambiguation = 'later'
const later: neram.Neram = neram.tz('2026-11-01 01:30', 'America/New_York', { disambiguation: mode })
const epoch: number = internal.wallToEpoch({ y: 2026, M: 11, D: 4, h: 9, m: 0, s: 0, ms: 0 }, 'UTC')
// @ts-expect-error unknown unit
neram().add(1, 'fortnight')
export { n, same, dur, epoch, later }
`,
  )
  for (const [module, resolution] of [['nodenext', 'nodenext'], ['node16', 'node16']]) {
    run(process.execPath, [tsc, '--noEmit', '--strict', '--module', module, '--moduleResolution', resolution, '--target', 'es2022', 'consumer.cts'], dir)
  }
  ok('TypeScript: types resolve and check under nodenext, node16 and bundler resolution (strict), for import and require')

  // 6. Bundler: browser bundle runs, no recurrence code in core, unused code is dropped
  const { build } = await import('esbuild')
  const bundle = async (code) => {
    const r = await build({
      stdin: { contents: code, resolveDir: dir, loader: 'js' },
      bundle: true, minify: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent',
    })
    return r.outputFiles[0].text
  }
  const core = await bundle(`import { neram } from 'neramjs'; console.log(neram.utc('2026-12-04').format('YYYY-MM-DD'))`)
  const nothing = await bundle(`import { neram } from 'neramjs'`)
  assert.ok(!core.includes('BYSETPOS'), 'core bundle must not contain recurrence code')
  assert.ok(nothing.length < 200, `an unused import should bundle to almost nothing, got ${nothing.length} bytes`)
  writeFileSync(join(dir, 'bundle.mjs'), core)
  assert.equal(run(process.execPath, ['bundle.mjs'], dir).trim(), '2026-12-04')
  ok(`bundler (esbuild, browser): core ${(core.length / 1024).toFixed(1)} KB minified; unused imports tree-shake away`)

  // 7. engines field matches what CI tests
  assert.equal(pkg.engines.node, '>=20.19')
  assert.ok(existsSync(join(root, 'dist', 'index.d.ts')))
  console.log(`\nPackage OK on Node ${process.version}`)
} finally {
  rmSync(dir, { recursive: true, force: true })
  rmSync(tarball, { force: true })
}
