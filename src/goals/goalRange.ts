import type { Aggregation } from '../dashboard/periods'
import type { DateRange } from '../stats/delta'
import { daysBetween } from '../stats/subjects'
import type { Observation } from '../stats/subjects'
import { formatInTimezone } from '../time/time'

import { goalTargets } from './goals'
import type { Goal } from './goals'

/**
 * Goals on the Dashboard: goal lines and "in range on N of M days"
 * (docs/GOALS_PLAN.md). Pure functions. Points are not coloured by goal
 * (removed at the user's request, 2026-11-26).
 *
 * Documented convention:
 * - each target of a goal (success, and an outcome goal's process
 *   target) is one band on its own measure;
 * - a band's level is its target; for a total, it is the daily pace the
 *   total needs (target ÷ number of goal days, as in the data figure);
 * - for yes/no habits shown by week or month, the line is drawn at the
 *   goal's share of days (the shown value is the completion rate);
 * - a day is in range when "at least": value ≥ level, "at most":
 *   value ≤ level; days without data are never counted as 0.
 */

export interface GoalBand {
  /** Unique per target: the goal id and "success" or "progress". */
  id: string
  title: string
  /** First and last local day of the goal (inclusive). */
  start: string
  end: string
  atMost: boolean
  level: number
  /** days-* rules: the share of days (%). */
  share: number | null
  /** True when `level` is the daily pace of a total. */
  pace: boolean
}

/** Goal times are whole minutes: hides only floating-point noise. */
const EPSILON = 1e-9

export function goalPeriod(goal: Pick<Goal, 'startUtc' | 'endUtc' | 'timezone'>): { start: string; end: string } {
  return {
    start: formatInTimezone(goal.startUtc, goal.timezone, 'yyyy-MM-dd'),
    end: formatInTimezone(goal.endUtc, goal.timezone, 'yyyy-MM-dd'),
  }
}

/** The goal targets set on this measure. */
export function goalBands(goals: readonly Goal[], measureId: string): GoalBand[] {
  return goals.flatMap((goal) => goalTargets(goal)
    .filter(({ success }) => success.measure === measureId)
    .map(({ role, success }) => {
      const { start, end } = goalPeriod(goal)
      const { rule, target, share } = success
      const pace = rule.startsWith('total-')
      return {
        id: `${goal.id}:${role}`, title: goal.title, start, end, share, pace,
        atMost: rule.endsWith('at-most'),
        level: pace ? target / (daysBetween(start, end) + 1) : target,
      }
    }))
}

/** Every measure with at least one goal target. */
export function goalMeasureIds(goals: readonly Goal[]): string[] {
  return [...new Set(goals.flatMap((goal) => goalTargets(goal).map(({ success }) => success.measure)))]
}

/** The goals that cover at least one day of the shown dates. */
export function bandsIn(bands: readonly GoalBand[], range: DateRange): GoalBand[] {
  return bands.filter((band) => band.start <= range.end && band.end >= range.start)
}

/** The level a shown point is compared with. */
export function bandLevel(band: GoalBand, aggregation: Aggregation, binary: boolean): number {
  return binary && aggregation !== 'day' ? (band.share ?? 100) / 100 : band.level
}

function meets(value: number, level: number, atMost: boolean): boolean {
  return atMost ? value <= level + EPSILON : value >= level - EPSILON
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Days (or nights) with data in the shown dates and the goal, and how many are in range. */
export function bandDays(band: GoalBand, daily: readonly Observation[], range: DateRange): { inRange: number; total: number } {
  const values = daily
    .filter(({ date }) => date >= range.start && date <= range.end && date >= band.start && date <= band.end)
    .map(({ value }) => value)
    .filter(isNumber)
  return { inRange: values.filter((value) => meets(value, band.level, band.atMost)).length, total: values.length }
}

/** The level shared by every goal in the shown dates (totals excluded), else null: the sleep panels' target. */
export function soleLevel(bands: readonly GoalBand[], range: DateRange): number | null {
  const levels = new Set(bandsIn(bands, range).filter((band) => !band.pace).map((band) => band.level))
  return levels.size === 1 ? [...levels][0] : null
}
