// RFC 5545 section 3.1: content lines, folding, parameters and TEXT escaping.

export interface ICalProperty {
  /** Upper case: "DTSTART", "X-WR-CALNAME". */
  name: string
  /** Parameter names upper case; a parameter with several values is an array. */
  params: Record<string, string | string[]>
  /** The raw value, still escaped. */
  value: string
}

/** Join folded lines: a line break followed by a space or tab continues the line. */
export function unfold(text: string): string[] {
  return text.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter((l) => l.trim() !== '')
}

/** "DTSTART;TZID=Europe/Paris:20261210T090000" → { name, params, value }, or null when it isn't a content line. */
export function parseLine(line: string): ICalProperty | null {
  let i = 0
  const n = line.length
  while (i < n && line[i] !== ';' && line[i] !== ':') i++
  const name = line.slice(0, i).trim().toUpperCase()
  if (!name || i >= n || !/^[A-Z0-9-]+$/.test(name)) return null
  const params: Record<string, string | string[]> = {}
  while (line[i] === ';') {
    i++
    const eq = line.indexOf('=', i)
    if (eq < 0) return null
    const key = line.slice(i, eq).trim().toUpperCase()
    i = eq + 1
    const values: string[] = []
    for (;;) {
      let v = ''
      if (line[i] === '"') {
        const close = line.indexOf('"', i + 1)
        if (close < 0) return null
        v = line.slice(i + 1, close)
        i = close + 1
      } else {
        const start = i
        while (i < n && line[i] !== ',' && line[i] !== ';' && line[i] !== ':') i++
        v = line.slice(start, i)
      }
      values.push(v)
      if (line[i] === ',') { i++; continue }
      break
    }
    params[key] = values.length === 1 ? values[0] : values
  }
  if (line[i] !== ':') return null
  return { name, params, value: line.slice(i + 1) }
}

export const param = (p: ICalProperty, key: string): string | undefined => {
  const v = p.params[key]
  return Array.isArray(v) ? v[0] : v
}

/** TEXT values: \n, \, \; and \\ (RFC 5545 3.3.11). */
export function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
}

export function escapeText(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')
}

/** Split a list value on commas that aren't escaped. */
export function splitList(v: string): string[] {
  const out: string[] = []
  let cur = ''
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '\\' && i + 1 < v.length) { cur += v[i] + v[i + 1]; i++; continue }
    if (v[i] === ',') { out.push(cur); cur = ''; continue }
    cur += v[i]
  }
  out.push(cur)
  return out
}

const quoteParam = (v: string): string => (/[;:,"]/.test(v) ? `"${v.replace(/"/g, "'")}"` : v)

export function writeLine(p: ICalProperty): string {
  let head = p.name
  for (const [k, v] of Object.entries(p.params)) {
    head += `;${k}=${(Array.isArray(v) ? v : [v]).map(quoteParam).join(',')}`
  }
  return fold(`${head}:${p.value}`)
}

const encoder = new TextEncoder()

/** Lines longer than 75 octets continue on the next line after a space, never splitting a UTF-8 character. */
export function fold(line: string): string {
  if (encoder.encode(line).length <= 75) return line
  const parts: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const b = encoder.encode(ch).length
    const max = parts.length ? 74 : 75 // continuation lines start with a space
    if (bytes + b > max) {
      parts.push(cur)
      cur = ''
      bytes = 0
    }
    cur += ch
    bytes += b
  }
  parts.push(cur)
  return parts.join('\r\n ')
}
