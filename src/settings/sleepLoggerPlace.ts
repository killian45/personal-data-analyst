import { getSettingValue, putSetting } from '../database/settings'

/**
 * Place of the sleep logger among the habits on the Log page (user request
 * 2026-12-02: movable, last by default). Stored in the synced setting
 * "logging.sleepPlace": "end", or the number of habits shown before it
 * ("0" = first). Missing or unreadable = "end".
 *
 * A number (not "after habit X"), so moving a habit never carries the
 * sleep logger along. "end" keeps it last even when habits are added.
 */

export const SLEEP_PLACE_KEY = 'logging.sleepPlace'

export type SleepPlace = number | 'end'

export function parseSleepPlace(text: string | null): SleepPlace {
  if (text === null || !/^\d{1,4}$/.test(text)) return 'end'
  return Number(text)
}

/** How many of the `count` shown habits come before the sleep logger. */
export function sleepLoggerIndex(place: SleepPlace, count: number): number {
  return place === 'end' ? count : Math.min(place, count)
}

/** The place after moving up (-1) or down (+1); at the bottom it becomes "end". */
export function movedSleepPlace(place: SleepPlace, count: number, direction: -1 | 1): SleepPlace {
  const index = Math.max(0, Math.min(count, sleepLoggerIndex(place, count) + direction))
  return index >= count ? 'end' : index
}

export async function loadSleepPlace(): Promise<SleepPlace> {
  return parseSleepPlace(await getSettingValue(SLEEP_PLACE_KEY))
}

export async function saveSleepPlace(place: SleepPlace): Promise<void> {
  await putSetting(SLEEP_PLACE_KEY, String(place))
}
