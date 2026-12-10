// Turning the TZID of a calendar file into an IANA zone neramjs can use.
import { neram } from 'neramjs'

// Windows time-zone names (Outlook, Exchange) → IANA, from Unicode CLDR windowsZones.xml (territory 001).
const WINDOWS: Record<string, string> = {
  'Dateline Standard Time': 'Etc/GMT+12', 'UTC-11': 'Etc/GMT+11', 'Aleutian Standard Time': 'America/Adak',
  'Hawaiian Standard Time': 'Pacific/Honolulu', 'Marquesas Standard Time': 'Pacific/Marquesas',
  'Alaskan Standard Time': 'America/Anchorage', 'UTC-09': 'Etc/GMT+9', 'Pacific Standard Time (Mexico)': 'America/Tijuana',
  'UTC-08': 'Etc/GMT+8', 'Pacific Standard Time': 'America/Los_Angeles', 'US Mountain Standard Time': 'America/Phoenix',
  'Mountain Standard Time (Mexico)': 'America/Mazatlan', 'Mountain Standard Time': 'America/Denver',
  'Yukon Standard Time': 'America/Whitehorse', 'Central America Standard Time': 'America/Guatemala',
  'Central Standard Time': 'America/Chicago', 'Easter Island Standard Time': 'Pacific/Easter',
  'Central Standard Time (Mexico)': 'America/Mexico_City', 'Canada Central Standard Time': 'America/Regina',
  'SA Pacific Standard Time': 'America/Bogota', 'Eastern Standard Time (Mexico)': 'America/Cancun',
  'Eastern Standard Time': 'America/New_York', 'Haiti Standard Time': 'America/Port-au-Prince',
  'Cuba Standard Time': 'America/Havana', 'US Eastern Standard Time': 'America/Indianapolis',
  'Turks And Caicos Standard Time': 'America/Grand_Turk', 'Paraguay Standard Time': 'America/Asuncion',
  'Atlantic Standard Time': 'America/Halifax', 'Venezuela Standard Time': 'America/Caracas',
  'Central Brazilian Standard Time': 'America/Cuiaba', 'SA Western Standard Time': 'America/La_Paz',
  'Pacific SA Standard Time': 'America/Santiago', 'Newfoundland Standard Time': 'America/St_Johns',
  'Tocantins Standard Time': 'America/Araguaina', 'E. South America Standard Time': 'America/Sao_Paulo',
  'SA Eastern Standard Time': 'America/Cayenne', 'Argentina Standard Time': 'America/Buenos_Aires',
  'Greenland Standard Time': 'America/Godthab', 'Montevideo Standard Time': 'America/Montevideo',
  'Magallanes Standard Time': 'America/Punta_Arenas', 'Saint Pierre Standard Time': 'America/Miquelon',
  'Bahia Standard Time': 'America/Bahia', 'UTC-02': 'Etc/GMT+2', 'Mid-Atlantic Standard Time': 'Etc/GMT+2',
  'Azores Standard Time': 'Atlantic/Azores', 'Cape Verde Standard Time': 'Atlantic/Cape_Verde',
  'UTC': 'Etc/UTC', 'Coordinated Universal Time': 'Etc/UTC', 'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik', 'Sao Tome Standard Time': 'Africa/Sao_Tome',
  'Morocco Standard Time': 'Africa/Casablanca', 'W. Europe Standard Time': 'Europe/Berlin',
  'Central Europe Standard Time': 'Europe/Budapest', 'Romance Standard Time': 'Europe/Paris',
  'Central European Standard Time': 'Europe/Warsaw', 'W. Central Africa Standard Time': 'Africa/Lagos',
  'Jordan Standard Time': 'Asia/Amman', 'GTB Standard Time': 'Europe/Bucharest', 'Middle East Standard Time': 'Asia/Beirut',
  'Egypt Standard Time': 'Africa/Cairo', 'E. Europe Standard Time': 'Europe/Chisinau', 'Syria Standard Time': 'Asia/Damascus',
  'West Bank Standard Time': 'Asia/Hebron', 'South Africa Standard Time': 'Africa/Johannesburg',
  'FLE Standard Time': 'Europe/Kiev', 'Israel Standard Time': 'Asia/Jerusalem', 'South Sudan Standard Time': 'Africa/Juba',
  'Kaliningrad Standard Time': 'Europe/Kaliningrad', 'Sudan Standard Time': 'Africa/Khartoum',
  'Libya Standard Time': 'Africa/Tripoli', 'Namibia Standard Time': 'Africa/Windhoek', 'Arabic Standard Time': 'Asia/Baghdad',
  'Turkey Standard Time': 'Europe/Istanbul', 'Arab Standard Time': 'Asia/Riyadh', 'Belarus Standard Time': 'Europe/Minsk',
  'Russian Standard Time': 'Europe/Moscow', 'E. Africa Standard Time': 'Africa/Nairobi', 'Volgograd Standard Time': 'Europe/Volgograd',
  'Iran Standard Time': 'Asia/Tehran', 'Arabian Standard Time': 'Asia/Dubai', 'Astrakhan Standard Time': 'Europe/Astrakhan',
  'Azerbaijan Standard Time': 'Asia/Baku', 'Russia Time Zone 3': 'Europe/Samara', 'Mauritius Standard Time': 'Indian/Mauritius',
  'Saratov Standard Time': 'Europe/Saratov', 'Georgian Standard Time': 'Asia/Tbilisi', 'Caucasus Standard Time': 'Asia/Yerevan',
  'Afghanistan Standard Time': 'Asia/Kabul', 'West Asia Standard Time': 'Asia/Tashkent', 'Qyzylorda Standard Time': 'Asia/Qyzylorda',
  'Ekaterinburg Standard Time': 'Asia/Yekaterinburg', 'Pakistan Standard Time': 'Asia/Karachi',
  'India Standard Time': 'Asia/Kolkata', 'Sri Lanka Standard Time': 'Asia/Colombo', 'Nepal Standard Time': 'Asia/Kathmandu',
  'Central Asia Standard Time': 'Asia/Bishkek', 'Bangladesh Standard Time': 'Asia/Dhaka', 'Omsk Standard Time': 'Asia/Omsk',
  'Myanmar Standard Time': 'Asia/Rangoon', 'SE Asia Standard Time': 'Asia/Bangkok', 'Altai Standard Time': 'Asia/Barnaul',
  'W. Mongolia Standard Time': 'Asia/Hovd', 'North Asia Standard Time': 'Asia/Krasnoyarsk',
  'N. Central Asia Standard Time': 'Asia/Novosibirsk', 'Tomsk Standard Time': 'Asia/Tomsk',
  'China Standard Time': 'Asia/Shanghai', 'North Asia East Standard Time': 'Asia/Irkutsk',
  'Singapore Standard Time': 'Asia/Singapore', 'W. Australia Standard Time': 'Australia/Perth',
  'Taipei Standard Time': 'Asia/Taipei', 'Ulaanbaatar Standard Time': 'Asia/Ulaanbaatar',
  'Aus Central W. Standard Time': 'Australia/Eucla', 'Transbaikal Standard Time': 'Asia/Chita',
  'Tokyo Standard Time': 'Asia/Tokyo', 'North Korea Standard Time': 'Asia/Pyongyang', 'Korea Standard Time': 'Asia/Seoul',
  'Yakutsk Standard Time': 'Asia/Yakutsk', 'Cen. Australia Standard Time': 'Australia/Adelaide',
  'AUS Central Standard Time': 'Australia/Darwin', 'E. Australia Standard Time': 'Australia/Brisbane',
  'AUS Eastern Standard Time': 'Australia/Sydney', 'West Pacific Standard Time': 'Pacific/Port_Moresby',
  'Tasmania Standard Time': 'Australia/Hobart', 'Vladivostok Standard Time': 'Asia/Vladivostok',
  'Lord Howe Standard Time': 'Australia/Lord_Howe', 'Bougainville Standard Time': 'Pacific/Bougainville',
  'Russia Time Zone 10': 'Asia/Srednekolymsk', 'Magadan Standard Time': 'Asia/Magadan', 'Norfolk Standard Time': 'Pacific/Norfolk',
  'Sakhalin Standard Time': 'Asia/Sakhalin', 'Central Pacific Standard Time': 'Pacific/Guadalcanal',
  'Russia Time Zone 11': 'Asia/Kamchatka', 'New Zealand Standard Time': 'Pacific/Auckland', 'UTC+12': 'Etc/GMT-12',
  'Fiji Standard Time': 'Pacific/Fiji', 'Chatham Islands Standard Time': 'Pacific/Chatham', 'UTC+13': 'Etc/GMT-13',
  'Tonga Standard Time': 'Pacific/Tongatapu', 'Samoa Standard Time': 'Pacific/Apia', 'Line Islands Standard Time': 'Pacific/Kiritimati',
}
const WINDOWS_LOWER = new Map(Object.entries(WINDOWS).map(([k, v]) => [k.toLowerCase(), v]))

