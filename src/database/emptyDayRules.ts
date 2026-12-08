import { messages } from '../i18n'
import {
  EMPTY_DAY_RULES_KEY,
  NO_EMPTY_DAY_RULES,
  parseEmptyDayRules,
  serializeEmptyDayRules,
  withEmptyDayRule,
} from '../habits/emptyDays'
import type { EmptyDayRule, EmptyDayRules } from '../habits/emptyDays'

import { entryDate } from '../dashboard/observations'
import type { DisplayTimezone } from '../settings/displayTimezone'

import { db } from './db'
import { getSettingValue, putSetting } from './settings'

/**
 * Storage of the "A day with no entry counts as 0" rules: one synchronised
 * setting (src/habits/emptyDays.ts explains why not a habit field).
 */

/** The stored rules (none when nothing is stored). */
export async function loadEmptyDayRules(): Promise<EmptyDayRules> {
  return readRules(await getSettingValue(EMPTY_DAY_RULES_KEY))
}

/** Stored text → rules; an unreadable value is refused, never overwritten. */
function readRules(value: string | null): EmptyDayRules {
  if (value === null) return NO_EMPTY_DAY_RULES
  const rules = parseEmptyDayRules(value)
  if (rules === null) throw new Error(messages().dbText.emptyDayRulesUnreadable)
  return rules
}

/**
 * Changes the stored rules with `change` in one transaction (call inside
 * another transaction that includes db.settings to make both one step).
 */
export async function updateEmptyDayRules(change: (rules: EmptyDayRules) => EmptyDayRules, now = new Date()): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const current = readRules(await getSettingValue(EMPTY_DAY_RULES_KEY))
    const next = change(current)
    if (next === current) return
    await putSetting(EMPTY_DAY_RULES_KEY, serializeEmptyDayRules(next), now)
  })
}

/** Turns one habit's rule on (rule) or off (null). */
export async function saveEmptyDayRule(habitId: string, rule: EmptyDayRule | null, now = new Date()): Promise<void> {
  await updateEmptyDayRules((rules) => {
    if (rule === null && !rules[habitId]) return rules
    return withEmptyDayRule(rules, habitId, rule)
  }, now)
}

/**
 * The date of a habit's first (non-deleted) entry in the display timezone,
 * or null without entries: the default start date of the rule.
 */
export async function firstEntryDate(habitId: string, displayTimezone: DisplayTimezone): Promise<string | null> {
  const entries = (await db.entries.where('habitId').equals(habitId).toArray()).filter((entry) => entry.deletedAt === null)
  let first: string | null = null
  for (const entry of entries) {
    const date = entryDate(entry, displayTimezone)
    if (first === null || date < first) first = date
  }
  return first
}
