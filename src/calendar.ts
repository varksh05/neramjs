import { utcFromParts } from './zone.ts'

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
}

/**
 * Calendar date for a day number (days since 1970-01-01, proleptic Gregorian), with no Date allocation.
 * Howard Hinnant's civil_from_days. M is 0-11, dow 0 = Sunday.
 */
export function civilFromDays(n: number): { y: number; M: number; D: number; dow: number } {
  const z = n + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const D = doy - Math.floor((153 * mp + 2) / 5) + 1
  const M = mp < 10 ? mp + 2 : mp - 10
  return { y: yoe + era * 400 + (M <= 1 ? 1 : 0), M, D, dow: (((n % 7) + 7 + 4) % 7) }
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

export function daysInMonth(y: number, M: number): number {
  return M === 1 && isLeapYear(y) ? 29 : MONTH_DAYS[M]
}

export function daysInYear(y: number): number {
  return isLeapYear(y) ? 366 : 365
}

/** 1-based day of the year. */
export function dayOfYear(y: number, M: number, D: number): number {
  return Math.round((utcFromParts(y, M, D) - utcFromParts(y, 0, 1)) / 86400000) + 1
}

export function weekdayOf(y: number, M: number, D: number): number {
  return new Date(utcFromParts(y, M, D)).getUTCDay()
}

/**
 * Week number and week-year for any week rule.
 * ISO 8601 is { firstDay: 1, minimalDays: 4 }; US is { firstDay: 0, minimalDays: 1 }.
 */
export function weekOfYear(
  y: number,
  M: number,
  D: number,
  firstDay: number,
  minimalDays: number,
): { week: number; year: number } {
  const doy = dayOfYear(y, M, D)
  const idx = (weekdayOf(y, M, D) - firstDay + 7) % 7
  const weekStart = doy - idx
  const jan1Idx = (weekdayOf(y, 0, 1) - firstDay + 7) % 7
  const week1Start = 7 - jan1Idx >= minimalDays ? 1 - jan1Idx : 8 - jan1Idx

  if (weekStart < week1Start) return weekOfYear(y - 1, 11, 31, firstDay, minimalDays)

  const daysInNextYear = weekStart + 6 - daysInYear(y)
  if (daysInNextYear >= minimalDays) return { week: 1, year: y + 1 }

  return { week: Math.floor((weekStart - week1Start) / 7) + 1, year: y }
}

export function weeksInYear(y: number, firstDay: number, minimalDays: number): number {
  // The last week of the year is the week containing the last day that still belongs to it.
  for (let d = 31; d > 24; d--) {
    const w = weekOfYear(y, 11, d, firstDay, minimalDays)
    if (w.year === y) return w.week
  }
  return 52
}

/** The calendar date of a 1-based day of the year. Days past the end roll into the next year. */
export function fromDayOfYear(y: number, doy: number): { y: number; M: number; D: number } {
  const c = civilFromDays(Math.floor(utcFromParts(y, 0, 1) / 86400000) + doy - 1)
  return { y: c.y, M: c.M, D: c.D }
}

/**
 * The calendar date of a week date: week-year, week number and day index (0 = the rule's first day).
 * The inverse of weekOfYear().
 */
export function fromWeekDate(
  y: number,
  week: number,
  idx: number,
  firstDay: number,
  minimalDays: number,
): { y: number; M: number; D: number } {
  const jan1Idx = (weekdayOf(y, 0, 1) - firstDay + 7) % 7
  const week1Start = 7 - jan1Idx >= minimalDays ? 1 - jan1Idx : 8 - jan1Idx
  return fromDayOfYear(y, week1Start + (week - 1) * 7 + idx)
}