/** A VTIMEZONE block, reduced to what is needed to recognise its zone. */
export interface VTimezoneInfo {
  standard?: number // minutes east of UTC
  daylight?: number
  daylightMonth?: number // 1-12, when daylight saving starts
}

const canonical = (zone: string): string | undefined => {
  try {
    return neram(0, { zone }).timezone()
  } catch {
    return undefined
  }
}

const offsetAt = (ms: number, zone: string): number => neram(ms, { zone }).utcOffset()

let allZones: string[] | undefined
const zoneList = (): string[] => {
  if (!allZones) {
    const sv = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
    allZones = sv ? sv('timeZone') : []
  }
  return allZones
}

// The IANA zone whose offsets in `year` match a VTIMEZONE's, preferring one whose city is named in the TZID.
function fromOffsets(tzid: string, vt: VTimezoneInfo, year: number): string | undefined {
  const std = vt.standard
  if (std === undefined) return undefined
  const dst = vt.daylight
  const jan = Date.UTC(year, 0, 15)
  const jul = Date.UTC(year, 6, 15)
  const want = dst === undefined || dst === std ? [std, std] : [Math.min(std, dst), Math.max(std, dst)]
  const text = tzid.toLowerCase()
  const matches: string[] = []
  for (const z of zoneList()) {
    const got = [offsetAt(jan, z), offsetAt(jul, z)].sort((a, b) => a - b)
    if (got[0] !== want[0] || got[1] !== want[1]) continue
    if (vt.daylightMonth !== undefined && dst !== undefined && dst !== std) {
      const m = vt.daylightMonth - 1
      if (offsetAt(Date.UTC(year, m, 1), z) === dst || offsetAt(Date.UTC(year, m + 1, 1) - 1, z) !== dst) continue
    }
    const city = z.slice(z.lastIndexOf('/') + 1).replace(/_/g, ' ').toLowerCase()
    if (text.includes(city)) return z
    matches.push(z)
  }
  return matches[0]
}

