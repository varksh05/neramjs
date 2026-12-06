/**
 * Builds dist/:
 *   index.js (+ .d.ts)       ESM, from tsc
 *   index.cjs (+ .d.cts)     CommonJS for require(), with neramjs left external
 *   recur.global.js          script tag, after neram.global.js: adds rrule to window.neram.recur
 *
 *   npm run build
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
const require = createRequire(join(root, 'package.json'))
const { build } = await import(pathToFileURL(require.resolve('esbuild')).href)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const banner = { js: `/*! @neramjs/recur v${version} | MIT | github.com/varksh05/neramjs */` }

rmSync(dist, { recursive: true, force: true })
execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' })

await build({
  entryPoints: [join(root, 'src/index.ts')],
  bundle: true, format: 'cjs', platform: 'neutral', target: 'es2022', banner, logLevel: 'warning',
  external: ['neramjs', 'neramjs/*'],
  outfile: join(dist, 'index.cjs'),
})

// Script tag: neramjs comes from window.neram, and its internals from the hidden symbol neram.global.js sets, so
// the page has one copy of neramjs. Load neram.global.js first. Schedule isn't on that symbol (pages using only dates
// would pay for it), so it's bundled here from the installed neramjs, with its own imports pointed at window.neram.
const schedule = join(dirname(require.resolve('neramjs/package.json')), 'dist', 'schedule.js')
const fromWindow = {
  name: 'neramjs-from-window',
  setup(b) {
    b.onResolve({ filter: /^neramjs(\/internal)?$/ }, (args) => ({ path: args.path, namespace: 'window' }))
    b.onResolve({ filter: /^\.\/(neram|duration)\.js$/ }, (args) => (args.importer === schedule ? { path: 'neramjs', namespace: 'window' } : undefined))
    b.onLoad({ filter: /.*/, namespace: 'window' }, (args) => ({
      loader: 'js',
      resolveDir: root,
      contents: `const neram = globalThis.neram
if (typeof neram !== 'function') throw new Error('@neramjs/recur: load neram.global.js before recur.global.js')
${args.path === 'neramjs'
    ? 'module.exports = { neram, Neram: neram.Neram, Duration: neram.Duration, duration: neram.duration, isDuration: neram.isDuration }'
    : `module.exports = { ...neram[Symbol.for('neramjs.internal')], Schedule: require(${JSON.stringify(schedule)}).Schedule }`}`,
    }))
  },
}
await build({
  stdin: {
    contents: `import * as recur from './src/index.ts'\nglobalThis.neram.recur = Object.assign(globalThis.neram.recur || {}, recur)\n`,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, minify: true, format: 'iife', platform: 'browser', target: 'es2022', banner, legalComments: 'none',
  plugins: [fromWindow], logLevel: 'warning',
  outfile: join(dist, 'recur.global.js'),
})

// Types for require(): they point at the ESM declarations.
const esm = `with { 'resolution-mode': 'import' }`
writeFileSync(
  join(dist, 'index.d.cts'),
  `import type * as R from './index.js' ${esm}

export declare const rrule: typeof R.rrule
export declare const parseRRule: typeof R.parseRRule
export declare const RRule: typeof R.RRule
export declare const Schedule: typeof R.Schedule
export type RRule = R.RRule
export type Schedule = R.Schedule
export type ByDay = R.ByDay
export type Frequency = R.Frequency
export type RRuleJSON = R.RRuleJSON
export type RRuleOptions = R.RRuleOptions
export type RRuleOverride = R.RRuleOverride
export type RRuleOverrideJSON = R.RRuleOverrideJSON
export type Weekday = R.Weekday
export type As = R.As
export type Formatter<T = unknown> = R.Formatter<T>
export type Instance<T> = R.Instance<T>
export type OccurrenceRecord = R.OccurrenceRecord
export type Out<A> = R.Out<A>
export type OutputFormat = R.OutputFormat
export type OutputMap = R.OutputMap
`,
)
console.log(`built @neramjs/recur ${version}`)
