import type { Entry, Habit } from '../database/types'
import { allowsEmptyDayRule, emptyDayWindow, fillEmptyDays } from '../habits/emptyDays'
import type { EmptyDayOptions } from '../habits/emptyDays'
import { resolveDisplayZone } from '../settings/displayTimezone'
import type { DisplayTimezone } from '../settings/displayTimezone'
import type { Night } from '../sleep/engine/processSleep'
import { activeDurationMs } from '../stopwatch/duration'
import type { Observation } from '../stats/subjects'
import { formatInTimezone } from '../time/time'

/**
 * Turns records into one value per day for the dashboard. Pure functions.
 *
 * Days are local dates in the display timezone setting (the same dates as
 * in the Personal Data Log). Days without records are simply absent: they
 * are missing, never zero — except a habit whose "A day with no entry
 * counts as 0" rule is on (see habitDailyObservations).
 */

const HOUR_MS = 3_600_000

export interface SleepObservations {
  /** Sleep duration per night, in hours. */
  sleepDuration: Observation[]
  /** Time in bed per night, in hours. */
  timeInBed: Observation[]
  /** Bedtime per night on the continuous axis (hours). */
  bedtime: Observation[]
  /** Wake time per night on the continuous axis (hours). */
  wakeTime: Observation[]
}

/** One observation per night, dated by the night date (§7.2). */
export function sleepObservations(nights: readonly Night[]): SleepObservations {
  return {
    sleepDuration: nights.map((night) => ({ date: night.nightDate, value: night.sleepMs / HOUR_MS })),
    timeInBed: nights.map((night) => ({ date: night.nightDate, value: night.timeInBedMs / HOUR_MS })),
    bedtime: nights.map((night) => ({ date: night.nightDate, value: night.bedtimeHours })),
    wakeTime: nights.map((night) => ({ date: night.nightDate, value: night.wakeHours })),
  }
}

/** Local date of an entry in the display timezone. */
export function entryDate(entry: Entry, displayTimezone: DisplayTimezone, deviceTimezone?: string): string {
  return formatInTimezone(
    entry.occurredStart,
    resolveDisplayZone(displayTimezone, entry.timezone, deviceTimezone),
    'yyyy-MM-dd',
  )
}

/**
 * Daily values of a numeric habit:
 * - number: total or average of the day's values (habit setting);
 * - stopwatch: total active time of the sessions started that day, in hours;
 * - checkbox: 1 if at least one Done entry, else 0.
 * Label and text habits have no numeric daily value (counts only).
 *
 * Deleted entries and entries of other habits are ignored. Days without
 * an entry are absent, except where the habit's "A day with no entry
 * counts as 0" rule is on: then they are 0 with `filled: true`
 * (src/habits/emptyDays.ts). This is the ONLY place the rule is applied,
 * so every screen shows the same figures; `emptyDays` is required so no
 * caller can forget it.
 */
export function habitDailyObservations(
  habit: Habit,
  entries: readonly Entry[],
  displayTimezone: DisplayTimezone,
  emptyDays: EmptyDayOptions,
  deviceTimezone?: string,
): Observation[] {
  const daily = habitDailyValues(habit, entries, displayTimezone, deviceTimezone)
  if (habit.type === 'label' || habit.type === 'text' || !allowsEmptyDayRule(habit)) return daily

  const lastEntryDate = daily.length > 0 ? daily[daily.length - 1].date : null
  const window = emptyDayWindow(emptyDays.rules[habit.id], habit, emptyDays.today, lastEntryDate)
  return fillEmptyDays(daily, window)
}

/** The daily values from the entries alone (days without an entry absent). */
function habitDailyValues(
  habit: Habit,
  entries: readonly Entry[],
  displayTimezone: DisplayTimezone,
  deviceTimezone?: string,
): Observation[] {
  if (habit.type === 'label' || habit.type === 'text') {
    return []
  }

  const byDay = new Map<string, number[]>()

  for (const entry of entries) {
    if (entry.habitId !== habit.id || entry.deletedAt !== null) {
      continue
    }

    let value: number

    if (entry.habitType === 'number') {
      value = entry.value
    } else if (entry.habitType === 'stopwatch') {
      value = activeDurationMs(entry.value.segments) / HOUR_MS
    } else if (entry.habitType === 'checkbox') {
      value = entry.value ? 1 : 0
    } else {
      continue
    }

    const date = entryDate(entry, displayTimezone, deviceTimezone)
    byDay.set(date, [...(byDay.get(date) ?? []), value])
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, values]) => {
      let value: number

      if (habit.type === 'checkbox') {
        value = values.some((item) => item === 1) ? 1 : 0
      } else if (habit.type === 'number' && habit.dailyAggregation === 'mean') {
        value = values.reduce((sum, item) => sum + item, 0) / values.length
      } else {
        value = values.reduce((sum, item) => sum + item, 0)
      }

      return { date, value }
    })
}

/**
 * Each label of a label habit as its own daily series, for Analysis (user
 * request 2026-12-02): the number of entries with that label on the day.
 * Only days on which the habit was logged at all have a value: a day with
 * other labels gives 0 for this one, a day without any entry of the habit
 * is missing (never 0). Labels in the habit's options come first, in their
 * order, then any older label found only in entries.
 */
export function labelDailyCounts(
  habit: Habit,
  entries: readonly Entry[],
  displayTimezone: DisplayTimezone,
  deviceTimezone?: string,
): { label: string; daily: Observation[] }[] {
  if (habit.type !== 'label') return []
  const values = habitTextValues(habit, entries, displayTimezone, deviceTimezone)
  const days = [...new Set(values.map((item) => item.date))].sort()
  const seen = [...new Set(values.map((item) => item.value))].filter((value) => !habit.labelOptions.includes(value)).sort()
  return [...habit.labelOptions, ...seen].map((label) => {
    const counts = new Map(days.map((date) => [date, 0]))
    for (const item of values) if (item.value === label) counts.set(item.date, (counts.get(item.date) ?? 0) + 1)
    return { label, daily: days.map((date) => ({ date, value: counts.get(date) ?? 0 })) }
  })
}

/** Values (as text) of a label or text habit's entries, with their dates. */
export function habitTextValues(
  habit: Habit,
  entries: readonly Entry[],
  displayTimezone: DisplayTimezone,
  deviceTimezone?: string,
): { date: string; value: string }[] {
  return entries
    .filter((entry) => entry.habitId === habit.id && entry.deletedAt === null)
    .filter((entry) => entry.habitType === 'label' || entry.habitType === 'text')
    .map((entry) => ({ date: entryDate(entry, displayTimezone, deviceTimezone), value: String(entry.value) }))
}
