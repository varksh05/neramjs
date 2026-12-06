// The CommonJS bundle: core and the internals @neramjs/recur uses, so require('neramjs') and
// require('neramjs/internal') share one copy (one set of zone and locale caches).
export { neram, Neram, Duration, duration, isDuration } from '../../src/index.ts'
export * as internal from '../../src/internal.ts'
