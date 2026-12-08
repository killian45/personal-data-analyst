import type { Habit } from '../database/types'
import { addDays, daysBetween } from '../stats/subjects'
import type { Observation } from '../stats/subjects'

/**
 * "A day with no entry counts as 0" (PROJECT_SPEC.md, "Empty days counted
 * as zero", user decision 2026-12-07). Pure functions.
 *
 * Conventions:
 * - Only stopwatch, checkbox and number habits whose daily value is the
 *   total can have the rule; it is off unless the habit has an entry in
 *   the rules.
 * - Filled days: every calendar date without an entry from `from` until
 *   yesterday (in the display timezone). Never today (not finished), never
 *   before `from`. For an archived habit, never after `until` (set to the
 *   day before archiving); an archived habit without `until` (archived
 *   before the rule existed, or on an older app version) is filled only
 *   up to its last entry, so no zeros are added after its last real entry.
 * - Days with entries always keep their real value, inside or outside
 *   that window (today included).
 * - Dates are counted as calendar dates ("YYYY-MM-DD"), never by
 *   subtracting clock times, so clock changes cannot drop or double a day.
 * - A filled day has value 0 (number), 0 hours (stopwatch) or 0 = not done
 *   (checkbox) and carries `filled: true` so figures can say so.
 *
 * Storage: one synchronised setting holding every habit's rule (an older
 * app version keeps an unknown setting unchanged; it would drop an unknown
 * habit field). A rule left for a deleted habit is ignored.
 */

/** Setting key: the rules of every habit, as JSON. */
export const EMPTY_DAY_RULES_KEY = 'habits.emptyDayZero'

export interface EmptyDayRule {
  /** First day that can count as 0 ("YYYY-MM-DD"). */
  from: string
  /** Last day that can count as 0 while the habit is archived; null when not archived. */
  until: string | null
}

/** Rules by habit id; a habit without an entry has the rule off. */
export type EmptyDayRules = Readonly<Record<string, EmptyDayRule>>

/** What the daily values need to apply the rules. */
export interface EmptyDayOptions {
  rules: EmptyDayRules
  /** Today in the display timezone ("YYYY-MM-DD"): never filled. */
  today: string
}

/** No rules (the default when nothing is stored). */
export const NO_EMPTY_DAY_RULES: EmptyDayRules = Object.freeze({})

/** More rules than habits anyone could have: refuses absurd values. */
const MAX_RULES = 2000

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** True for a real calendar date written "YYYY-MM-DD". */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ISO_DATE.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Whether a habit can have the rule (stopwatch, checkbox, number with a daily total). */
export function allowsEmptyDayRule(habit: Pick<Habit, 'type'> & { dailyAggregation?: 'sum' | 'mean' }): boolean {
  if (habit.type === 'stopwatch' || habit.type === 'checkbox') return true
  return habit.type === 'number' && (habit.dailyAggregation ?? 'sum') === 'sum'
}

/** Reads the stored rules; null when the text is not a valid set of rules. */
export function parseEmptyDayRules(text: string): EmptyDayRules | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > MAX_RULES) return null

  const rules: Record<string, EmptyDayRule> = {}
  for (const [habitId, raw] of entries) {
    if (habitId.trim() === '' || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const { from, until, ...rest } = raw as Record<string, unknown>
    if (Object.keys(rest).length > 0) return null
    if (!isIsoDate(from)) return null
    if (until !== null && !isIsoDate(until)) return null
    rules[habitId] = { from, until }
  }
  return rules
}

/** The text stored in the setting (keys in a fixed order, so equal rules give equal text). */
export function serializeEmptyDayRules(rules: EmptyDayRules): string {
  const sorted: Record<string, EmptyDayRule> = {}
  for (const habitId of Object.keys(rules).sort()) {
    const { from, until } = rules[habitId]
    sorted[habitId] = { from, until }
  }
  return JSON.stringify(sorted)
}

/** The rules with one habit's rule set (rule) or removed (null). */
export function withEmptyDayRule(rules: EmptyDayRules, habitId: string, rule: EmptyDayRule | null): EmptyDayRules {
  const next: Record<string, EmptyDayRule> = { ...rules }
  if (rule === null) delete next[habitId]
  else next[habitId] = rule
  return next
}

/**
 * The rules after a habit was archived (until = the day before the
 * archive day) or brought back (until cleared). Unchanged without a rule.
 */
export function rulesAfterArchive(rules: EmptyDayRules, habitId: string, archived: boolean, archiveDay: string): EmptyDayRules {
  const rule = rules[habitId]
  if (!rule) return rules
  const until = archived ? addDays(archiveDay, -1) : null
  return rule.until === until ? rules : withEmptyDayRule(rules, habitId, { ...rule, until })
}

/**
 * The dates that may be filled for one habit, or null when none:
 * from the rule's start to yesterday, and for an archived habit to its
 * `until` (or, without one, to its last entry).
 */
export function emptyDayWindow(
  rule: EmptyDayRule | undefined,
  habit: Pick<Habit, 'archived'>,
  today: string,
  lastEntryDate: string | null,
): { start: string; end: string } | null {
  if (!rule) return null
  let end = addDays(today, -1)

  if (habit.archived) {
    const archivedEnd = rule.until ?? lastEntryDate
    if (archivedEnd === null) return null
    if (archivedEnd < end) end = archivedEnd
  }

  return rule.from <= end ? { start: rule.from, end } : null
}

/**
 * Adds a 0 (`filled: true`) for every date of the window without a value.
 * Days with data are kept as they are. Sorted by date.
 */
export function fillEmptyDays(daily: readonly Observation[], window: { start: string; end: string } | null): Observation[] {
  if (window === null) return [...daily]

  const known = new Set(daily.map((observation) => observation.date))
  const filled: Observation[] = [...daily]
  const days = daysBetween(window.start, window.end)

  for (let offset = 0; offset <= days; offset += 1) {
    const date = addDays(window.start, offset)
    if (!known.has(date)) filled.push({ date, value: 0, filled: true })
  }

  return filled.sort((a, b) => a.date.localeCompare(b.date))
}

/** Number of filled days among observations (for "N empty days counted as 0"). */
export function countFilled(daily: readonly Observation[]): number {
  return daily.reduce((count, observation) => count + (observation.filled ? 1 : 0), 0)
}

/**
 * Default start date in the edit form: the day of the habit's first entry,
 * or today when it has none.
 */
export function defaultEmptyDayStart(firstEntryDate: string | null, today: string): string {
  return firstEntryDate ?? today
}
