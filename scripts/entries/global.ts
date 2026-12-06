// <script src="neram.global.js"> sets window.neram, the function itself, as Day.js does.
// The internals that @neramjs/recur's and @neramjs/cron's script builds need sit on a hidden symbol, so they share
// this copy of neramjs. Schedule is left out: it's about 1 kB that pages using only dates would pay for, so those
// script builds bundle it themselves. The package check makes sure this list matches src/internal.ts.
import { neram, Neram, Duration } from '../../src/index.ts'
import {
  INTERNAL_VERSION, civilFromDays, dayOfYear, daysInMonth, daysInYear, weekOfYear, weeksInYear, formatList, localeData,
  ordinal, normalizeZone, utcFromParts, wallOfMs, wallToEpoch,
} from '../../src/internal.ts'

const internal = {
  INTERNAL_VERSION, civilFromDays, dayOfYear, daysInMonth, daysInYear, weekOfYear, weeksInYear, formatList, localeData,
  ordinal, normalizeZone, utcFromParts, wallOfMs, wallToEpoch,
}
Object.assign(neram, { Neram, Duration })
Object.defineProperty(neram, Symbol.for('neramjs.internal'), { value: Object.freeze(internal) })
;(globalThis as Record<string, unknown>).neram = neram
