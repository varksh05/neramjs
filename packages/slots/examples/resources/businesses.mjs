// One resource engine for different businesses: only the config changes.
// Run: npm run build && node examples/resources/businesses.mjs
import { fileURLToPath } from 'node:url'
import { createResourceEngine } from '@neramjs/slots'

export const businesses = {
  clinic: {
    tz: 'Asia/Kolkata', step: 15, minNotice: 'PT2H',
    services: { consult: { duration: 15 }, followup: { duration: 15 }, 'full-checkup': { duration: 45 }, ecg: { duration: 30 } },
    resources: [
      { id: 'dr-rao', services: ['consult', 'followup', 'full-checkup'],
        hours: { 'mon-sat': ['09:00-13:00', '17:00-20:00'] }, holidays: ['2027-03-20'] },
      { id: 'dr-iyer', services: ['consult', 'followup'],
        hours: { 'mon,wed,fri': ['10:00-14:00'] } },
      { id: 'ecg-room', services: ['ecg'],
        hours: { 'mon-sat': ['08:00-12:00'] } },
    ],
  },

  gym: {
    tz: 'Europe/London', step: 30,
    services: { 'pt-session': { duration: 60 }, assessment: { duration: 90 }, intro: { duration: 30 } },
    resources: [
      { id: 'coach-sam', services: ['pt-session', 'assessment', 'intro'],
        hours: { 'mon-fri': ['06:00-10:00', '17:00-21:00'], sat: ['08:00-12:00'] } },
      { id: 'coach-ana', services: ['pt-session', 'intro'],
        hours: { 'tue,thu': ['07:00-19:00'] }, breaks: { daily: ['12:00-13:00'] } },
    ],
  },

  tennis: {
    tz: 'America/New_York', step: 30, maxAdvance: 'P14D',
    services: { singles: { duration: 60 }, doubles: { duration: 90 } },
    resources: [
      { id: 'court-1', services: ['singles', 'doubles'], hours: { daily: ['07:00-22:00'] } },
      { id: 'court-2', services: ['singles', 'doubles'], hours: { daily: ['07:00-22:00'] }, blocked: [{ start: '2027-03-16T09:00', end: '2027-03-16T12:00' }] },
      { id: 'court-3', services: ['singles'], hours: { 'sat,sun': ['08:00-18:00'] } },
    ],
  },

  garage: {
    tz: 'Australia/Sydney', step: 30,
    services: { 'oil-change': { duration: 30 }, service: { duration: 120 }, tyres: { duration: 60 } },
    resources: [
      { id: 'bay-1', services: ['oil-change', 'service', 'tyres'], hours: { 'mon-fri': ['08:00-17:00'] }, breaks: { daily: ['12:30-13:00'] } },
      { id: 'bay-2', services: ['oil-change', 'tyres'], hours: { 'mon-sat': ['08:00-17:00'] } },
    ],
  },

  'meeting-rooms': {
    tz: 'America/Los_Angeles', step: 30,
    services: { '30-min': { duration: 30 }, '1-hour': { duration: 60 }, 'half-day': { duration: 240 } },
    resources: [
      { id: 'room-small', services: ['30-min', '1-hour'], hours: { 'mon-fri': ['08:00-18:00'] } },
      { id: 'room-board', services: ['30-min', '1-hour', 'half-day'], hours: { 'mon-fri': ['08:00-18:00'] } },
    ],
  },

  tutoring: {
    tz: 'Asia/Singapore', step: 15,
    services: { 'maths-45': { duration: 45 }, 'english-60': { duration: 60 }, trial: { duration: 15 } },
    resources: [
      { id: 'ms-tan', services: ['maths-45', 'trial'],
        hours: { 'mon-fri': ['15:00-20:00'], sat: ['09:00-17:00'] }, periods: [{ from: '2027-06-01', until: '2027-06-30', hours: { 'mon-sat': ['09:00-17:00'] }, label: 'School holidays' }] },
      { id: 'mr-lee', services: ['english-60', 'trial'],
        hours: { 'tue,thu,sat': ['16:00-21:00'] } },
    ],
  },
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const now = '2027-03-15T06:00Z'
  const tries = { clinic: 'full-checkup', gym: 'assessment', tennis: 'doubles', garage: 'service', 'meeting-rooms': 'half-day', tutoring: 'english-60' }
  for (const [name, config] of Object.entries(businesses)) {
    const team = createResourceEngine(config)
    const service = tries[name]
    const slots = team.slots(service, '2027-03-16', '2027-03-17', { now, as: 'epoch' })
    const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { timeZone: config.tz, hour: '2-digit', minute: '2-digit' })
    console.log(`${name.padEnd(13)} ${service.padEnd(12)} ${slots.length} starts: ${slots.slice(0, 4).map((s) => `${hhmm(s.start)}(${s.resources.join('+')})`).join(' ')} … ${hhmm(slots.at(-1).start)}`)
  }
}
