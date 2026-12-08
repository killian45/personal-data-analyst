import type { Habit } from '../database/types'
import { messages } from '../i18n'

import { configureCheckIns } from './checkInPlugin'
import type { NativeCheckInConfig } from './checkInPlugin'
import { checkInButtons, checkInHabits, saveCheckInSettings } from './checkInSettings'
import type { CheckInSettings } from './checkInSettings'

/**
 * What the phone stores to show check-ins while the app is closed: one
 * item per reminder of an active habit that can be checked in (a reminder
 * of an archived or deleted habit is kept in the settings but not sent).
 * Pure.
 */
export function nativeCheckInConfig(settings: CheckInSettings, habits: ReadonlyMap<string, Habit>): NativeCheckInConfig {
  const t = messages().checkIns
  return {
    enabled: settings.enabled,
    channelName: t.notification.channel,
    items: settings.reminders.flatMap((reminder) => {
      const habit = habits.get(reminder.habitId)
      if (!habit || checkInHabits([habit]).length === 0) return []
      const buttons = checkInButtons(reminder, habit, t.done)
      if (buttons.length === 0) return []
      return [{
        reminderId: reminder.id,
        habitId: habit.id,
        times: reminder.times,
        schedule: reminder.schedule,
        buttons,
        title: t.notification.title(habit.name),
        text: habit.type === 'checkbox' ? t.notification.doneText : t.notification.text,
      }]
    }),
  }
}

/**
 * Saves the settings on this device and on the phone; returns the next
 * check-in time (UTC ms) or null. Unsaved taps on the phone are never
 * touched by this.
 */
export async function applyCheckInSettings(settings: CheckInSettings, habits: ReadonlyMap<string, Habit>): Promise<number | null> {
  saveCheckInSettings(settings)
  return configureCheckIns(nativeCheckInConfig(settings, habits))
}
