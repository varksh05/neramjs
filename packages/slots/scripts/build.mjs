/**
 * Builds dist/ and schema.json:
 *   index.js (+ .d.ts)        ESM, from tsc
 *   index.cjs (+ .d.cts)      CommonJS for require(), bundled with neramjs left external
 *   schema.json               JSON Schema for the config, for admin forms and editor autocomplete
 *
 *   npm run build
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { schema } from './schema.mjs'

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
const require = createRequire(join(root, 'package.json'))
const { build } = await import(pathToFileURL(require.resolve('esbuild')).href)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

rmSync(dist, { recursive: true, force: true })
execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' })

await build({
  entryPoints: [join(root, 'src/index.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  target: 'es2022',
  external: ['neramjs', 'neramjs/*'],
  outfile: join(dist, 'index.cjs'),
  banner: { js: `/*! @neramjs/slots v${version} | MIT | github.com/varksh05/neramjs */` },
  logLevel: 'warning',
})

// Types for require(): they point at the ESM declarations, so there's one set of types to keep right.
// A .d.cts can't `export *` from ESM, so each type is named here, with its parameters.
const TYPES = {
  As: '', Out: '<A>', OutputFormat: '', OutputMap: '', SlotRecord: '', Weekday: '', DayKey: '', Clock: '', ClockRange: '', DateString: '', Length: '',
  TimeInput: '', Capacity: '', WindowObject: '', WindowSpec: '', Hours: '', Breaks: '', ScheduleSpec: '', DateExceptions: '', Period: '', TimeRange: '',
  SlotConfig: '', SlotConfigBase: '', SessionSpec: '', SessionJSON: '', WindowJSON: '', WeekJSON: '', SlotConfigJSON: '', Reason: '', VerifyReason: '',
  CheckResult: '<R extends string = M.Reason>', Slot: '<T>', PreparedBookings: '', Bookings: '', QueryOptions: '',
  SlotsOptions: "<A extends M.As = 'neram'>", NextOptions: "<A extends M.As = 'neram'>", SlotTime: '<A extends M.As>',
  SlotsOptionsWith: '<R>', NextOptionsWith: '<R>', FreeOptions: "<A extends M.As = 'neram'>", FreeRange: '<T>', VerifyRequest: '', DayHours: '', SlotConfigIssue: '',
  ValidationResult: '', SlotEngine: '', RecurringSpec: '', EngineOptions: '',
  ServiceSpec: '', ResourceSpec: '', ResourceConfig: '', ResourceConfigJSON: '', ResourceBooking: '', ResourceQueryOptions: '',
  ResourceSlotsOptions: "<A extends M.As = 'neram'>", ResourceSlot: '<T>', ResourceCheckResult: '<R extends string = M.Reason>',
  ResourceVerifyRequest: '', ResourceVerifyResult: '', ResourceEngine: '',
  BookingStatus: '', BookingRecord: '', HoldRequest: '', HoldOptions: '', LifecycleReason: '', LifecycleResult: '',
}
const source = readFileSync(join(root, 'src/types.ts'), 'utf8')
const exported = [...source.matchAll(/^export (?:type|interface) (\w+)/gm)].map((m) => m[1])
const missing = exported.filter((name) => !(name in TYPES))
if (missing.length) throw new Error(`scripts/build.mjs: add ${missing.join(', ')} to TYPES for index.d.cts`)
const args = (params) => (params ? `<${params.slice(1, -1).split(/,(?![^<]*>)/).map((p) => p.trim().split(/\s/)[0]).join(', ')}>` : '')
writeFileSync(
  join(dist, 'index.d.cts'),
  `import type * as M from './index.js' with { 'resolution-mode': 'import' }

export declare const createSlotEngine: typeof M.createSlotEngine
export declare const validateConfig: typeof M.validateConfig
export declare const freeTime: typeof M.freeTime
export declare const createResourceEngine: typeof M.createResourceEngine
export declare const validateResourceConfig: typeof M.validateResourceConfig
export declare const hold: typeof M.hold
export declare const confirm: typeof M.confirm
export declare const cancel: typeof M.cancel
export declare const reschedule: typeof M.reschedule
export declare const active: typeof M.active
export declare const SlotConfigError: typeof M.SlotConfigError
export type SlotConfigError = M.SlotConfigError
${Object.entries(TYPES).map(([name, params]) => `export type ${name}${params} = M.${name}${args(params)}`).join('\n')}
`,
)

writeFileSync(join(root, 'schema.json'), `${JSON.stringify(schema(version), null, 2)}\n`)
console.log(`built @neramjs/slots ${version}`)
