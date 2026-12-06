// Starts the example API server and calls every endpoint, like a frontend and an admin would.
// Run: node examples/api/client.js
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const server = spawn(process.execPath, [fileURLToPath(new URL('./server.js', import.meta.url))], {
  env: { ...process.env, SLOT_NOW: '2026-12-07T08:00:00+05:30', PORT: '0' }, // Monday 7 Dec 2026, 08:00 IST
  stdio: ['ignore', 'pipe', 'inherit'],
})
const [line] = await once(server.stdout, 'data')
const base = `http://localhost:${String(line).match(/\d+/)[0]}`

async function api(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) })
  const type = res.headers.get('content-type') ?? ''
  return { status: res.status, data: res.status === 204 ? null : type.includes('json') ? await res.json() : await res.text() }
}
const show = (title, { status, data }) => console.log(`\n${title}\n  ${status}`, typeof data === 'string' ? `\n${data.trim().replace(/\r/g, '').replace(/^/gm, '    ')}` : JSON.stringify(data))
const hhmm = (iso) => new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(11, 16) // IST, for printing

try {
  // Frontend loads the rules once
  const { data: cfg } = await api('GET', '/api/config')
  console.log(`GET /api/config → version ${cfg.version}, server time ${new Date(cfg.now).toISOString()}`)

  // Day view
  const day = (await api('GET', '/api/days/2026-12-08')).data
  console.log(`\nGET /api/days/2026-12-08 → open ${day.open.map((w) => `${w.from}-${w.to} ${w.label}`).join(', ')}; breaks ${day.breaks.map((b) => `${b.from}-${b.to}`).join(', ')}`)
  console.log('  slots', day.slots.map((s) => hhmm(s.start)).join(' '))

  // Live validation while the user picks a time
  show('GET /api/check?start=2026-12-08T10:21', await api('GET', '/api/check?start=2026-12-08T10:21'))
  show('GET /api/check?start=2026-12-08T17:20', await api('GET', '/api/check?start=2026-12-08T17:20'))

  // Book
  const pick = day.slots.find((s) => hhmm(s.start) === '17:20')
  const booked = await api('POST', '/api/bookings', { start: pick.start, end: pick.end, version: cfg.version, name: 'Asha' })
  show('POST /api/bookings Tue 17:20 (Asha)', booked)

  // Five people press "Book" on the same slot at the same moment
  const race = day.slots.find((s) => hhmm(s.start) === '17:40')
  const results = await Promise.all(['Ravi', 'Meena', 'Arun', 'Divya', 'Karthik'].map((name) =>
    api('POST', '/api/bookings', { start: race.start, end: race.end, version: cfg.version, name })))
  console.log(`\n5 × POST /api/bookings for Tue 17:40 at once → ${results.map((r) => r.status).join(', ')} (${results.filter((r) => r.status === 201).length} booking stored)`)

  // A tampered request on a free slot (18:00): same start, longer end
  const free = day.slots.find((s) => hhmm(s.start) === '18:00')
  show('POST /api/bookings Tue 18:00 with a stretched end', await api('POST', '/api/bookings', { start: free.start, end: '2026-12-08T13:30:00.000Z', version: cfg.version, name: 'Mallory' }))

  // Busy times from Google Calendar (freeBusy) block slots too
  show('PUT /api/busy/google (09:30–10:30 IST on Tue)', await api('PUT', '/api/busy/google', { busy: [{ start: '2026-12-08T04:00:00Z', end: '2026-12-08T05:00:00Z' }] }))
  const after = (await api('GET', '/api/days/2026-12-08')).data
  console.log('  Tue slots now', after.slots.map((s) => hhmm(s.start) + (s.taken ? '✗' : '')).join(' '))

  // Next free slot, and a list for a viewer in London
  show('GET /api/next?after=2026-12-08T16:00', await api('GET', '/api/next?after=2026-12-08T16:00'))
  const london = (await api('GET', '/api/slots?from=2026-12-09&to=2026-12-10&tz=Europe/London')).data
  console.log(`\nGET /api/slots?from=2026-12-09&to=2026-12-10&tz=Europe/London → ${london.count} slots, first: ${london.slots[0].start.local} (London) = ${london.slots[0].start.utc}`)
  show('GET /api/slots?from=2026-12-01&to=2027-06-01 (too large)', await api('GET', '/api/slots?from=2026-12-01&to=2027-06-01'))

  // Calendar file for the booking
  show(`GET /api/bookings/${booked.data.id}/ics`, await api('GET', `/api/bookings/${booked.data.id}/ics`))

  // Admin changes the rules: a bad config is refused, a good one gets a new version
  show('PUT /api/config with an overnight window and a typo', await api('PUT', '/api/config', { ...cfg.config, hours: { ...cfg.config.hours, mon: ['22:00-02:00'] }, minNotise: 60 }))
  const evening = { ...cfg.config, hours: { ...cfg.config.hours, tue: cfg.config.hours.tue.map((w) => (w.label === 'Evening' ? { ...w, time: '17:00-20:00' } : w)) } }
  show('PUT /api/config: Tuesday evening ends at 20:00', await api('PUT', '/api/config', evening))
  const late = day.slots.find((s) => hhmm(s.start) === '20:20')
  show('POST /api/bookings from a page loaded before the change', await api('POST', '/api/bookings', { start: late.start, end: late.end, version: cfg.version, name: 'Old page' }))

  // Cancel frees the slot
  show(`DELETE /api/bookings/${booked.data.id}`, await api('DELETE', `/api/bookings/${booked.data.id}`))
  show('GET /api/check?start=2026-12-08T17:20 after cancelling', await api('GET', '/api/check?start=2026-12-08T17:20'))
} finally {
  server.kill()
}
