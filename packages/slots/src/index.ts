/**
 * @neramjs/slots: booking slots from opening hours.
 *
 * ```js
 * import { createSlotEngine } from '@neramjs/slots'
 *
 * const shop = createSlotEngine({ tz: 'Asia/Kolkata', duration: 30, gap: 10, hours: { 'mon-fri': ['09:00-13:00'] } })
 * shop.slots('2026-12-08', '2026-12-09', { as: 'local' })
 * shop.check('2026-12-08T09:40')   // { ok: true, ... } or { ok: false, reason: 'off-grid', ... }
 * ```
 */
export { createSlotEngine, validateConfig, SlotConfigError } from './engine.ts'
export type * from './types.ts'
export { freeTime } from './free.ts'
export { createResourceEngine, validateResourceConfig } from './resources.ts'
export { hold, confirm, cancel, reschedule, active } from './lifecycle.ts'
