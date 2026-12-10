import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { neram } from 'neramjs'
import { rrule } from '@neramjs/recur'
const { parseICS, toICS, expand, occurrences, resolveZone } = await import(process.env.ICAL_DIST ? '../dist/index.js' : '../src/index.ts')

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}.ics`, import.meta.url), 'utf8')
const list = (occ) => occ.map((o) => `${o.start.format('MM-DD HH:mm')} ${o.event.summary}`)
const NOW = '2026-12-10T00:00:00Z'

test('Google Calendar: repeating event with EXDATE, a moved and a cancelled occurrence', () => {
  const cal = parseICS(fixture('google'))
  assert.deepEqual(cal.warnings, [])
  assert.deepEqual([cal.name, cal.description, cal.zone, cal.method, cal.version], ['Team', 'Team calendar, shared', 'Asia/Kolkata', 'PUBLISH', '2.0'])
  const standup = cal.events.find((e) => e.uid === 'standup-1@google.com')
  assert.equal(standup.zone, 'America/New_York')
  assert.equal(standup.start.format('YYYY-MM-DD HH:mm Z'), '2026-12-07 09:00 -05:00')
  assert.equal(standup.description, 'Daily standup.\nJoin: https://meet.example.com/abc-defg-hij')
  assert.equal(standup.sequence, 2)
  assert.deepEqual(standup.organizer, { email: 'priya@example.com', name: 'Priya Raman' })
  assert.deepEqual(standup.attendees[1], { email: 'sam@example.com', name: 'sam@example.com', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true })
  assert.equal(standup.exceptions.length, 2)
  // The move is a recur override, not an EXDATE + RDATE pair.
  const json = standup.rrule.toJSON()
  assert.deepEqual(json.overrides, [{ original: '2026-12-14T09:00:00-05:00[America/New_York]', start: '2026-12-14T11:00:00-05:00[America/New_York]', duration: 'PT30M' }])
  assert.deepEqual(json.exdate, ['2026-12-09T09:00:00-05:00[America/New_York]', '2026-12-16T09:00:00-05:00[America/New_York]'])
  assert.deepEqual(list(occurrences(standup, '2026-12-07', '2026-12-19')), [
    '12-07 09:00 Standup', '12-11 09:00 Standup', '12-14 11:00 Standup (moved)', '12-18 09:00 Standup',
  ])
  const moved = occurrences(standup, '2026-12-14', '2026-12-15')[0]
  assert.equal(moved.recurrenceId.format('HH:mm'), '09:00')
  assert.equal(moved.event.description, 'Moved for the all-hands.')
})

test('Google Calendar: all-day events, escaped text, UTC times, unknown properties kept', () => {
  const cal = parseICS(fixture('google'))
  const off = cal.events.find((e) => e.uid === 'holiday-xmas@google.com')
  assert.equal(off.allDay, true)
  assert.equal(off.zone, 'Asia/Kolkata') // X-WR-TIMEZONE
  assert.equal(off.start.format('YYYY-MM-DD'), '2026-12-25')
  assert.equal(off.end.format('YYYY-MM-DD'), '2026-12-27')
  assert.equal(off.transparency, 'TRANSPARENT')
  assert.deepEqual(off.properties, [{ name: 'CLASS', params: {}, value: 'PUBLIC' }])
  const review = cal.events.find((e) => e.uid === 'review@google.com')
  assert.deepEqual([review.summary, review.location, review.zone], ['Design review, round 2', 'Room 4; 2nd floor', 'UTC'])
  assert.equal(parseICS(fixture('google'), { zone: 'Europe/Paris' }).events[1].zone, 'Europe/Paris')
})

test('Outlook: Windows zone names, quoted TZIDs, a custom VTIMEZONE matched by its offsets', () => {
  const cal = parseICS(fixture('outlook'))
  const [planning, oneOnOne, seattle] = cal.events
  assert.equal(planning.zone, 'Europe/Berlin')
  assert.equal(planning.start.toISOString(), '2026-12-15T13:00:00.000Z')
  assert.equal(planning.summary, 'Quarterly planning')
  assert.equal(planning.description, 'Quarterly planning with the Berlin and Pune teams.\n')
  assert.ok(planning.properties.some((p) => p.name === 'X-MICROSOFT-CDO-BUSYSTATUS' && p.value === 'BUSY'))
  assert.equal(oneOnOne.zone, 'Asia/Kolkata')
  assert.deepEqual(list(expand([oneOnOne], '2026-12-01', '2027-02-01')), ['12-11 10:00 1:1', '12-18 10:00 1:1', '12-25 10:00 1:1', '01-01 10:00 1:1'])
  assert.equal(seattle.start.utcOffset(), -480) // a Pacific zone, from the offsets and the March start of DST
  assert.equal(neram.tz('2027-07-01 09:00', seattle.zone).utcOffset(), -420)
  assert.equal(cal.warnings.length, 2)
  assert.match(cal.warnings[0], /Customized Time Zone/)
  assert.match(cal.warnings[1], /VTODO/)
})

test('Apple Calendar: floating times, yearly all-day events, a start in the DST gap, emoji', () => {
  const cal = parseICS(fixture('apple'))
  assert.deepEqual(cal.warnings, [])
  const [train, birthday, yoga] = cal.events
  assert.equal(train.start.format('HH:mm Z'), '00:30 +00:00')
  assert.equal(train.end.format('HH:mm Z'), '02:30 +01:00') // 01:30 doesn't exist on 28 March 2027 in London
  assert.equal(train.location, 'Kings Cross\nLondon N1C, UK')
  assert.equal(birthday.summary, 'Meena’s birthday 🎂')
  assert.deepEqual(birthday.categories, ['Family', 'Birthdays'])
  assert.deepEqual(occurrences(birthday, '2027-01-01', '2029-01-01').map((o) => o.start.format('YYYY-MM-DD')), ['2027-02-28', '2028-02-28'])
  assert.equal(yoga.floating, true)
  assert.equal(yoga.zone, 'Europe/London')
  assert.deepEqual(list(occurrences(yoga, '2026-12-01', '2027-06-01')), ['12-12 07:00 Yoga', '12-19 07:00 Yoga', '12-26 07:00 Yoga', '01-02 07:00 Yoga'])
})

test('expand: every event in start order, overlapping the range', () => {
  const cal = parseICS(fixture('google'))
  assert.deepEqual(list(expand(cal, '2026-12-24', '2026-12-29')), ['12-25 00:00 Office closed', '12-25 09:00 Standup', '12-28 09:00 Standup'])
  // An all-day event that started before the range is still in it.
  assert.deepEqual(list(expand(cal, '2026-12-26T12:00', '2026-12-26T13:00')), ['12-25 00:00 Office closed'])
  assert.throws(() => expand(cal, 'nope', '2027-01-01'), RangeError)
})

test('round trip: toICS(parseICS(x)) reads back to the same events and occurrences', () => {
  for (const name of ['google', 'outlook', 'apple']) {
    const a = parseICS(fixture(name))
    const text = toICS(a, { now: NOW })
    const b = parseICS(text)
    assert.deepEqual(b.warnings.filter((w) => !/VTODO|Customized/.test(w)), [], name)
    assert.deepEqual(list(expand(b, '2026-12-01', '2027-04-01')), list(expand(a, '2026-12-01', '2027-04-01')), name)
    assert.deepEqual(b.events.map((e) => [e.uid, e.zone, e.allDay, e.floating, e.summary, e.description, e.location]), a.events.map((e) => [e.uid, e.zone, e.allDay, e.floating, e.summary, e.description, e.location]), name)
    assert.deepEqual(b.events.map((e) => e.properties), a.events.map((e) => e.properties), name)
  }
})

test('toICS: CRLF, folding at 75 octets without splitting characters, escaping', () => {
  const summary = 'நேரம் '.repeat(12) + 'a, b; c\\ d\ne'
  const text = toICS([{ uid: 'u1', summary, start: '2026-12-10 09:00', zone: 'Asia/Kolkata', duration: { minutes: 45 } }], { now: NOW, name: 'Work' })
  assert.ok(text.endsWith('END:VCALENDAR\r\n'))
  assert.ok(!/[^\r]\n/.test(text))
  for (const line of text.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line)
  assert.match(text, /\r\nDTSTART;TZID=Asia\/Kolkata:20261210T090000\r\n/)
  assert.match(text, /\r\nDTEND;TZID=Asia\/Kolkata:20261210T094500\r\n/)
  assert.match(text, /\r\nDTSTAMP:20261210T000000Z\r\n/)
  assert.match(text, /\r\nX-WR-CALNAME:Work\r\n/)
  assert.equal(parseICS(text).events[0].summary, summary)
})

test('toICS: all-day, UTC, floating and fixed-offset times', () => {
  const text = toICS([
    { uid: 'a', summary: 'Holiday', start: '2026-12-25', allDay: true, zone: 'UTC' },
    { uid: 'b', summary: 'Call', start: neram.utc('2026-12-10 10:00'), end: neram.utc('2026-12-10 11:00') },
    { uid: 'c', summary: 'Wake up', start: '2026-12-11 06:00', floating: true, zone: 'UTC' },
    { uid: 'd', summary: 'Fixed', start: '2026-12-11 06:00', zone: '+05:30' },
  ], { now: NOW })
  assert.match(text, /DTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261226/)
  assert.match(text, /DTSTART:20261210T100000Z\r\nDTEND:20261210T110000Z/)
  assert.match(text, /DTSTART:20261211T060000\r\n/)
  assert.match(text, /DTSTART:20261211T003000Z\r\n/)
  const back = parseICS(text, { zone: 'Asia/Tokyo' })
  assert.deepEqual(back.events.map((e) => [e.allDay, e.floating, e.zone]), [[true, false, 'Asia/Tokyo'], [false, false, 'UTC'], [false, true, 'Asia/Tokyo'], [false, false, 'UTC']])
})

test('toICS: rules as text, options or RRule; overrides become RECURRENCE-ID events', () => {
  const rule = rrule({
    freq: 'daily', count: 5, dtstart: '2026-12-07 09:00', tz: 'Europe/Paris',
    exdate: ['2026-12-08 09:00'], overrides: [{ original: '2026-12-09 09:00', start: '2026-12-09 15:00', duration: { hours: 2 } }],
  })
  const text = toICS([
    { uid: 'r1', summary: 'Daily', start: rule.dtstart, duration: 'PT1H', rrule: rule },
    { uid: 'r2', summary: 'Text', start: '2026-12-07 09:00', zone: 'Asia/Kolkata', duration: 'PT30M', rrule: 'FREQ=WEEKLY;COUNT=2' },
    { uid: 'r3', summary: 'Options', start: '2026-12-07', allDay: true, zone: 'UTC', rrule: { freq: 'monthly', count: 2, dtstart: '2026-12-07', tz: 'UTC', allDay: true } },
  ], { now: NOW })
  assert.match(text, /RRULE:FREQ=DAILY;COUNT=5\r\nEXDATE;TZID=Europe\/Paris:20261208T090000\r\n/)
  assert.match(text, /RECURRENCE-ID;TZID=Europe\/Paris:20261209T090000/)
  assert.ok(!/EXDATE[^\r]*20261209/.test(text))
  const cal = parseICS(text)
  assert.deepEqual(cal.warnings, [])
  assert.deepEqual(occurrences(cal.events[0], '2026-12-01', '2027-01-01').map((o) => `${o.start.format('DD HH:mm')}-${o.end.format('HH:mm')}`), ['07 09:00-10:00', '09 15:00-17:00', '10 09:00-10:00', '11 09:00-10:00'])
  assert.equal(occurrences(cal.events[1], '2026-12-01', '2027-01-01').length, 2)
  assert.deepEqual(occurrences(cal.events[2], '2026-12-01', '2027-03-01').map((o) => o.start.format('YYYY-MM-DD')), ['2026-12-07', '2027-01-07'])
})

test('toICS: VTIMEZONE blocks as yearly rules, or as each change for zones without a pattern', () => {
  const text = toICS([
    { uid: 'a', start: '2026-12-10 09:00', zone: 'America/New_York' },
    { uid: 'b', start: '2026-12-10 09:00', zone: 'Asia/Kolkata' },
    { uid: 'c', start: '2026-12-10 09:00', zone: 'Australia/Lord_Howe' },
  ], { now: NOW, vtimezone: true })
  const block = (zone) => text.slice(text.indexOf(`TZID:${zone}`), text.indexOf('END:VTIMEZONE', text.indexOf(`TZID:${zone}`)))
  assert.match(block('America/New_York'), /BEGIN:DAYLIGHT\r\nDTSTART:20260308T020000\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nTZNAME:EDT\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU/)
  assert.match(block('America/New_York'), /RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU/)
  assert.match(block('Asia/Kolkata'), /BEGIN:STANDARD\r\nDTSTART:19700101T000000\r\nTZOFFSETFROM:\+0530\r\nTZOFFSETTO:\+0530/)
  assert.match(block('Australia/Lord_Howe'), /TZOFFSETFROM:\+1100\r\nTZOFFSETTO:\+1030/)
  // Every zone used, once, before the events.
  assert.equal(text.match(/BEGIN:VTIMEZONE/g).length, 3)
  assert.ok(text.indexOf('END:VTIMEZONE') < text.indexOf('BEGIN:VEVENT'))
  // A file with only VTIMEZONE offsets (no IANA name) reads back with the same times.
  const renamed = text.replaceAll('America/New_York', 'Eastern')
  const back = parseICS(renamed)
  assert.equal(back.events[0].start.toISOString(), '2026-12-10T14:00:00.000Z')
})

test('resolveZone: IANA names, aliases, vendor prefixes and Windows names', () => {
  assert.equal(resolveZone('Asia/Calcutta'), 'Asia/Kolkata')
  assert.equal(resolveZone('/mozilla.org/20050126_1/Europe/Berlin'), 'Europe/Berlin')
  assert.equal(resolveZone('/freeassociation.sourceforge.net/Tzfile/America/Argentina/Buenos_Aires'), 'America/Argentina/Buenos_Aires')
  assert.equal(resolveZone('Pacific Standard Time'), 'America/Los_Angeles')
  assert.equal(resolveZone('india standard time'), 'Asia/Kolkata')
  assert.equal(resolveZone('"Romance Standard Time"'), 'Europe/Paris')
  assert.equal(resolveZone('(UTC+05:30) Chennai, Kolkata, Mumbai, New Delhi'), '+05:30')
  assert.equal(resolveZone('Nowhere Standard Time'), undefined)
})

test('bad input: warnings instead of exceptions', () => {
  const text = [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:no-start', 'SUMMARY:Broken', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20261210T090000Z', 'DTEND:20261210T080000Z', 'SUMMARY:Backwards', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:bad-rule', 'DTSTART:20261210T090000Z', 'RRULE:FREQ=SOMETIMES', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:bad-zone', 'DTSTART;TZID=Mars/Olympus:20261210T090000', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:orphan', 'RECURRENCE-ID:20261210T090000Z', 'DTSTART:20261210T100000Z', 'END:VEVENT',
    'this line is junk',
    'END:VCALENDAR',
  ].join('\n') // LF only, as some exporters write
  const cal = parseICS(text, { zone: 'UTC' })
  assert.deepEqual(cal.events.map((e) => e.uid.replace(/^neramjs-\d+-/, 'gen-')), ['gen-1', 'bad-rule', 'bad-zone', 'orphan'])
  assert.equal(cal.events[0].end.valueOf(), cal.events[0].start.valueOf())
  assert.equal(cal.events[1].rrule, undefined)
  assert.equal(cal.events[2].zone, 'UTC')
  assert.equal(cal.warnings.length, 7)
  assert.deepEqual(parseICS('').warnings, ['no VCALENDAR found'])
  assert.throws(() => parseICS(null), TypeError)
  assert.throws(() => toICS([{ start: 'nope' }]), RangeError)
})

test('folded lines, parameters with quotes and colons, and repeated EXDATE lines', () => {
  const text = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:fold',
    'DTSTART;TZID=Europe/Paris:20261207T090000',
    'DTEND;TZID=Europe/Paris:20261207T100000',
    'RRULE:FREQ=DAILY;COUN',
    ' T=5',
    'EXDATE;TZID=Europe/Paris:20261208T090000',
    'EXDATE;TZID=Europe/Paris:20261209T090000,20261210T090000',
    'ORGANIZER;CN="Doe, Jane: PM":mailto:jane@example.com',
    'SUMMARY:A long',
    '\t summary',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const [e] = parseICS(text).events
  assert.equal(e.summary, 'A long summary')
  assert.equal(e.organizer.name, 'Doe, Jane: PM')
  assert.deepEqual(occurrences(e, '2026-12-01', '2027-01-01').map((o) => o.start.format('DD')), ['07', '11'])
})
