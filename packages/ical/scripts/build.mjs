/**
 * Builds dist/:
 *   index.js (+ .d.ts)        ESM, from tsc
 *   index.cjs (+ .d.cts)      CommonJS for require(), bundled with neramjs left external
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
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

rmSync(dist, { recursive: true, force: true })
execFileSync(process.execPath, [join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'), '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' })

await build({
  entryPoints: [join(root, 'src/index.ts')],
  bundle: true, format: 'cjs', platform: 'neutral', target: 'es2022', logLevel: 'warning',
  external: ['neramjs', 'neramjs/*', '@neramjs/*'],
  outfile: join(dist, 'index.cjs'),
  banner: { js: `/*! ${name} v${version} | MIT | github.com/varksh05/neramjs */` },
})

// Types for require(): they point at the ESM declarations. A .d.cts can't `export *` from ESM, so every export is
// named here; values are found in the source, types are listed with their parameters.
const source = readFileSync(join(root, 'src/index.ts'), 'utf8')
const names = (list) => list.split(',').map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean)
const values = [
  ...[...source.matchAll(/^export (?:function|const|class) (\w+)/gm)].map((m) => m[1]),
  ...[...source.matchAll(/^export \{([^}]+)\} from/gm)].flatMap((m) => names(m[1])),
]
const types = [
  ...[...source.matchAll(/^export (?:type|interface) (\w+)(<[^>]*>)?/gm)].map((m) => [m[1], m[2] ?? '']),
  ...[...source.matchAll(/^export type \{([^}]+)\} from/gm)].flatMap((m) => names(m[1]).map((n) => [n, ''])),
]
// Classes are types too.
for (const m of source.matchAll(/^export (?:class (\w+)|\{([^}]+)\} from)/gm)) {
  for (const n of m[1] ? [m[1]] : names(m[2])) if (/^[A-Z]/.test(n) && !types.some(([t]) => t === n)) types.push([n, ''])
}
const args = (params) => (params ? `<${params.slice(1, -1).split(/,(?![^<]*>)/).map((p) => p.trim().split(/\s/)[0]).join(', ')}>` : '')
writeFileSync(
  join(dist, 'index.d.cts'),
  `import type * as M from './index.js' with { 'resolution-mode': 'import' }

${values.map((v) => `export declare const ${v}: typeof M.${v}`).join('\n')}
${types.map(([t, p]) => `export type ${t}${p} = M.${t}${args(p)}`).join('\n')}
`,
)
console.log(`built ${name} ${version}`)
