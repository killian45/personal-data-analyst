import type { Habit } from '../database/types'
import { formatNumber } from '../i18n/formats'
import { formatDateDMY, parseDateDMY, parseTime24 } from '../logging/dateTimeInput'

import { DEFAULT_NUMBER_VALUES, MAX_BUTTONS, reminderProblem } from './checkInSettings'
import type { CheckInReminder, CheckInReminderProblem, CheckInSchedule, CheckInScheduleKind, Weekday } from './checkInSettings'

/**
 * One reminder as shown in the habit form's reminder editor (text as
 * typed), and its conversion to a reminder with validation. Pure.
 */
export interface ReminderDraft {
  id: string
  timeTexts: string[]
  kind: CheckInScheduleKind
  /** Weekdays for "chosen days of the week" and "every N weeks". */
  weekdays: Weekday[]
  everyDaysText: string
  everyWeeksText: string
  /** Start date (dd/mm/yyyy) for "every N days" and "every N weeks". */
  fromText: string
  /** Days of the month, e.g. "1, 15". */
  monthDaysText: string
  /** Number habits: how many buttons (1–5) and the five values as typed. */
  buttonCount: number
  valueTexts: string[]
  labelChoices: string[]
}

export function draftFrom(reminder: CheckInReminder, today: string): ReminderDraft {
  const schedule = reminder.schedule
  const values = reminder.numberValues.map((value) => formatNumber(value))
  // Five boxes always kept, so going from 2 buttons back to 5 shows sensible values.
  const valueTexts = [...values, ...DEFAULT_NUMBER_VALUES.slice(values.length).map((value) => formatNumber(value))].slice(0, MAX_BUTTONS)
  return {
    id: reminder.id,
    timeTexts: [...reminder.times],
    kind: schedule.kind,
    weekdays: schedule.kind === 'weekdays' || schedule.kind === 'everyNWeeks' ? [...schedule.days] : [],
    everyDaysText: schedule.kind === 'everyNDays' ? String(schedule.every) : '2',
    everyWeeksText: schedule.kind === 'everyNWeeks' ? String(schedule.every) : '2',
    fromText: formatDateDMY(schedule.kind === 'everyNDays' || schedule.kind === 'everyNWeeks' ? schedule.from : today),
    monthDaysText: schedule.kind === 'monthDays' ? schedule.days.join(', ') : '',
    buttonCount: Math.min(Math.max(reminder.numberValues.length, 1), MAX_BUTTONS),
    valueTexts,
    labelChoices: [...reminder.labelChoices],
  }
}

function wholeNumber(text: string): number {
  const trimmed = text.trim()
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
}

/** "1, 15" → [1, 15]; anything else in the list makes the whole list invalid (NaN). */
function monthDays(text: string): number[] {
  const parts = text.split(/[,;\s]+/).filter((part) => part !== '')
  const days = parts.map(wholeNumber).map((day) => (day >= 1 && day <= 31 ? day : Number.NaN))
  return days.some(Number.isNaN) ? days : [...new Set(days)].sort((a, b) => a - b)
}

function scheduleFrom(draft: ReminderDraft): CheckInSchedule | 'badFrom' {
  const from = parseDateDMY(draft.fromText.trim())
  switch (draft.kind) {
    case 'daily':
      return { kind: 'daily' }
    case 'weekdays':
      return { kind: 'weekdays', days: [...draft.weekdays].sort((a, b) => a - b) }
    case 'everyNDays':
      return from === null ? 'badFrom' : { kind: 'everyNDays', every: wholeNumber(draft.everyDaysText), from }
    case 'everyNWeeks':
      return from === null ? 'badFrom' : { kind: 'everyNWeeks', every: wholeNumber(draft.everyWeeksText), days: [...draft.weekdays].sort((a, b) => a - b), from }
    case 'monthDays':
      return { kind: 'monthDays', days: monthDays(draft.monthDaysText) }
  }
}

export type DraftResult = { reminder: CheckInReminder; problem: null } | { reminder: null; problem: CheckInReminderProblem }

/**
 * The reminder this draft describes, or why it cannot be saved. `habit` =
 * the habit as it will be saved (for the type and labels); `others` = the
 * other reminders on this device (for the limits).
 */
export function reminderFromDraft(draft: ReminderDraft, habit: Habit, others: readonly CheckInReminder[]): DraftResult {
  const schedule = scheduleFrom(draft)
  if (schedule === 'badFrom') return { reminder: null, problem: 'badFrom' }
  if (schedule.kind === 'monthDays' && schedule.days.some((day) => Number.isNaN(day))) return { reminder: null, problem: 'badMonthDay' }
  const values = draft.valueTexts
    .slice(0, draft.buttonCount)
    .map((text) => (text.trim() === '' ? Number.NaN : Number(text.trim().replace(',', '.'))))
  const reminder: CheckInReminder = {
    id: draft.id,
    habitId: habit.id,
    times: draft.timeTexts.map((text) => parseTime24(text) ?? text.trim()),
    schedule,
    // Only number habits use the values; others keep the default.
    numberValues: habit.type === 'number' ? values : [...DEFAULT_NUMBER_VALUES],
    labelChoices: habit.type === 'label' ? draft.labelChoices.filter((label) => habit.labelOptions.includes(label)) : [],
  }
  const problem = reminderProblem(reminder, habit, others)
  return problem ? { reminder: null, problem } : { reminder, problem: null }
}
