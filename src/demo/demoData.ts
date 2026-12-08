import type { PersonalDataDatabase } from '../database/db'
import { newEntryRecord } from '../database/entries'
import { buildSleepDedupeKey } from '../database/sleepSessions'
import { initialSyncFields, nextSyncFields } from '../database/sync'
import type { Entry, Habit, SleepSession } from '../database/types'
import { validateHabitDefinition } from '../database/validation'
import type { HabitDefinitionInput } from '../database/validation'
import { messages } from '../i18n'
import { EMPTY_DAY_RULES_KEY, parseEmptyDayRules, serializeEmptyDayRules } from '../habits/emptyDays'
import type { EmptyDayRule } from '../habits/emptyDays'

import { generateDemoData } from './demoGenerator'
import type { DemoHabitKey } from './demoGenerator'

/**
 * Demo data on this device (Phase 4, spec "Starter habits and demo data",
 * user decisions 2026-12-04). No database change: demo records are the
 * habits, entries and nights whose identifier starts with "demo-". The tag
 * travels with the record (database, backups) and needs no setting.
 *
 * - Created only on a device without habits, entries or nights.
 * - While any demo record exists, sync is paused (src/sync/engine.ts).
 * - Removal deletes demo records for good (they were never uploaded);
 *   real entries logged into a demo habit move to a new habit of the same
 *   name, so nothing real is lost.
 */

export const DEMO_ID_PREFIX = 'demo-'

/** Endings given to demo habit names in each language, removed when a demo habit is kept. */
const DEMO_NAME_ENDINGS = [' (demo)', ' (démo)']

export function isDemoId(id: string): boolean {
  return id.startsWith(DEMO_ID_PREFIX)
}

function demoId(): string {
  return `${DEMO_ID_PREFIX}${crypto.randomUUID()}`
}

export class DemoRefusedError extends Error {}

/** Whether the device has any habit, entry or night (deleted ones included). */
export async function deviceHasData(db: PersonalDataDatabase): Promise<boolean> {
  return (await db.habits.count()) > 0 || (await db.entries.count()) > 0 || (await db.sleepSessions.count()) > 0
}

/** Whether any demo record is on this device. */
export async function hasDemoData(db: PersonalDataDatabase): Promise<boolean> {
  for (const table of [db.habits, db.entries, db.sleepSessions] as const) {
    if ((await table.where('id').startsWith(DEMO_ID_PREFIX).count()) > 0) return true
  }
  return false
}

function demoHabitDefinitions(): Record<DemoHabitKey, HabitDefinitionInput> {
  const names = messages().demo.habits
  return {
    mood: { name: names.mood, type: 'number', unit: null, dailyAggregation: 'mean' },
    water: { name: names.water, type: 'number', unit: 'ml', dailyAggregation: 'sum' },
    exercise: { name: names.exercise, type: 'stopwatch' },
    meditated: { name: names.meditated, type: 'checkbox' },
  }
}

/**
 * Creates the demo habits, entries and nights in one transaction (all or
 * nothing). Refuses on a device that already has data.
 */
