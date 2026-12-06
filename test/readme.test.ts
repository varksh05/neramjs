/**
 * Runs every ```js block in README.md. A trailing `// → value` comment (or a `// → value` line under a
 * statement) becomes an assertion that the expression equals that value, so the README cannot drift
 * from the library.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = !!process.env.NERAM_DIST
const entry = (p: string) => pathToFileURL(join(root, dist ? `dist/${p}.js` : `src/${p}.ts`)).href

const readme = readFileSync(join(root, 'README.md'), 'utf8').replace(/\r\n/g, '\n') // Windows checkouts use CRLF
const blocks: { code: string; line: number }[] = []
const fence = /```js\n([\s\S]*?)```/g
for (const m of readme.matchAll(fence)) {
  // Examples for @neramjs/recur and @neramjs/slots run in those packages' own tests.
  if (/from '@neramjs\//.test(m[1])) continue
  blocks.push({ code: m[1], line: readme.slice(0, m.index).split('\n').length + 1 })
}

const ARROW = ' // → '

function toModule(code: string, startLine: number): string {
  const lines = code.split('\n')
  const out: string[] = []
  const wrap = (expr: string, expected: string, n: number) =>
    `__check(() => (${expr.trim().replace(/;$/, '')}), ${expected}, ${n}, ${JSON.stringify(expr.trim())})`

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const n = startLine + i
    const trimmed = line.trim()
    if (trimmed.startsWith('// → ')) {
      // expectation for the previous statement
      for (let j = out.length - 1; j >= 0; j--) {
        if (out[j].trim() && !out[j].trim().startsWith('//')) {
          out[j] = wrap(out[j], trimmed.slice(5), n)
          break
        }
      }
      out.push('')
      continue
    }
    const at = line.indexOf(ARROW)
    if (at >= 0 && !trimmed.startsWith('//')) {
      out.push(wrap(line.slice(0, at), line.slice(at + ARROW.length), n))
      continue
    }
    out.push(line)
  }
  return out
    .join('\n')
    .replace(/from 'neramjs'/g, `from '${entry('index')}'`)
}

const dir = mkdtempSync(join(tmpdir(), 'neram-readme-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

let checks = 0
;(globalThis as Record<string, unknown>).__check = (fn: () => unknown, expected: unknown, line: number, src: string) => {
  checks++
  let actual: unknown
  try {
    actual = fn()
  } catch (e) {
    throw new Error(`README line ${line}: \`${src}\` threw ${(e as Error).message}`)
  }
  // Compare plain values: neram values in an expectation are not expected; strings/numbers/arrays/objects are.
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, `README line ${line}: \`${src}\``)
}

for (const [i, b] of blocks.entries()) {
  test(`README example at line ${b.line}`, async () => {
    const file = join(dir, `block${i}.mjs`)
    writeFileSync(file, toModule(b.code, b.line))
    await import(pathToFileURL(file).href)
  })
}

test('README examples actually assert something', () => {
  // The README is short and links to the docs; the docs examples are checked in the varksh05/neramjs-website repository.
  assert.ok(blocks.length >= 3, `found ${blocks.length} blocks`)
  assert.ok(checks >= 6, `only ${checks} checks ran`)
})
