import type { Habit } from '../database/types'
import { formatNumber } from '../i18n/formats'
import { parseTime24 } from '../logging/dateTimeInput'

/**
 * Check-in settings (Phase 2, user decisions 2026-12-03 and 2026-12-04),
 * kept on this device only (localStorage, not synced, not in backups):
 * each device decides whether it shows check-ins. Off by default.
 *
 * - A list of up to 8 existing habits, each once, each with 1 to 4 times
 *   a day ("HH:MM" in the phone's local time) and its own buttons:
 *   number habit: five values (1–5 by default, editable); label habit:
 *   up to five of its labels; checkbox habit: one "Done" button.
 */

export const CHECK_INS_STORAGE_KEY = 'pda.checkIns'
export const MAX_CHECK_IN_HABITS = 8
export const MAX_TIMES = 4
export const MAX_BUTTONS = 5
export const DEFAULT_NUMBER_VALUES: readonly number[] = [1, 2, 3, 4, 5]
export const DEFAULT_TIMES: readonly string[] = ['20:00']

/** One habit of the list. habitId is null only while being chosen in the form. */
export interface CheckInItem {
  habitId: string | null
  times: string[]
  /** Number habits: the value of each of the five buttons. */
  numberValues: number[]
  /** Label habits: the labels shown as buttons (empty = the first five). */
  labelChoices: string[]
}

export interface CheckInSettings {
  enabled: boolean
  items: CheckInItem[]
}

export const DEFAULT_CHECK_IN_SETTINGS: CheckInSettings = { enabled: false, items: [] }

export function newCheckInItem(): CheckInItem {
  return { habitId: null, times: [...DEFAULT_TIMES], numberValues: [...DEFAULT_NUMBER_VALUES], labelChoices: [] }
}

function parseItem(raw: unknown): CheckInItem | null {
  if (typeof raw !== 'object' || raw === null) return null
  const stored = raw as Record<string, unknown>
  if (typeof stored.habitId !== 'string' || stored.habitId.length === 0) return null
  const times = Array.isArray(stored.times)
    ? stored.times.filter((time): time is string => typeof time === 'string' && parseTime24(time) === time).slice(0, MAX_TIMES)
    : []
  const numbers = Array.isArray(stored.numberValues) ? stored.numberValues : []
  const numberValues =
    numbers.length === MAX_BUTTONS && numbers.every((item) => typeof item === 'number' && Number.isFinite(item))
      ? (numbers as number[])
      : [...DEFAULT_NUMBER_VALUES]
  const labelChoices = Array.isArray(stored.labelChoices)
    ? stored.labelChoices.filter((item): item is string => typeof item === 'string').slice(0, MAX_BUTTONS)
    : []
  return { habitId: stored.habitId, times: times.length > 0 ? times : [...DEFAULT_TIMES], numberValues, labelChoices }
}

/**
 * Reads stored settings; anything missing or unreadable takes the default.
 * The first version (one habit: habitId, times… at the top level) becomes
 * the first habit of the list.
 */
export function parseCheckInSettings(text: string | null): CheckInSettings {
  if (text === null) return DEFAULT_CHECK_IN_SETTINGS
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return DEFAULT_CHECK_IN_SETTINGS
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_CHECK_IN_SETTINGS
  const stored = value as Record<string, unknown>
  const rawItems = Array.isArray(stored.items) ? stored.items : 'habitId' in stored ? [stored] : []
  const items: CheckInItem[] = []
  for (const raw of rawItems) {
    const item = parseItem(raw)
    if (item && !items.some((other) => other.habitId === item.habitId) && items.length < MAX_CHECK_IN_HABITS) items.push(item)
  }
  return { enabled: stored.enabled === true, items }
}

export function loadCheckInSettings(): CheckInSettings {
  try {
    return parseCheckInSettings(localStorage.getItem(CHECK_INS_STORAGE_KEY))
  } catch {
    return DEFAULT_CHECK_IN_SETTINGS
  }
}

export function saveCheckInSettings(settings: CheckInSettings): void {
  localStorage.setItem(CHECK_INS_STORAGE_KEY, JSON.stringify(settings))
}

export function clearCheckInSettings(): void {
  try {
    localStorage.removeItem(CHECK_INS_STORAGE_KEY)
  } catch {
    // Nothing to remove.
  }
}

/** Habits that can be logged by a check-in: active number, checkbox and label habits. */
export function checkInHabits(habits: readonly Habit[]): Habit[] {
  return habits.filter(
    (habit) =>
      habit.deletedAt === null &&
      !habit.archived &&
      (habit.type === 'number' || habit.type === 'checkbox' || (habit.type === 'label' && habit.labelOptions.length > 0)),
  )
}

/** The labels shown as buttons for a label habit: the chosen ones still offered, else the first five. */
export function labelButtons(habit: Habit, choices: readonly string[]): string[] {
  if (habit.type !== 'label') return []
  const kept = choices.filter((choice) => habit.labelOptions.includes(choice))
  return (kept.length > 0 ? kept : habit.labelOptions).slice(0, MAX_BUTTONS)
}

export type CheckInButton = { label: string; value: number | string | boolean }

/** The notification's buttons; doneLabel is the (translated) text of the checkbox button. */
export function checkInButtons(item: CheckInItem, habit: Habit, doneLabel: string): CheckInButton[] {
  if (habit.type === 'number') return item.numberValues.map((value) => ({ label: formatNumber(value), value }))
  if (habit.type === 'label') return labelButtons(habit, item.labelChoices).map((label) => ({ label, value: label }))
  if (habit.type === 'checkbox') return [{ label: doneLabel, value: true }]
  return []
}

export type CheckInItemProblem = 'noHabit' | 'sameHabit' | 'noTime' | 'badTime' | 'sameTime' | 'tooManyTimes' | 'badValue' | 'tooManyLabels'
export type CheckInSettingsProblem =
  | { problem: 'noItems' | 'tooManyHabits'; index: null }
  | { problem: CheckInItemProblem; index: number }

function itemProblem(item: CheckInItem, habit: Habit | undefined): CheckInItemProblem | null {
  if (!habit || checkInHabits([habit]).length === 0) return 'noHabit'
  if (item.times.length === 0) return 'noTime'
  if (item.times.length > MAX_TIMES) return 'tooManyTimes'
  if (item.times.some((time) => parseTime24(time) !== time)) return 'badTime'
  if (new Set(item.times).size !== item.times.length) return 'sameTime'
  if (habit.type === 'number') {
    if (item.numberValues.length !== MAX_BUTTONS || !item.numberValues.every(Number.isFinite)) return 'badValue'
  }
  if (habit.type === 'label' && item.labelChoices.length > MAX_BUTTONS) return 'tooManyLabels'
  return null
}

/**
 * Why these settings cannot be saved (and which habit of the list), or
 * null. Times must already be "HH:MM". An empty list can be saved only
 * with check-ins off.
 */
export function checkInSettingsProblem(settings: CheckInSettings, habits: ReadonlyMap<string, Habit>): CheckInSettingsProblem | null {
  if (settings.items.length > MAX_CHECK_IN_HABITS) return { problem: 'tooManyHabits', index: null }
  if (settings.enabled && settings.items.length === 0) return { problem: 'noItems', index: null }
  const seen = new Set<string>()
  for (const [index, item] of settings.items.entries()) {
    const problem = itemProblem(item, item.habitId === null ? undefined : habits.get(item.habitId))
    if (problem) return { problem, index }
    if (seen.has(item.habitId ?? '')) return { problem: 'sameHabit', index }
    seen.add(item.habitId ?? '')
  }
  return null
}
