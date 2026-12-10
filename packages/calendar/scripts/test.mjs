/**
 * Runs the tests on any platform (Windows has no `VAR=1 cmd` syntax).
 *   node scripts/test.mjs           against src/
 *   node scripts/test.mjs --dist    against dist/ (build first)
 * TZ defaults to UTC, so results don't depend on the machine; set TZ to try another zone.
 */
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const files = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.ts')).sort().map((f) => join(root, 'test', f))
const env = { ...process.env, TZ: process.env.TZ || 'UTC' }
if (process.argv.includes('--dist')) env.CALENDAR_DIST = '1'
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', env, cwd: root })
process.exit(r.status ?? 1)
