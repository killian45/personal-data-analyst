import type { Habit } from '../database/types'
import { isIsoDate } from '../habits/emptyDays'
import { formatNumber } from '../i18n/formats'
import { parseTime24 } from '../logging/dateTimeInput'

/**
 * Check-in settings (Phase 2, user decisions 2026-12-03 and 2026-12-04;
 * reminders per habit with flexible repetition: batch 2026-12-07 phase 5),
 * kept on this device only (localStorage, not synced, not in backups):
 * each device decides whether it shows check-ins. Off by default.
 *
 * Version 2 (current): a list of reminders, set in each habit's edit form.
 * - Up to 4 reminders per habit, for up to 8 habits (active number,
 *   checkbox and label habits).
 * - A reminder = 1 to 4 times a day ("HH:MM", the phone's local time) + a
 *   schedule (every day; chosen weekdays; every N days from a start date;
 *   every N weeks on chosen weekdays from a start date; chosen days of the
 *   month, a day missing in a month being skipped that month) + buttons:
 *   number habit 1–5 values; label habit 1–5 of its labels; checkbox
 *   habit one "Done" button.
 * Version 1 (until 2026-12-07): one item per habit, every day, exactly
 * five number buttons. Still read: each item becomes one "every day"
 * reminder with the same times, values and labels (nothing lost).
 */

export const CHECK_INS_STORAGE_KEY = 'pda.checkIns'
export const MAX_CHECK_IN_HABITS = 8
export const MAX_REMINDERS_PER_HABIT = 4
export const MAX_TIMES = 4
export const MAX_BUTTONS = 5
export const MAX_EVERY_DAYS = 30
export const MAX_EVERY_WEEKS = 12
export const DEFAULT_NUMBER_VALUES: readonly number[] = [1, 2, 3, 4, 5]
export const DEFAULT_TIMES: readonly string[] = ['20:00']

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7
export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7]

export type CheckInSchedule =
  | { kind: 'daily' }
  | { kind: 'weekdays'; days: Weekday[] }
  /** Every N days counted from the start date (its day included). */
  | { kind: 'everyNDays'; every: number; from: string }
  /** Weeks counted from the week (Monday–Sunday) of the start date; never before the start date. */
  | { kind: 'everyNWeeks'; every: number; days: Weekday[]; from: string }
  /** Days 1–31; a day a month does not have (e.g. the 31st) is skipped that month. */
  | { kind: 'monthDays'; days: number[] }

export type CheckInScheduleKind = CheckInSchedule['kind']

export interface CheckInReminder {
  /** Stable identifier on this device. */
  id: string
  habitId: string
  times: string[]
  schedule: CheckInSchedule
  /** Number habits: the value of each button (1 to 5 buttons). */
  numberValues: number[]
  /** Label habits: the labels shown as buttons (empty = the first five). */
  labelChoices: string[]
}

export interface CheckInSettings {
  enabled: boolean
  reminders: CheckInReminder[]
}

export const DEFAULT_CHECK_IN_SETTINGS: CheckInSettings = { enabled: false, reminders: [] }

export function newReminderId(): string {
  return `r-${crypto.randomUUID()}`
}

/** A new reminder for a habit: 20:00 every day, buttons 1–5 (number habits). */
export function newReminder(habitId: string, id: string = newReminderId()): CheckInReminder {
  return { id, habitId, times: [...DEFAULT_TIMES], schedule: { kind: 'daily' }, numberValues: [...DEFAULT_NUMBER_VALUES], labelChoices: [] }
}

/** The reminders of one habit, in their order. */
export function remindersOf(settings: CheckInSettings, habitId: string): CheckInReminder[] {
  return settings.reminders.filter((reminder) => reminder.habitId === habitId)
}

/** The settings with one reminder added or replaced (same id). */
export function withReminder(settings: CheckInSettings, reminder: CheckInReminder): CheckInSettings {
  const index = settings.reminders.findIndex((item) => item.id === reminder.id)
  const reminders = index === -1 ? [...settings.reminders, reminder] : settings.reminders.map((item) => (item.id === reminder.id ? reminder : item))
  return { ...settings, reminders }
}

/** The settings without one reminder. */
export function withoutReminder(settings: CheckInSettings, reminderId: string): CheckInSettings {
  return { ...settings, reminders: settings.reminders.filter((item) => item.id !== reminderId) }
}

/** Version 1: one habit of the list (read only, converted to a reminder). */
interface CheckInItemV1 {
  habitId: string
  times: string[]
  numberValues: number[]
  labelChoices: string[]
}

