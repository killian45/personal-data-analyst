import { db } from '../database/db'
import type { Habit } from '../database/types'

import { applyCheckInSettings } from './checkInConfig'
import { loadCheckInSettings, remindersOf } from './checkInSettings'
import type { CheckInReminder, CheckInSettings } from './checkInSettings'

/**
 * The settings with one habit's reminders replaced by `reminders` (in
 * this order); other habits' reminders unchanged and in place. Pure.
 */
export function withHabitReminders(settings: CheckInSettings, habitId: string, reminders: readonly CheckInReminder[]): CheckInSettings {
  const mine = reminders.map((reminder) => ({ ...reminder, habitId }))
  const others = settings.reminders.filter((reminder) => reminder.habitId !== habitId)
  return { ...settings, reminders: [...others, ...mine] }
}

/**
 * Saved with the habit form (Android app): replaces this habit's reminders
 * on this device and updates the phone. Also run when nothing changed but
 * the habit has reminders, so a renamed habit's notification title follows.
 * Returns the next check-in time (UTC ms), null, or 'unchanged' when there
 * was nothing to do. Taps waiting on the phone are never touched.
 */
export async function saveHabitReminders(habit: Habit, reminders: readonly CheckInReminder[]): Promise<number | null | 'unchanged'> {
  const settings = loadCheckInSettings()
  if (remindersOf(settings, habit.id).length === 0 && reminders.length === 0) return 'unchanged'
  const next = withHabitReminders(settings, habit.id, reminders)
  const habits = new Map((await db.habits.toArray()).map((item) => [item.id, item]))
  habits.set(habit.id, habit)
  return applyCheckInSettings(next, habits)
}
