import { benjaminiHochberg, correlate } from '../stats/correlation'
import type { CorrelationResult } from '../stats/correlation'
import type { DateRange } from '../stats/delta'
import { messages } from '../i18n'
import { addDays } from '../stats/subjects'
import type { Observation } from '../stats/subjects'

import { LABEL_MEASURE_PREFIX } from './measures'
import type { Measure } from './measures'

/**
 * Overview of many pairs (Phase 6 step 3, docs/PHASE6_PLAN.md §3.6).
 * Pure functions.
 *
 * - Every pair of the chosen measures, same day (delay 0); a measure is
 *   never paired with itself.
 * - Multiple comparisons: Benjamini–Hochberg over the pairs that have a
 *   p-value (status "ok"); the count of comparisons is reported.
 * - Order: pairs with a result by strength |r| (largest first); then pairs
 *   too dependent to judge, then those without variation, then those with
 *   too few shared days. Ties by measure order, so the list is stable.
 */

export const MAX_OVERVIEW_MEASURES = 20

/** X's days in the range; Y's days in the range moved by the delay. "All data" = no range. */
export function measureWindow(measure: Measure, range: DateRange | null, lag: number): Observation[] {
  if (!range) return measure.daily
  const start = addDays(range.start, lag)
  const end = addDays(range.end, lag)
  return measure.daily.filter((o) => o.date >= start && o.date <= end)
}

export interface OverviewRow {
  x: Measure
  y: Measure
  result: CorrelationResult
  /** Benjamini–Hochberg adjusted p-value (null when the pair has no p-value). */
  adjustedP: number | null
}

export interface Overview {
  rows: OverviewRow[]
  /** Pairs with a p-value, i.e. the number of comparisons adjusted for. */
  comparisons: number
  pairs: number
}

const STATUS_ORDER: Record<CorrelationResult['status'], number> = { ok: 0, 'too-dependent': 1, 'no-variation': 2, 'too-few-days': 3 }

/** Every pair of the measures that `keep` accepts, same day, adjusted and sorted (see the conventions above). */
function comparePairs(
  measures: readonly Measure[],
  range: DateRange | null,
  keep: (x: Measure, y: Measure) => boolean,
  withSpearman = true,
): { rows: OverviewRow[]; comparisons: number; pairs: number; skipped: number } {
  const raw: { x: Measure; y: Measure; result: CorrelationResult; order: number }[] = []
  let order = 0
  let skipped = 0
  for (let i = 0; i < measures.length; i += 1) {
    for (let j = i + 1; j < measures.length; j += 1) {
      const x = measures[i]
      const y = measures[j]
      if (!keep(x, y)) {
        skipped += 1
        continue
      }
      raw.push({ x, y, result: correlate(measureWindow(x, range, 0), measureWindow(y, range, 0), 0, { withSpearman }), order: order++ })
    }
  }

  const adjusted = benjaminiHochberg(raw.map((item) => (item.result.status === 'ok' ? item.result.pearson!.p : null)))
  const rows = raw
    .map((item, index) => ({ ...item, adjustedP: adjusted[index] }))
    .sort((a, b) =>
      STATUS_ORDER[a.result.status] - STATUS_ORDER[b.result.status] ||
      Math.abs(b.result.pearson?.value ?? 0) - Math.abs(a.result.pearson?.value ?? 0) ||
      a.order - b.order,
    )
    .map(({ x, y, result, adjustedP }) => ({ x, y, result, adjustedP }))

  return { rows, comparisons: adjusted.filter((p) => p !== null).length, pairs: raw.length, skipped }
}

export function buildOverview(measures: readonly Measure[], range: DateRange | null): Overview {
  if (measures.length > MAX_OVERVIEW_MEASURES) throw new Error(messages().correlationText.tooManyMeasures(MAX_OVERVIEW_MEASURES))
  const { rows, comparisons, pairs } = comparePairs(measures, range, () => true)
  return { rows, comparisons, pairs }
}

/** Sources whose measures all come from the same records (sleep nights, the location history, Health Connect). */
const SHARED_SOURCES = ['sleep:', 'location:', 'health:']

/**
 * True when two measures move together because of how they are measured,
 * not because of anything the person does: two measures from the same
 * sleep records, location history or Health Connect data (sleep duration
 * and bedtime, time at home and time away from home, steps and distance),
 * two labels of the same label habit, or a formula with a measure it is
 * made from. Separate habits are logged one by one, so they are never
 * linked this way.
 */
export function linkedByConstruction(x: Measure, y: Measure): boolean {
  if (x.uses?.includes(y.id) || y.uses?.includes(x.id)) return true
  // Two labels of one label habit: choosing one often means not choosing the other.
  const habitOf = (measure: Measure) => (measure.id.startsWith(LABEL_MEASURE_PREFIX) ? measure.id.split(':')[1] : null)
  if (habitOf(x) !== null && habitOf(x) === habitOf(y)) return true
  return SHARED_SOURCES.some((source) => x.id.startsWith(source) && y.id.startsWith(source))
}

export interface Ranking {
  /** Pairs with a coefficient, strongest |r| first (pairs too dependent to judge come after those with a p-value). */
  rows: OverviewRow[]
  /** Pairs compared (linked pairs left out are not counted). */
  pairs: number
  /** Pairs with a p-value, i.e. the number of comparisons adjusted for. */
  comparisons: number
  /** Pairs left out because they are linked by construction. */
  linkedLeftOut: number
}

/**
 * Ranking of all relations (user request 2026-12-02): every pair of all
 * the measures, with no cap, on the same day, strongest first. Same
 * conventions as the overview (Benjamini–Hochberg over every pair with a
 * p-value). Pairs linked by construction are left out unless asked for,
 * as they would fill the top of the list with obvious relations. Pairs
 * with too few shared days or no variation are not listed.
 */
export function rankAllPairs(measures: readonly Measure[], range: DateRange | null, includeLinked = false): Ranking {
  // The ranking shows Pearson's r only: Spearman's ρ is left out (it is in the detailed view of a pair).
  const compared = comparePairs(measures, range, (x, y) => includeLinked || !linkedByConstruction(x, y), false)
  return {
    rows: compared.rows.filter((row) => row.result.status === 'ok' || row.result.status === 'too-dependent'),
    pairs: compared.pairs,
    comparisons: compared.comparisons,
    linkedLeftOut: compared.skipped,
  }
}
