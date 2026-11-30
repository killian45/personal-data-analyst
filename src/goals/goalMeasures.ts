import { buildMeasures } from '../analysis/measures'
import type { Measure } from '../analysis/measures'
import { messages } from '../i18n'
import { spendingForCategories, spendingSummary } from '../ynab/ynabDaily'

import type { Goal } from './goals'

/**
 * The measures a goal can use: those of the Analysis page, plus YNAB
 * spending in one category. Categories are kept out of the Analysis page,
 * where they would add dozens of comparisons.
 *
 * YNAB categories are recognised by name (that is what is stored): after
 * renaming one in YNAB, its goal asks for another measure.
 */

export const SPENDING_CATEGORY_PREFIX = 'ynab:category:'

export function buildGoalMeasures(data: Parameters<typeof buildMeasures>[0], today: string): Measure[] {
  const measures = buildMeasures(data, today)
  const spending = measures.find((measure) => measure.id === 'ynab:spending')
  if (!spending) return measures
  const samples = data.ynab ?? []
  const everything = { start: '0000-01-01', end: '9999-12-31' }
  const names = spendingSummary(samples, today, everything).byCategory.map((category) => category.name)
  const categories = spendingForCategories(samples, today, names).map(({ key, daily }): Measure => ({
    ...spending,
    id: `${SPENDING_CATEGORY_PREFIX}${key}`,
    label: messages().measures.spendingOn(key),
    daily,
  }))
  const after = measures.indexOf(spending) + 1
  return [...measures.slice(0, after), ...categories, ...measures.slice(after)]
}

/** For the AI: without the spending categories that no goal uses. */
export function withoutUnusedCategories(measures: readonly Measure[], goals: readonly Goal[]): Measure[] {
  const used = new Set(goals.flatMap((goal) => [goal.progressMeasure, goal.success.measure]))
  return measures.filter((measure) => !measure.id.startsWith(SPENDING_CATEGORY_PREFIX) || used.has(measure.id))
}
