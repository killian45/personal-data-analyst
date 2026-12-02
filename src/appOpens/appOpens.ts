/**
 * App usage log (user decision 2026-11-29): each time the app is opened or
 * reloaded, or comes back to the screen after at least 5 minutes away, an
 * entry "1" is added to the automatic number habit "App opened", with the
 * kind of device (Android app / browser) as its comment and source "app".
 * Its daily total is the number of openings per day (Dashboard, Analysis,
 * Personal Data Log), synchronised and backed up like any habit.
 *
 * How it stays safe with several synchronised devices:
 * - An opening is first noted on this device (localStorage, survives a
 *   restart), with its own identifier.
 * - It is written to the database later (flushOpenings), and on a device
 *   that syncs only after a successful sync round, so the habit created by
 *   another device has arrived and is reused instead of a second one.
 * - The habit is found through the synchronised setting
 *   "appOpens.habitId". If the user archived or deleted it, recording
 *   stops (the noted openings are then discarded: the user chose to stop).
 * - The identifier is the entry's externalId: an opening is never saved
 *   twice (crash between saving and forgetting, two tabs).
 */

import { db } from '../database/db'
import { createEntries } from '../database/entries'
import { createHabit } from '../database/habits'
import { getSettingValue, putSetting } from '../database/settings'
import type { Habit } from '../database/types'
import { messages } from '../i18n'
import { isValidTimezone } from '../time/time'

export const PENDING_OPENINGS_KEY = 'pda.appOpens.pending'
export const APP_OPENS_HABIT_KEY = 'appOpens.habitId'
/** Coming back after at least this long away counts as an opening. */
export const RETURN_AFTER_MS = 5 * 60 * 1000
/** Most openings kept while they cannot be written (the oldest go first). */
export const MAX_PENDING_OPENINGS = 5000
const HABIT_COLOR = '#64748b'

export type OpeningDevice = 'android' | 'web'

export interface PendingOpening {
  id: string
  /** UTC instant. */
  at: string
  /** IANA timezone of the device at that moment. */
  timezone: string
  device: OpeningDevice
}

// ---------------------------------------------------------------------------
// Openings noted on this device

function isPendingOpening(value: unknown): value is PendingOpening {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === 'string' && v.id.length > 0 && v.id.length <= 200 &&
    typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) &&
    typeof v.timezone === 'string' && isValidTimezone(v.timezone) &&
    (v.device === 'android' || v.device === 'web')
  )
}

export function readPendingOpenings(): PendingOpening[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(PENDING_OPENINGS_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter(isPendingOpening) : []
  } catch {
    return []
  }
}

function writePendingOpenings(list: readonly PendingOpening[]): void {
  try {
    if (list.length === 0) globalThis.localStorage?.removeItem(PENDING_OPENINGS_KEY)
    else globalThis.localStorage?.setItem(PENDING_OPENINGS_KEY, JSON.stringify(list))
  } catch (caught) {
    console.error('Could not keep the app openings:', caught)
  }
}

/** Notes one opening on this device. */
export function noteOpening(opening: PendingOpening): void {
  const list = [...readPendingOpenings(), opening]
  if (list.length > MAX_PENDING_OPENINGS) {
    console.warn(`App usage log: more than ${MAX_PENDING_OPENINGS} openings waiting; the oldest are dropped.`)
  }
  writePendingOpenings(list.slice(-MAX_PENDING_OPENINGS))
}

/**
 * The "5 minutes away" rule. hidden(): the app left the screen;
 * visible(): it is back — true when that counts as an opening.
 */
export function createReturnTracker(nowMs: () => number = () => Date.now()) {
  let hiddenAt: number | null = null
  return {
    hidden(): void {
      hiddenAt ??= nowMs()
    },
    visible(): boolean {
      const counts = hiddenAt !== null && nowMs() - hiddenAt >= RETURN_AFTER_MS
      hiddenAt = null
      return counts
    },
  }
}

// ---------------------------------------------------------------------------
// Writing the openings into the "App opened" habit

export interface FlushResult {
  saved: number
  createdHabit: boolean
  /** Openings discarded because the user archived or deleted the habit. */
  discarded: number
  /** Nothing written yet: the habit named by the setting has not arrived by sync. */
  waiting: boolean
}

/**
 * The id of the "App opened" habit, or null before it exists. Data
 * Logging does not show it: the app enters its values itself.
 */
export function getAppOpensHabitId(): Promise<string | null> {
  return getSettingValue(APP_OPENS_HABIT_KEY)
}

type HabitLookup = { kind: 'ready'; habit: Habit; created: boolean } | { kind: 'waiting' } | { kind: 'stopped' }

async function findOrCreateHabit(): Promise<HabitLookup> {
  return db.transaction('rw', db.habits, db.settings, async () => {
    const id = await getSettingValue(APP_OPENS_HABIT_KEY)
    if (id !== null) {
      const habit = await db.habits.get(id)
      if (!habit) return { kind: 'waiting' } as const
      if (habit.deletedAt !== null || habit.archived || habit.type !== 'number') return { kind: 'stopped' } as const
      return { kind: 'ready', habit, created: false } as const
    }
    const habit = await createHabit({
      name: messages().appOpens.habitName,
      type: 'number',
      unit: null,
      labelOptions: null,
      color: HABIT_COLOR,
      dailyAggregation: 'sum',
      target: null,
    })
    await putSetting(APP_OPENS_HABIT_KEY, habit.id)
    return { kind: 'ready', habit, created: true } as const
  })
}

async function flushNow(): Promise<FlushResult> {
  const pending = readPendingOpenings()
  const none: FlushResult = { saved: 0, createdHabit: false, discarded: 0, waiting: false }
  if (pending.length === 0) return none

  const lookup = await findOrCreateHabit()
  const processed = new Set(pending.map((p) => p.id))
  const forget = () => writePendingOpenings(readPendingOpenings().filter((p) => !processed.has(p.id)))

  if (lookup.kind === 'waiting') return { ...none, waiting: true }
  if (lookup.kind === 'stopped') {
    forget()
    return { ...none, discarded: pending.length }
  }

  const habit = lookup.habit
  const saved = new Set(
    (await db.entries.where('habitId').equals(habit.id).toArray()).map((entry) => entry.externalId).filter((id) => id !== null),
  )
  const device = messages().appOpens.device
  const toSave = pending.filter((p) => !saved.has(p.id))
  if (toSave.length > 0) {
    await createEntries(
      toSave.map((p) => ({
        habitId: habit.id,
        value: 1,
        occurredStart: p.at,
        timezone: p.timezone,
        comment: device[p.device],
        origin: { source: 'app', externalId: p.id },
      })),
    )
  }
  forget()
  return { saved: toSave.length, createdHabit: lookup.created, discarded: 0, waiting: false }
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Writes the noted openings. One at a time in this page, and across tabs
 * when the browser offers locks. The caller decides when (after sync).
 */
export function flushOpenings(): Promise<FlushResult> {
  const run = () => {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks
    return locks ? locks.request('pda-app-opens', flushNow) : flushNow()
  }
  const next = queue.then(run, run)
  queue = next.catch(() => undefined)
  return next
}
