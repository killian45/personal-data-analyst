import type { Measure } from '../analysis/measures'
import { LABEL_MEASURE_PREFIX } from '../analysis/measures'
import { entryDate } from '../dashboard/observations'
import { inRange } from '../dashboard/periods'
import type { Entry, Habit } from '../database/types'
import { measureSubject } from '../goals/goalFormat'
import { goalPeriod } from '../goals/goalRange'
import { goalProgress } from '../goals/goals'
import type { Goal, GoalProgress } from '../goals/goals'
import type { DisplayTimezone } from '../settings/displayTimezone'
import { deltaVersusPrevious } from '../stats/delta'
import type { DateRange } from '../stats/delta'
import { cleanValues, mean, MIN_OBSERVATIONS } from '../stats/descriptive'
import { daysBetween } from '../stats/subjects'

import { comparisonPeriod, yearEarlierPeriod } from './reviewPeriod'
import { countFilled } from '../habits/emptyDays'
import { usualRange } from './usualRange'
import type { UsualRangeCheck } from './usualRange'

/**
 * The figures of the review sheet (Phase 3, spec "Review sheet",
 * 2026-12-04). Pure: the screen, the print and the Markdown file are all
 * written from this one result, so they show the same figures.
 *
 * - A measure's value for a period is the mean of its daily values (one
 *   per day, or per night for sleep) in that period, as on the Dashboard;
 *   days without a value are skipped, never counted as zero. For checkbox
 *   habits (1 = done, 0 = not done) the mean is the share of days done.
 * - Fewer than 5 days with data (MIN_OBSERVATIONS): no value and no
 *   change, "not enough data" instead.
 * - Changes come from deltaVersusPrevious (percent only for ratio-scale
 *   measures, never for clock times).
 * - "One year earlier" is left out when that period has no data at all.
 */

export interface PeriodFigure {
  range: DateRange
  days: number
  daysWithData: number
  /** Of daysWithData: days without an entry counted as 0 (habit rule). */
  filledDays: number
  /** Checkbox habits: days marked done (null for other kinds). */
  daysDone: number | null
  /** Mean of the daily values; null with fewer than 5 days with data. */
  value: number | null
}

export interface ComparisonFigure extends PeriodFigure {
  /** Either period has fewer than 5 days with data: no change shown. */
  insufficient: boolean
  /** This period's value minus the other one's, in the measure's unit. */
  absolute: number | null
  percent: number | null
}

export interface MeasureLine {
  measure: Pick<Measure, 'id' | 'label' | 'group' | 'kind' | 'unit' | 'per'>
  current: PeriodFigure
  previous: ComparisonFigure
  /** null when the same dates one year earlier have no data. */
  yearEarlier: ComparisonFigure | null
  /**
   * Usual-range check against the comparison period (src/review/usualRange.ts);
   * null for checkbox measures (not applied to done / not done data).
   */
  usualRange: UsualRangeCheck | null
}

export interface GoalLine {
  goal: Pick<Goal, 'id' | 'title' | 'success'>
  period: DateRange
  /** The measure the goal's target is about (null if it no longer exists). */
  measure: Pick<Measure, 'id' | 'label' | 'kind' | 'unit'> | null
  progress: GoalProgress | null
}

export interface HabitComments {
  habitName: string
  comments: { date: string; text: string }[]
}

export interface ReviewSheet {
  range: DateRange
  days: number
  previousRange: DateRange
  yearRange: DateRange
  measures: MeasureLine[]
  goals: GoalLine[]
  /** Only when the user chose to add comments. */
  comments: HabitComments[] | null
}

export interface ReviewInput {
  range: DateRange
  today: string
  measures: readonly Measure[]
  /** Measures the goals refer to (may include some not in `measures`). */
  goalMeasures: readonly Measure[]
  goals: readonly Goal[]
  habits: readonly Habit[]
  entries: readonly Entry[]
  displayTimezone: DisplayTimezone
  measureIds: readonly string[]
  goalIds: readonly string[]
  includeComments: boolean
}