/** Version 1 rules, unchanged, so a converted reminder shows exactly the same buttons as before. */
function parseItemV1(raw: unknown): CheckInItemV1 | null {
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
 * Version 1 → version 2: each habit item becomes one "every day" reminder
 * (id "v1-<habit id>", stable, so the conversion gives the same result
 * every time until the settings are saved in the new shape).
 */
export function convertV1(stored: Record<string, unknown>): CheckInSettings {
  // The very first version had one habit at the top level.
  const rawItems = Array.isArray(stored.items) ? stored.items : 'habitId' in stored ? [stored] : []
  const items: CheckInItemV1[] = []
  for (const raw of rawItems) {
    const item = parseItemV1(raw)
    if (item && !items.some((other) => other.habitId === item.habitId) && items.length < MAX_CHECK_IN_HABITS) items.push(item)
  }
  return {
    enabled: stored.enabled === true,
    reminders: items.map((item) => ({
      id: `v1-${item.habitId}`,
      habitId: item.habitId,
      times: item.times,
      schedule: { kind: 'daily' },
      numberValues: item.numberValues,
      labelChoices: item.labelChoices,
    })),
  }
}

function isWeekday(value: unknown): value is Weekday {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7
}

function sortedUnique<T extends number>(values: T[]): T[] {
  return [...new Set(values)].sort((a, b) => a - b)
}

/** A stored schedule, or null when it is not valid. */
export function parseSchedule(raw: unknown): CheckInSchedule | null {
  if (typeof raw !== 'object' || raw === null) return null
  const stored = raw as Record<string, unknown>
  const days = Array.isArray(stored.days) ? stored.days : []
  const every = stored.every
  switch (stored.kind) {
    case 'daily':
      return { kind: 'daily' }
    case 'weekdays': {
      if (days.length === 0 || !days.every(isWeekday)) return null
      return { kind: 'weekdays', days: sortedUnique(days) }
    }
    case 'everyNDays': {
      if (typeof every !== 'number' || !Number.isInteger(every) || every < 2 || every > MAX_EVERY_DAYS || !isIsoDate(stored.from)) return null
      return { kind: 'everyNDays', every, from: stored.from }
    }
    case 'everyNWeeks': {
      if (typeof every !== 'number' || !Number.isInteger(every) || every < 1 || every > MAX_EVERY_WEEKS || !isIsoDate(stored.from)) return null
      if (days.length === 0 || !days.every(isWeekday)) return null
      return { kind: 'everyNWeeks', every, days: sortedUnique(days), from: stored.from }
    }
    case 'monthDays': {
      if (days.length === 0 || !days.every((day) => typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31)) return null
      return { kind: 'monthDays', days: sortedUnique(days as number[]) }
    }
    default:
      return null
  }
}

function parseReminder(raw: unknown): CheckInReminder | null {
  if (typeof raw !== 'object' || raw === null) return null
  const stored = raw as Record<string, unknown>
  if (typeof stored.id !== 'string' || stored.id.length === 0) return null
  if (typeof stored.habitId !== 'string' || stored.habitId.length === 0) return null
  const times = Array.isArray(stored.times)
    ? [...new Set(stored.times.filter((time): time is string => typeof time === 'string' && parseTime24(time) === time))].slice(0, MAX_TIMES)
    : []
  if (times.length === 0) return null
  const schedule = parseSchedule(stored.schedule)
  if (!schedule) return null
  const numbers = Array.isArray(stored.numberValues) ? stored.numberValues : []
  const numberValues =
    numbers.length >= 1 && numbers.length <= MAX_BUTTONS && numbers.every((item) => typeof item === 'number' && Number.isFinite(item))
      ? (numbers as number[])
      : [...DEFAULT_NUMBER_VALUES]
  const labelChoices = Array.isArray(stored.labelChoices)
    ? stored.labelChoices.filter((item): item is string => typeof item === 'string').slice(0, MAX_BUTTONS)
    : []
  return { id: stored.id, habitId: stored.habitId, times, schedule, numberValues, labelChoices }
}

/**
 * Reads stored settings (version 2, or version 1 converted); anything
 * missing or unreadable takes the default. Damaged reminders are left out
 * one by one; the limits (4 per habit, 8 habits) are kept.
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
  if (stored.version !== 2) return convertV1(stored)

  const reminders: CheckInReminder[] = []
  const rawReminders = Array.isArray(stored.reminders) ? stored.reminders : []
  for (const raw of rawReminders) {
    const reminder = parseReminder(raw)
    if (!reminder || reminders.some((other) => other.id === reminder.id)) continue
    const habitIds = new Set(reminders.map((other) => other.habitId))
    if (!habitIds.has(reminder.habitId) && habitIds.size >= MAX_CHECK_IN_HABITS) continue
    if (reminders.filter((other) => other.habitId === reminder.habitId).length >= MAX_REMINDERS_PER_HABIT) continue
    reminders.push(reminder)
  }
  return { enabled: stored.enabled === true, reminders }
}

export function loadCheckInSettings(): CheckInSettings {
  try {
    return parseCheckInSettings(localStorage.getItem(CHECK_INS_STORAGE_KEY))
  } catch {
    return DEFAULT_CHECK_IN_SETTINGS
  }
}

export function saveCheckInSettings(settings: CheckInSettings): void {
  localStorage.setItem(CHECK_INS_STORAGE_KEY, JSON.stringify({ version: 2, enabled: settings.enabled, reminders: settings.reminders }))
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
export function checkInButtons(reminder: Pick<CheckInReminder, 'numberValues' | 'labelChoices'>, habit: Habit, doneLabel: string): CheckInButton[] {
  if (habit.type === 'number') return reminder.numberValues.slice(0, MAX_BUTTONS).map((value) => ({ label: formatNumber(value), value }))
  if (habit.type === 'label') return labelButtons(habit, reminder.labelChoices).map((label) => ({ label, value: label }))
  if (habit.type === 'checkbox') return [{ label: doneLabel, value: true }]
  return []
}

export type CheckInReminderProblem =
  | 'noHabit'
  | 'noTime'
  | 'badTime'
  | 'sameTime'
  | 'tooManyTimes'
  | 'badValue'
  | 'noValue'
  | 'tooManyValues'
  | 'tooManyLabels'
  | 'noDays'
  | 'badMonthDay'
  | 'badEvery'
  | 'badFrom'
  | 'tooManyReminders'
  | 'tooManyHabits'

/**
 * Why a reminder cannot be saved, or null. `others` = the other reminders
 * on this device (for the limits). Times must already be "HH:MM".
 */
export function reminderProblem(reminder: CheckInReminder, habit: Habit | undefined, others: readonly CheckInReminder[]): CheckInReminderProblem | null {
  if (!habit || checkInHabits([habit]).length === 0) return 'noHabit'
  if (reminder.times.length === 0) return 'noTime'
  if (reminder.times.length > MAX_TIMES) return 'tooManyTimes'
  if (reminder.times.some((time) => parseTime24(time) !== time)) return 'badTime'
  if (new Set(reminder.times).size !== reminder.times.length) return 'sameTime'
  if (habit.type === 'number') {
    if (reminder.numberValues.length === 0) return 'noValue'
    if (reminder.numberValues.length > MAX_BUTTONS) return 'tooManyValues'
    if (!reminder.numberValues.every(Number.isFinite)) return 'badValue'
  }
  if (habit.type === 'label' && reminder.labelChoices.length > MAX_BUTTONS) return 'tooManyLabels'

  const schedule = reminder.schedule
  if ((schedule.kind === 'weekdays' || schedule.kind === 'everyNWeeks' || schedule.kind === 'monthDays') && schedule.days.length === 0) return 'noDays'
  if (schedule.kind === 'everyNDays' && (!Number.isInteger(schedule.every) || schedule.every < 2 || schedule.every > MAX_EVERY_DAYS)) return 'badEvery'
  if (schedule.kind === 'everyNWeeks' && (!Number.isInteger(schedule.every) || schedule.every < 1 || schedule.every > MAX_EVERY_WEEKS)) return 'badEvery'
  if ((schedule.kind === 'everyNDays' || schedule.kind === 'everyNWeeks') && !isIsoDate(schedule.from)) return 'badFrom'
  if (parseSchedule(schedule) === null) return 'noDays'

  const rest = others.filter((other) => other.id !== reminder.id)
  if (rest.filter((other) => other.habitId === reminder.habitId).length >= MAX_REMINDERS_PER_HABIT) return 'tooManyReminders'
  const habitIds = new Set(rest.map((other) => other.habitId))
  if (!habitIds.has(reminder.habitId) && habitIds.size >= MAX_CHECK_IN_HABITS) return 'tooManyHabits'
  return null
}