export async function createDemoData(db: PersonalDataDatabase, today: string, timezone: string): Promise<{ habits: number; entries: number; nights: number }> {
  const data = generateDemoData(today, timezone)
  const now = new Date().toISOString()
  return db.transaction('rw', db.habits, db.entries, db.sleepSessions, async () => {
    if (await deviceHasData(db)) throw new DemoRefusedError('This device already has data.')

    const habits = new Map<DemoHabitKey, Habit>()
    let sortOrder = 0
    for (const [key, input] of Object.entries(demoHabitDefinitions()) as [DemoHabitKey, HabitDefinitionInput][]) {
      habits.set(key, {
        id: demoId(),
        ...validateHabitDefinition(input),
        archived: false,
        sortOrder: sortOrder++,
        ...initialSyncFields(),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      } as Habit)
    }

    const entries: Entry[] = data.entries.map((item) => {
      const habit = habits.get(item.habit) as Habit
      return newEntryRecord(habit, { id: demoId(), value: item.value, occurredStart: item.occurredStart, occurredEnd: item.occurredEnd, timezone }, now)
    })

    const nights: SleepSession[] = data.nights.map((night) => {
      const id = demoId()
      return {
        id,
        source: 'manual',
        externalId: null,
        sourceApp: null,
        dedupeKey: buildSleepDedupeKey({ source: 'manual', id, externalId: null, startUtc: night.startUtc, endUtc: night.endUtc }),
        startUtc: night.startUtc,
        endUtc: night.endUtc,
        timezone,
        startOffsetMinutes: null,
        endOffsetMinutes: null,
        stages: [],
        reportedSleepMs: null,
        comment: null,
        importedAt: null,
        metadata: null,
        ...initialSyncFields(),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
    })

    await db.habits.bulkAdd([...habits.values()])
    await db.entries.bulkAdd(entries)
    await db.sleepSessions.bulkAdd(nights)
    return { habits: habits.size, entries: entries.length, nights: nights.length }
  })
}

export interface DemoRemoval {
  habits: number
  entries: number
  nights: number
  /** Demo habits that held real entries: kept as new habits (their new names). */
  keptHabits: string[]
}

function realName(name: string): string {
  const ending = DEMO_NAME_ENDINGS.find((item) => name.endsWith(item))
  return ending ? name.slice(0, -ending.length) : name
}

/**
 * Removes the demo habits' "empty day counts as 0" rules (a rule of a demo
 * habit kept for its real entries moves to the kept habit). An unreadable
 * value is left untouched.
 */
async function removeDemoEmptyDayRules(db: PersonalDataDatabase, moved: ReadonlyMap<string, string>, now: string): Promise<void> {
  const record = await db.settings.get(EMPTY_DAY_RULES_KEY)
  if (!record || record.deletedAt !== null) return
  const rules = parseEmptyDayRules(record.value)
  if (rules === null) return

  const next: Record<string, EmptyDayRule> = {}
  let changed = false
  for (const [habitId, rule] of Object.entries(rules)) {
    if (!isDemoId(habitId)) {
      next[habitId] = rule
      continue
    }
    changed = true
    const keptId = moved.get(habitId)
    if (keptId) next[keptId] = rule
  }
  if (!changed) return
  await db.settings.put({ ...record, value: serializeEmptyDayRules(next), ...nextSyncFields(record), updatedAt: now })
}

/**
 * Deletes every demo record in one transaction. Real entries of a demo
 * habit (and its running stopwatch) move to a new habit of the same name
 * without "(demo)"; every other record is untouched.
 */
export async function removeDemoData(db: PersonalDataDatabase): Promise<DemoRemoval> {
  return db.transaction('rw', [db.habits, db.entries, db.sleepSessions, db.activeTimers, db.settings], async () => {
    const demoHabits = await db.habits.where('id').startsWith(DEMO_ID_PREFIX).toArray()
    // Habit ids whose "empty day counts as 0" rule moves to the kept habit.
    const movedRules = new Map<string, string>()
    const demoEntryIds = await db.entries.where('id').startsWith(DEMO_ID_PREFIX).primaryKeys()
    const demoNightIds = await db.sleepSessions.where('id').startsWith(DEMO_ID_PREFIX).primaryKeys()
    await db.entries.bulkDelete(demoEntryIds)
    await db.sleepSessions.bulkDelete(demoNightIds)

    const now = new Date().toISOString()
    const keptHabits: string[] = []
    for (const habit of demoHabits) {
      const realEntries = await db.entries.where('habitId').equals(habit.id).toArray()
      const timer = await db.activeTimers.get(habit.id)
      if (realEntries.length > 0 || timer) {
        const kept = { ...habit, id: crypto.randomUUID(), name: realName(habit.name), ...initialSyncFields(), createdAt: now, updatedAt: now } as Habit
        await db.habits.add(kept)
        // Changed locally: "pending", uploaded under the new habit once sync runs again.
        await db.entries.bulkPut(realEntries.map((entry) => ({ ...entry, habitId: kept.id, ...nextSyncFields(entry), updatedAt: now })))
        if (timer) {
          await db.activeTimers.delete(habit.id)
          await db.activeTimers.add({ ...timer, habitId: kept.id })
        }
        keptHabits.push(kept.name)
        movedRules.set(habit.id, kept.id)
      }
    }
    await db.habits.bulkDelete(demoHabits.map((habit) => habit.id))
    await removeDemoEmptyDayRules(db, movedRules, now)
    return { habits: demoHabits.length, entries: demoEntryIds.length, nights: demoNightIds.length, keptHabits }
  })
}

/**
 * Measures ticked on the review sheet that "Try with demo data" opens:
 * sleep duration and every demo habit with a measure (label and text
 * habits have none). Keeps what was already ticked.
 */
export function demoReviewMeasureIds(habits: readonly Pick<Habit, 'id' | 'type'>[], alreadyTicked: readonly string[]): string[] {
  const demo = habits.filter((habit) => isDemoId(habit.id) && habit.type !== 'label' && habit.type !== 'text').map((habit) => `habit:${habit.id}`)
  return [...new Set([...alreadyTicked, 'sleep:duration', ...demo])]
}