function figure(measure: Measure, range: DateRange): PeriodFigure & { values: (number | null)[] } {
  const observations = inRange(measure.daily, range)
  const values = observations.map((observation) => observation.value)
  const valid = cleanValues(values).values
  return {
    range,
    days: daysBetween(range.start, range.end) + 1,
    daysWithData: valid.length,
    filledDays: countFilled(observations),
    daysDone: measure.kind === 'binary' ? valid.filter((value) => value === 1).length : null,
    value: valid.length >= MIN_OBSERVATIONS ? mean(valid) : null,
    values,
  }
}

function compare(measure: Measure, current: (number | null)[], range: DateRange): ComparisonFigure {
  const { values, ...other } = figure(measure, range)
  const delta = deltaVersusPrevious(measureSubject(measure), current, values)
  return { ...other, insufficient: delta.insufficient, absolute: delta.absolute, percent: delta.percent }
}

/** The habit id a measure comes from ("habit:<id>" or a label of it), or null. */
function habitIdOf(measureId: string): string | null {
  if (measureId.startsWith('habit:')) return measureId.slice('habit:'.length)
  if (measureId.startsWith(LABEL_MEASURE_PREFIX)) return measureId.slice(LABEL_MEASURE_PREFIX.length).split(':')[0] || null
  return null
}

export function buildReviewSheet(input: ReviewInput): ReviewSheet {
  const { range } = input
  const previousRange = comparisonPeriod(range)
  const yearRange = yearEarlierPeriod(range)
  const ticked = new Set(input.measureIds)

  const measures: MeasureLine[] = []
  for (const measure of input.measures) {
    if (!ticked.has(measure.id)) continue
    const { values, ...current } = figure(measure, range)
    const year = compare(measure, values, yearRange)
    measures.push({
      measure: { id: measure.id, label: measure.label, group: measure.group, kind: measure.kind, unit: measure.unit, per: measure.per },
      current,
      previous: compare(measure, values, previousRange),
      yearEarlier: year.daysWithData > 0 ? year : null,
      usualRange: measure.kind === 'binary' ? null : usualRange(measure.daily, previousRange, range),
    })
  }

  const tickedGoals = new Set(input.goalIds)
  const goals: GoalLine[] = input.goals
    .filter((goal) => tickedGoals.has(goal.id))
    .map((goal) => {
      const period = goalPeriod(goal)
      const measure = input.goalMeasures.find((item) => item.id === goal.success.measure) ?? null
      return {
        goal: { id: goal.id, title: goal.title, success: goal.success },
        period,
        measure: measure && { id: measure.id, label: measure.label, kind: measure.kind, unit: measure.unit },
        progress: measure ? goalProgress(goal, period, measure.daily, input.today) : null,
      }
    })

  let comments: HabitComments[] | null = null
  if (input.includeComments) {
    const habitIds = new Set(measures.map((line) => habitIdOf(line.measure.id)).filter((id): id is string => id !== null))
    comments = []
    for (const habit of input.habits) {
      if (!habitIds.has(habit.id)) continue
      const list = input.entries
        .filter((entry) => entry.habitId === habit.id && entry.deletedAt === null && entry.comment !== null && entry.comment.trim() !== '')
        .map((entry) => ({ entry, date: entryDate(entry, input.displayTimezone) }))
        .filter(({ date }) => date >= range.start && date <= range.end)
        .sort((a, b) => a.entry.occurredStart.localeCompare(b.entry.occurredStart))
        .map(({ entry, date }) => ({ date, text: (entry.comment ?? '').trim() }))
      if (list.length > 0) comments.push({ habitName: habit.name, comments: list })
    }
  }

  return { range, days: daysBetween(range.start, range.end) + 1, previousRange, yearRange, measures, goals, comments }
}
