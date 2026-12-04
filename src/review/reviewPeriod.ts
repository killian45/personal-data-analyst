import { previousPeriod } from '../stats/delta'
import type { DateRange } from '../stats/delta'
import { addDays } from '../stats/subjects'

/**
 * Periods of the review sheet (Phase 3, spec "Review sheet", 2026-12-04).
 * Pure functions on local dates "YYYY-MM-DD" (calendar arithmetic only, so
 * clock changes never shift a day).
 *
 * - Quarters are calendar quarters: Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec.
 * - Comparison: a calendar quarter is compared with the quarter before
 *   (user decision 2026-12-04, choice A; averages are per day, so the
 *   1–2 day length difference does not matter); any other range with the
 *   period of equal length just before (§8.4, as on the Dashboard).
 * - One year earlier: the same calendar dates a year before; 29 February
 *   becomes 28 February.
 */

function quarterStart(year: number, quarter: number): string {
  return `${year}-${String(quarter * 3 + 1).padStart(2, '0')}-01`
}

/** The calendar quarter starting on `start` (inclusive dates). */
function quarterFrom(start: string): DateRange {
  const year = Number(start.slice(0, 4))
  const quarter = (Number(start.slice(5, 7)) - 1) / 3
  const next = quarter === 3 ? quarterStart(year + 1, 0) : quarterStart(year, quarter + 1)
  return { start, end: addDays(next, -1) }
}

/** The quarter containing `date`. */
export function quarterOf(date: string): DateRange {
  const quarter = Math.floor((Number(date.slice(5, 7)) - 1) / 3)
  return quarterFrom(quarterStart(Number(date.slice(0, 4)), quarter))
}

/** The last quarter that has fully ended before `today`. */
export function lastFullQuarter(today: string): DateRange {
  return quarterOf(addDays(quarterOf(today).start, -1))
}

/** Whether the range is exactly one calendar quarter. */
export function isCalendarQuarter(range: DateRange): boolean {
  const quarter = quarterOf(range.start)
  return quarter.start === range.start && quarter.end === range.end
}

/** The period the review compares with. */
export function comparisonPeriod(range: DateRange): DateRange {
  return isCalendarQuarter(range) ? quarterOf(addDays(range.start, -1)) : previousPeriod(range)
}

function yearBefore(date: string): string {
  const year = Number(date.slice(0, 4)) - 1
  const rest = date.slice(5)
  if (rest === '02-29') return `${year}-02-28`
  return `${String(year).padStart(4, '0')}-${rest}`
}

/** The same dates one year earlier. */
export function yearEarlierPeriod(range: DateRange): DateRange {
  return { start: yearBefore(range.start), end: yearBefore(range.end) }
}
