/**
 * Builds dist/:
 *   index.js, internal.js (+ .d.ts)       ESM, from tsc
 *   neram.min.js                          minified ESM bundle (neramjs/min)
 *   cjs/neram.cjs                         one CommonJS bundle holding core and the internals, so both share one copy
 *   index.cjs, internal.cjs (+ .d.cts)    what require('neramjs') and require('neramjs/internal') load
 *   neram.global.js                       script tag: window.neram
 *
 * neramjs/internal is not public API: it's what @neramjs/recur and @neramjs/cron (packages/) build on.
 *
 *   npm run build
 */
import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
const { version } = JSON.parse(execFileSync(process.execPath, ['-p', 'JSON.stringify(require("./package.json"))'], { cwd: root, encoding: 'utf8' }))
const banner = `/*! neramjs v${version} | MIT | github.com/varksh05/neramjs */`

rmSync(dist, { recursive: true, force: true })
execFileSync(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' })

const common = { bundle: true, minify: true, target: 'es2022', legalComments: 'none', logLevel: 'warning', banner: { js: banner } }
const entry = (name) => join(root, 'scripts', 'entries', name)

await Promise.all([
  build({ ...common, entryPoints: [join(root, 'src/index.ts')], format: 'esm', outfile: join(dist, 'neram.min.js') }),
  // Readable CommonJS for Node and tools that still require(): not minified, so stack traces stay useful.
  build({ ...common, minify: false, entryPoints: [entry('cjs.ts')], format: 'cjs', platform: 'node', outfile: join(dist, 'cjs', 'neram.cjs') }),
  build({ ...common, entryPoints: [entry('global.ts')], format: 'iife', platform: 'browser', outfile: join(dist, 'neram.global.js') }),
])

// require('neramjs') returns the neram function itself, as require('dayjs') does. The named exports hang off it,
// so `const { neram, duration } = require('neramjs')` and TypeScript's esModuleInterop default import work too.
writeFileSync(
  join(dist, 'index.cjs'),
  `'use strict'
const lib = require('./cjs/neram.cjs')
const neram = lib.neram
for (const key of ['Neram', 'Duration', 'duration', 'isDuration']) {
  Object.defineProperty(neram, key, { value: lib[key], writable: true, configurable: true })
}
Object.defineProperty(neram, 'neram', { value: neram, writable: true, configurable: true })
Object.defineProperty(neram, 'default', { value: neram, writable: true, configurable: true })
module.exports = neram
`,
)
writeFileSync(join(dist, 'internal.cjs'), `'use strict'\nmodule.exports = require('./cjs/neram.cjs').internal\n`)

// Types for require(). They point at the ESM declarations, so there is one set of types to keep right.
const esm = `with { 'resolution-mode': 'import' }`
writeFileSync(
  join(dist, 'index.d.cts'),
  `import type * as M from './index.js' ${esm}

type NeramExport = typeof M.neram & {
  readonly neram: NeramExport
  readonly default: NeramExport
  readonly Neram: typeof M.Neram
  readonly Duration: typeof M.Duration
  readonly duration: typeof M.duration
  readonly isDuration: typeof M.isDuration
}
declare const neram: NeramExport
declare namespace neram {
  export type Neram = M.Neram
  export type Duration = M.Duration
  export type BusinessDayOptions = M.BusinessDayOptions
  export type CalendarOptions = M.CalendarOptions
  export type DateObject = M.DateObject
  export type EpochLike = M.EpochLike
  export type NeramConfig = M.NeramConfig
  export type NeramEnvironment = M.NeramEnvironment
  export type NeramInput = M.NeramInput
  export type ParseOptions = M.ParseOptions
  export type TzOptions = M.TzOptions
  export type Disambiguation = M.Disambiguation
  export type Plugin = M.Plugin
  export type DurationInput = M.DurationInput
  export type DurationObject = M.DurationObject
  export type DurationUnit = M.DurationUnit
  export type RelativeTimeOptions = M.RelativeTimeOptions
  export type Unit = M.Unit
  export type UnitInput = M.UnitInput
  export type MonthOf = M.MonthOf
  export type NeramLocaleData = M.NeramLocaleData
  export type WeekdayOf = M.WeekdayOf
  export type WeekInfo = M.WeekInfo
}
export = neram
`,
)
writeFileSync(
  join(dist, 'internal.d.cts'),
  `import type * as I from './internal.js' ${esm}

export declare const civilFromDays: typeof I.civilFromDays
export declare const dayOfYear: typeof I.dayOfYear
export declare const daysInMonth: typeof I.daysInMonth
export declare const daysInYear: typeof I.daysInYear
export declare const weekOfYear: typeof I.weekOfYear
export declare const weeksInYear: typeof I.weeksInYear
export declare const formatList: typeof I.formatList
export declare const localeData: typeof I.localeData
export declare const ordinal: typeof I.ordinal
export declare const normalizeZone: typeof I.normalizeZone
export declare const utcFromParts: typeof I.utcFromParts
export declare const wallOfMs: typeof I.wallOfMs
export declare const wallToEpoch: typeof I.wallToEpoch
export declare const INTERNAL_VERSION: typeof I.INTERNAL_VERSION
export declare const Schedule: typeof I.Schedule
export type Schedule = I.Schedule
export type Wall = I.Wall
export type As = I.As
export type Formatter<T = unknown> = I.Formatter<T>
export type Instance<T> = I.Instance<T>
export type OccurrenceRecord = I.OccurrenceRecord
export type Out<A> = I.Out<A>
export type OutputFormat = I.OutputFormat
export type OutputMap = I.OutputMap
`,
)
console.log(`built neramjs ${version}`)
