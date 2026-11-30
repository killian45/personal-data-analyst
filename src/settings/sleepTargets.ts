import { parseTime24 } from '../logging/dateTimeInput'

/**
 * Sleep targets stored by app versions before 2026-11-25 (goals replaced
 * them, docs/GOALS_PLAN.md). No longer set, shown or used; the stored
 * values are kept, and still checked in backups and sync:
 *
 * - "target.sleepDuration": duration "H:MM" (e.g. "7:30" = 7 h 30 min)
 * - "target.bedtime":       clock time "HH:mm"
 * - "target.wakeTime":      clock time "HH:mm"
 */

export const SLEEP_TARGET_KEYS = {
  sleepDuration: 'target.sleepDuration',
  bedtime: 'target.bedtime',
  wakeTime: 'target.wakeTime',
} as const

const DURATION = /^(\d{1,2})(?:[:hH.](\d{2}))?$/

/**
 * Reads a duration typed as "7:30", "7h30" or "8" (hours) and returns
 * minutes, or null if invalid. Between 0:01 and 23:59.
 */
export function parseDurationHM(text: string): number | null {
  const match = DURATION.exec(text.trim())

  if (!match) {
    return null
  }

  const hours = Number(match[1])
  const minutes = match[2] === undefined ? 0 : Number(match[2])
  const total = hours * 60 + minutes

  return minutes <= 59 && total >= 1 && total < 24 * 60 ? total : null
}

/** Formats minutes as "H:MM". */
export function formatDurationHM(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** True when `value` is valid for the target setting `key`. */
export function isValidSleepTargetValue(key: string, value: string): boolean {
  if (key === SLEEP_TARGET_KEYS.sleepDuration) {
    return parseDurationHM(value) !== null && formatDurationHM(parseDurationHM(value) ?? 0) === value
  }

  if (key === SLEEP_TARGET_KEYS.bedtime || key === SLEEP_TARGET_KEYS.wakeTime) {
    return parseTime24(value) === value
  }

  return true
}

/**
 * Places a clock target on the continuous after-midnight axis:
 * - bedtime: before 12:00 counts as after midnight (00:30 → 24.5);
 * - wake time: before 20:00 counts as the next morning (07:00 → 31.0).
 */
export function clockTargetToAxisHours(time: string, kind: 'bedtime' | 'wakeTime'): number {
  const [hours, minutes] = time.split(':').map(Number)
  const value = hours + minutes / 60
  const nextDayBefore = kind === 'bedtime' ? 12 : 20

  return value < nextDayBefore ? value + 24 : value
}
