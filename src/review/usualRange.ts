import type { DateRange } from '../stats/delta'
import type { Observation } from '../stats/subjects'
import { daysBetween } from '../stats/subjects'

/**
 * "Within / outside your usual range" on the review sheet (batch
 * 2026-12-07, phase 4). Descriptive only: it says whether this period
 * looks like a real shift compared with the usual day-to-day variation,
 * never why. Pure.
 *
 * Convention: an individuals chart (XmR, Shewhart/Wheeler):
 * - Baseline = the comparison period the sheet already uses (previous
 *   quarter, or the equal-length period before). Daily values are the
 *   measure's own series (habit "empty day counts as 0" rules included;
 *   clock times on the continuous after-midnight axis).
 * - Centre = mean of the baseline days with data.
 * - Moving range = |difference| between two CONSECUTIVE CALENDAR days that
 *   both have data (a missing day breaks the pair).
 * - Limits = centre ± 2.66 × mean moving range (2.66 = 3 / d2, d2 = 1.128
 *   for ranges of two values). Natural boundary: when the lower limit is
 *   below 0 but every baseline value is 0 or more, it is 0.
 * - Shift: 8 or more days with data in a row in the reviewed period on the
 *   same side of the centre. Days are taken in date order; a day without
 *   data neither breaks nor extends a run; a value exactly on the centre
 *   breaks it (fewer false signals). Days outside the limits are counted.
 * - Not enough data: fewer than 20 baseline days with data, fewer than 10
 *   moving ranges in the baseline, or fewer than 8 days with data in the
 *   period. Not applied to checkbox (done / not done) measures: binary
 *   data need another kind of chart.
 *
 * Known limit: values that depend on the day before (autocorrelation, e.g.
 * habits that come in streaks) make signals appear more often than they
 * should; the sheet says so.
 */

export const USUAL_RANGE_RULES = {
  minBaselineDays: 20,
  minMovingRanges: 10,
  minPeriodDays: 8,
  runLength: 8,
  /** 3 / d2 with d2 = 1.128 (moving ranges of two values). */
  factor: 2.66,
} as const

export type UsualRangeCheck =
  | {
      status: 'insufficient'
      baselineDays: number
      movingRanges: number
      periodDays: number
    }
  | {
      status: 'checked'
      centre: number
      lower: number
      upper: number
      meanMovingRange: number
      baselineDays: number
      movingRanges: number
      periodDays: number
      /** Longest run of days with data above / below the centre in the period. */
      longestAbove: number
      longestBelow: number
      /** Which side(s) had a run of `runLength` days or more. */
      shift: 'above' | 'below' | 'both' | null
      daysAbove: number
      daysBelow: number
    }

interface Point {
  date: string
  value: number
}

function pointsIn(daily: readonly Observation[], range: DateRange): Point[] {
  return daily
    .filter((o): o is Point => o.date >= range.start && o.date <= range.end && typeof o.value === 'number' && Number.isFinite(o.value))
    .map((o) => ({ date: o.date, value: o.value }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** |difference| of each pair of consecutive calendar days that both have data. */
export function movingRanges(points: readonly Point[]): number[] {
  const ranges: number[] = []
  for (let i = 1; i < points.length; i++) {
    if (daysBetween(points[i - 1].date, points[i].date) === 1) ranges.push(Math.abs(points[i].value - points[i - 1].value))
  }
  return ranges
}

/** Longest runs on each side of the centre (missing days skipped, centre breaks). */
export function longestRuns(values: readonly number[], centre: number): { above: number; below: number } {
  let above = 0
  let below = 0
  let side = 0
  let run = 0
  for (const value of values) {
    const current = value > centre ? 1 : value < centre ? -1 : 0
    run = current !== 0 && current === side ? run + 1 : current === 0 ? 0 : 1
    side = current
    if (side > 0) above = Math.max(above, run)
    if (side < 0) below = Math.max(below, run)
  }
  return { above, below }
}

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

export function usualRange(daily: readonly Observation[], baseline: DateRange, period: DateRange): UsualRangeCheck {
  const rules = USUAL_RANGE_RULES
  const base = pointsIn(daily, baseline)
  const current = pointsIn(daily, period)
  const ranges = movingRanges(base)

  if (base.length < rules.minBaselineDays || ranges.length < rules.minMovingRanges || current.length < rules.minPeriodDays) {
    return { status: 'insufficient', baselineDays: base.length, movingRanges: ranges.length, periodDays: current.length }
  }

  const centre = average(base.map((point) => point.value))
  const meanMovingRange = average(ranges)
  const upper = centre + rules.factor * meanMovingRange
  let lower = centre - rules.factor * meanMovingRange
  if (lower < 0 && base.every((point) => point.value >= 0)) lower = 0

  const values = current.map((point) => point.value)
  const runs = longestRuns(values, centre)
  const shiftAbove = runs.above >= rules.runLength
  const shiftBelow = runs.below >= rules.runLength

  return {
    status: 'checked',
    centre,
    lower,
    upper,
    meanMovingRange,
    baselineDays: base.length,
    movingRanges: ranges.length,
    periodDays: current.length,
    longestAbove: runs.above,
    longestBelow: runs.below,
    shift: shiftAbove && shiftBelow ? 'both' : shiftAbove ? 'above' : shiftBelow ? 'below' : null,
    daysAbove: values.filter((value) => value > upper).length,
    daysBelow: values.filter((value) => value < lower).length,
  }
}