const fixed = (minutes: number): string => {
  const s = minutes < 0 ? '-' : '+'
  const a = Math.abs(minutes)
  return `${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`
}

/**
 * The IANA zone for a TZID: an IANA name or alias, a name with a vendor prefix ("/mozilla.org/…/Europe/Berlin"),
 * a Windows name ("W. Europe Standard Time"), or, failing those, the zone whose offsets match the file's VTIMEZONE.
 * Returns undefined when nothing fits.
 */
export function resolveTzid(tzid: string, vt?: VTimezoneInfo, year = 2026): { zone: string; guessed: boolean } | undefined {
  const id = tzid.trim().replace(/^"|"$/g, '')
  const direct = canonical(id)
  if (direct) return { zone: direct, guessed: false }
  const tail = /([A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+)$/.exec(id)
  if (tail) {
    // Try the shortest tail that is a zone: "/freeassociation.sourceforge.net/Tzfile/Europe/London".
    const parts = tail[1].split('/')
    for (let i = 0; i < parts.length - 1; i++) {
      const z = canonical(parts.slice(i).join('/'))
      if (z) return { zone: z, guessed: false }
    }
  }
  const win = WINDOWS_LOWER.get(id.toLowerCase())
  if (win) return { zone: canonical(win) ?? win, guessed: false }
  if (vt) {
    const z = fromOffsets(id, vt, year)
    if (z) return { zone: z, guessed: true }
  }
  const utc = /^\(?(?:UTC|GMT)\s*([+-])(\d{1,2})(?::?(\d{2}))?\)?/i.exec(id)
  if (utc) return { zone: fixed((utc[1] === '-' ? -1 : 1) * (Number(utc[2]) * 60 + Number(utc[3] ?? 0))), guessed: true }
  if (vt?.standard !== undefined && vt.daylight === undefined) return { zone: fixed(vt.standard), guessed: true }
  return undefined
}

/** "+0530" or "-0800" (TZOFFSETTO) → minutes. */
export function parseOffset(v: string): number | undefined {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(v.trim())
  if (!m) return undefined
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}
