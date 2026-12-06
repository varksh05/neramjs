// Starts the resources example server and uses it the two ways a frontend can:
//   A. ask the server for free times;
//   B. load the team config and busy times once, and calculate in the browser with the same engine.
// Run: npm run build && node examples/resources/client.js
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { createResourceEngine } from '@neramjs/slots'

const server = spawn(process.execPath, [fileURLToPath(new URL('./server.js', import.meta.url))], {
  env: { ...process.env, SLOT_NOW: '2027-03-15T09:00:00+05:30', PORT: '0' }, // Monday 15 March 2027, 09:00 IST
  stdio: ['ignore', 'pipe', 'inherit'],
})
const [line] = await once(server.stdout, 'data')
const base = `http://localhost:${String(line).match(/\d+/)[0]}`

async function api(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) })
  return { status: res.status, data: res.status === 204 ? null : await res.json() }
}
const times = (slots) => slots.map((s) => `${s.time}(${s.resources.join('+')})`).join(' ')

try {
  // A. The server calculates
  console.log('A. GET /api/slots?service=haircut&date=2027-03-17')
  console.log('  ', times((await api('GET', '/api/slots?service=haircut&date=2027-03-17')).data))
  console.log('   massage:', times((await api('GET', '/api/slots?service=massage&date=2027-03-17')).data).slice(0, 60), '...')

  // Book 12:00 with anyone: both Asha and Ravi are free, the server picks one
  const { data: { version } } = await api('GET', '/api/team')
  const first = await api('POST', '/api/bookings', { service: 'haircut', start: '2027-03-17T12:00:00+05:30', resource: 'any', version, name: 'Priya' })
  console.log('\nPOST haircut 12:00, anyone        →', first.status, first.data)
  console.log('POST confirm the first hold       →', (await api('POST', `/api/bookings/${first.data.id}/confirm`)).data)
  const second = await api('POST', '/api/bookings', { service: 'haircut', start: '2027-03-17T12:00:00+05:30', resource: 'any', version, name: 'Kiran' })
  console.log('POST haircut 12:00, anyone again  →', second.status, second.data)
  const third = await api('POST', '/api/bookings', { service: 'haircut', start: '2027-03-17T12:00:00+05:30', resource: 'any', version, name: 'Sam' })
  console.log('POST haircut 12:00, a third time  →', third.status, third.data)
  const early = await api('POST', '/api/bookings', { service: 'haircut', start: '2027-03-17T11:30:00+05:30', resource: 'asha', version, name: 'Lena' })
  console.log('POST haircut 11:30 with Asha      →', early.status, early.data, ' (45 minutes and 15 to clean up run into her 12:00)')
  const colour = await api('POST', '/api/bookings', { service: 'colour', start: '2027-03-17T12:15:00+05:30', resource: 'asha', version, name: 'Lena' })
  console.log('POST colour 12:15 with Asha       →', colour.status, colour.data, ' (two hours run into her 13:00 break)')
  const stale = await api('POST', '/api/bookings', { service: 'beard', start: '2027-03-17T13:00:00+05:30', version: 'old', name: 'Joe' })
  console.log('POST with an old version          →', stale.status, stale.data)

  console.log('\nA. haircut on 17 March after two bookings')
  console.log('  ', times((await api('GET', '/api/slots?service=haircut&date=2027-03-17')).data))

  // B. The browser calculates: load the team and the busy times once, then every date and service is instant
  const { data: team } = await api('GET', '/api/team')
  const { data: busy } = await api('GET', '/api/busy?from=2027-03-15T00:00:00Z&to=2027-03-25T00:00:00Z')
  const local = createResourceEngine(team.config)
  console.log(`\nB. browser: team version ${local.version} (server ${team.version}), ${busy.length} busy ranges, no names`)
  const hhmm = (ms) => new Date(ms + 330 * 60_000).toISOString().slice(11, 16)
  const inBrowser = local.slots('haircut', '2027-03-17', '2027-03-18', { bookings: busy, now: team.now, as: 'epoch' })
  console.log('  ', inBrowser.map((s) => `${hhmm(s.start)}(${s.resources.join('+')})`).join(' '))
  const { data: fromServer } = await api('GET', '/api/slots?service=haircut&date=2027-03-17')
  console.log('   same as the server:', JSON.stringify(inBrowser.map((s) => [hhmm(s.start), s.resources])) === JSON.stringify(fromServer.map((s) => [s.time, s.resources])))

  // Cancel: the next query shows the time free again
  await api('DELETE', `/api/bookings/${first.data.id}`)
  console.log('\nDELETE the first booking, then haircut on 17 March')
  console.log('  ', times((await api('GET', '/api/slots?service=haircut&date=2027-03-17')).data))
} finally {
  server.kill()
}
