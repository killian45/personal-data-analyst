import { db } from '../database/db'
import { createEntries, type CreateEntryInput } from '../database/entries'
import type { Habit } from '../database/types'
import { isValidTimezone } from '../time/time'

import { externalIdFor } from './checkInEntry'

/**
 * Check-ins (Phase 2, 2026-12-03/04): a tapped notification button is
 * first saved on the phone (one JSON line, CheckInTapReceiver.java). The
 * app turns each line into an ordinary entry of its habit:
 *
 * - value and moment of the tap (not of the import), with the phone's
 *   timezone at that moment;
 * - source "app" and externalId "checkin:<tap id>" (shown as "Check-in"
 *   in History). The externalId means a tap is never saved twice: two app
 *   starts, two syncs, or a crash between saving and cleaning up;
 * - a line is removed from the phone only after its entry is in the
 *   database (or it was already there);
 * - a line that cannot be saved (unreadable, habit deleted or archived,
 *   value not allowed) stays on the phone and is reported, never dropped:
 *   the user saves it into another habit or discards it.
 */

export interface CheckInTap {
  id: string
  /** UTC ISO instant of the tap. */
  at: string
  timezone: string
  habitId: string
  value: number | string | boolean
}

export type CheckInProblemReason = 'unreadable' | 'habitMissing' | 'habitArchived' | 'wrongHabitType' | 'valueNotAllowed'

export interface CheckInProblem {
  line: string
  reason: CheckInProblemReason
  tap: CheckInTap | null
}

export interface CheckInPlan {
  toSave: { line: string; input: CreateEntryInput }[]
  /** Lines whose entry is already in the database (only the phone copy is left). */
  alreadySaved: string[]
  problems: CheckInProblem[]
}

/** Reads one saved line; null when it is not a complete tap. */
export function parseTapLine(line: string): CheckInTap | null {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || raw.id.length === 0 || externalIdFor(raw.id).length > 200) return null
  if (typeof raw.at !== 'number' || !Number.isFinite(raw.at)) return null
  const at = new Date(raw.at)
  if (Number.isNaN(at.getTime())) return null
  if (!isValidTimezone(raw.timezone)) return null
  if (typeof raw.habitId !== 'string' || raw.habitId.length === 0) return null
  const tapValue = raw.value
  if (!(typeof tapValue === 'number' && Number.isFinite(tapValue)) && typeof tapValue !== 'string' && typeof tapValue !== 'boolean') return null
  return { id: raw.id, at: at.toISOString(), timezone: raw.timezone, habitId: raw.habitId, value: tapValue }
}

function valueProblem(tap: CheckInTap, habit: Habit | undefined): CheckInProblemReason | null {
  if (!habit || habit.deletedAt !== null) return 'habitMissing'
  if (habit.archived) return 'habitArchived'
  if (habit.type === 'number') return typeof tap.value === 'number' ? null : 'valueNotAllowed'
  if (habit.type === 'label') return typeof tap.value === 'string' && habit.labelOptions.includes(tap.value) ? null : 'valueNotAllowed'
  if (habit.type === 'checkbox') return typeof tap.value === 'boolean' ? null : 'valueNotAllowed'
  return 'wrongHabitType'
}

/**
 * Pure: sorts the phone's lines into entries to save, lines already saved
 * and problems. `into` saves the given lines into another habit instead of
 * the one recorded at the tap (the user's choice for problem lines).
 */
export function planCheckInImport(
  lines: readonly string[],
  habits: ReadonlyMap<string, Habit>,
  savedExternalIds: ReadonlySet<string>,
  into?: { habit: Habit; lines: ReadonlySet<string> },
): CheckInPlan {
  const plan: CheckInPlan = { toSave: [], alreadySaved: [], problems: [] }
  const seen = new Set<string>()
  for (const line of lines) {
    const tap = parseTapLine(line)
    if (!tap) {
      plan.problems.push({ line, reason: 'unreadable', tap: null })
      continue
    }
    const externalId = externalIdFor(tap.id)
    if (savedExternalIds.has(externalId) || seen.has(externalId)) {
      plan.alreadySaved.push(line)
      continue
    }
    const habit = into?.lines.has(line) ? into.habit : habits.get(tap.habitId)
    const problem = valueProblem(tap, habit)
    if (problem || !habit) {
      plan.problems.push({ line, reason: problem ?? 'habitMissing', tap })
      continue
    }
    seen.add(externalId)
    plan.toSave.push({
      line,
      input: {
        habitId: habit.id,
        value: tap.value,
        occurredStart: tap.at,
        timezone: tap.timezone,
        comment: null,
        origin: { source: 'app', externalId },
      },
    })
  }
  return plan
}

/** What the import needs from the phone (replaced in tests). */
export interface CheckInPhone {
  readTapLines(): Promise<string[]>
  removeTapLines(lines: readonly string[]): Promise<void>
}

async function phone(): Promise<CheckInPhone> {
  return import('./checkInPlugin')
}

async function planFromDatabase(lines: readonly string[], into?: { habitId: string; lines: ReadonlySet<string> }): Promise<CheckInPlan> {
  const habits = new Map((await db.habits.toArray()).map((habit) => [habit.id, habit]))
  const ids = lines.map(parseTapLine).filter((tap): tap is CheckInTap => tap !== null).map((tap) => externalIdFor(tap.id))
  // Deleted entries count too: a check-in the user deleted is not brought back.
  const saved = new Set(
    ids.length === 0 ? [] : (await db.entries.where('externalId').anyOf(ids).toArray()).map((entry) => entry.externalId ?? ''),
  )
  const target = into ? habits.get(into.habitId) : undefined
  return planCheckInImport(lines, habits, saved, target && into ? { habit: target, lines: into.lines } : undefined)
}

export interface CheckInImportResult {
  saved: number
  problems: CheckInProblem[]
}

async function run(into?: { habitId: string; lines: ReadonlySet<string> }, device?: CheckInPhone): Promise<CheckInImportResult> {
  const source = device ?? (await phone())
  const lines = await source.readTapLines()
  if (lines.length === 0) return { saved: 0, problems: [] }
  const plan = await planFromDatabase(lines, into)
  // All entries together or none (one transaction).
  if (plan.toSave.length > 0) await createEntries(plan.toSave.map((item) => item.input))
  // Only now: the phone copy of what is safely in the database.
  await source.removeTapLines([...plan.toSave.map((item) => item.line), ...plan.alreadySaved])
  return { saved: plan.toSave.length, problems: plan.problems }
}

let queue: Promise<unknown> = Promise.resolve()

/** One import at a time in this page (start, return to the screen, Settings). */
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task)
  queue = next.catch(() => undefined)
  return next
}

/** Saves the taps waiting on the phone as entries. */
export function importCheckIns(device?: CheckInPhone): Promise<CheckInImportResult> {
  return serial(() => run(undefined, device))
}

/** Saves problem lines into the habit the user chose (other lines are imported as usual). */
export function saveCheckInsInto(habitId: string, lines: readonly string[], device?: CheckInPhone): Promise<CheckInImportResult> {
  return serial(() => run({ habitId, lines: new Set(lines) }, device))
}

/** The user chose to discard these lines (they were reported as problems). */
export function discardCheckIns(lines: readonly string[], device?: CheckInPhone): Promise<void> {
  return serial(async () => {
    const source = device ?? (await phone())
    await source.removeTapLines(lines)
  })
}
