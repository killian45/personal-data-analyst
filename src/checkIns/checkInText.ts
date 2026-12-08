import type { Habit } from '../database/types'
import { messages } from '../i18n'
import { formatDateDMY } from '../logging/dateTimeInput'
import { getDeviceTimezone, utcToLocalDateTime } from '../time/time'

import { checkInButtons } from './checkInSettings'
import type { CheckInReminder, CheckInSchedule, Weekday } from './checkInSettings'

/** Reminder texts for the habit form and Settings & Data. Pure. */

function dayList(days: readonly Weekday[]): string {
  const names = messages().checkIns.reminders.weekdays
  return days.map((day) => names[day - 1]).join(', ')
}

/** "every day", "on Mon, Thu", "every 2 days from 07/12/2026", … */
export function describeSchedule(schedule: CheckInSchedule): string {
  const t = messages().checkIns.reminders.describe
  switch (schedule.kind) {
    case 'daily':
      return t.daily
    case 'weekdays':
      return t.weekdays(dayList(schedule.days))
    case 'everyNDays':
      return t.everyNDays(schedule.every, formatDateDMY(schedule.from))
    case 'everyNWeeks':
      return t.everyNWeeks(schedule.every, dayList(schedule.days), formatDateDMY(schedule.from))
    case 'monthDays':
      return t.monthDays(schedule.days.join(', '))
  }
}

/** "08:00, 20:00, every day · buttons: 1 2 3 4 5". */
export function describeReminder(reminder: CheckInReminder, habit: Habit): string {
  const t = messages().checkIns
  const buttons = checkInButtons(reminder, habit, t.done).map((button) => button.label).join(' ')
  return t.reminders.summary([...reminder.times].sort().join(', '), describeSchedule(reminder.schedule), buttons)
}

/** dd/mm/yyyy HH:mm in the given timezone (default: this phone's). */
export function localText(utcMs: number, timezone: string = getDeviceTimezone()): string {
  const local = utcToLocalDateTime(new Date(utcMs).toISOString(), timezone)
  return `${formatDateDMY(local.slice(0, 10))} ${local.slice(11, 16)}`
}
