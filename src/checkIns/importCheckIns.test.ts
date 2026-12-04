import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { db } from '../database/db'
import { createHabit, deleteHabit, setHabitArchived } from '../database/habits'
import { deleteEntry } from '../database/entries'
import type { Habit } from '../database/types'
import { isCheckInEntry } from './checkInEntry'
import { discardCheckIns, importCheckIns, parseTapLine, planCheckInImport, saveCheckInsInto, type CheckInPhone } from './importCheckIns'

// Made-up taps only. 03/12/2026 19:00:00Z = 20:00 in Paris.
const AT = Date.UTC(2026, 11, 3, 19, 0, 0)
const tap = (fields: Record<string, unknown>) =>
  JSON.stringify({ id: 'tap-1', at: AT, timezone: 'Europe/Paris', habitId: 'mood', value: 3, label: '3', button: 2, ...fields })

/** A phone whose saved lines live in memory. */
function fakePhone(lines: string[]): CheckInPhone & { lines: string[] } {
  const phone = {
    lines: [...lines],
    readTapLines: async () => [...phone.lines],
    removeTapLines: async (remove: readonly string[]) => {
      phone.lines = phone.lines.filter((line) => !remove.includes(line))
    },
  }
  return phone
}

describe('parseTapLine', () => {
  it('reads a tap: UTC instant, timezone of the tap, value as written', () => {
    expect(parseTapLine(tap({}))).toEqual({ id: 'tap-1', at: '2026-12-03T19:00:00.000Z', timezone: 'Europe/Paris', habitId: 'mood', value: 3 })
    expect(parseTapLine(tap({ value: 'Good', timezone: 'America/New_York' }))?.value).toBe('Good')
    expect(parseTapLine(tap({ value: true }))?.value).toBe(true)
  })

  it('refuses incomplete or damaged lines', () => {
    expect(parseTapLine('not json')).toBeNull()
    expect(parseTapLine('[]')).toBeNull()
    expect(parseTapLine(tap({ id: '' }))).toBeNull()
    expect(parseTapLine(tap({ at: 'yesterday' }))).toBeNull()
    expect(parseTapLine(tap({ timezone: 'Mars/Base' }))).toBeNull()
    expect(parseTapLine(tap({ habitId: 7 }))).toBeNull()
    expect(parseTapLine(tap({ value: null }))).toBeNull()
    expect(parseTapLine(tap({ value: Number.POSITIVE_INFINITY }))).toBeNull()
  })
})

describe('planCheckInImport (pure)', () => {
  const mood = { id: 'mood', type: 'number', deletedAt: null, archived: false, labelOptions: null } as unknown as Habit
  const feeling = { id: 'feeling', type: 'label', deletedAt: null, archived: false, labelOptions: ['Good', 'OK', 'Bad'] } as unknown as Habit
  const pill = { id: 'pill', type: 'checkbox', deletedAt: null, archived: false, labelOptions: null } as unknown as Habit
  const habits = new Map([['mood', mood], ['feeling', feeling], ['pill', pill]])

  it('a tap becomes an entry at the tap time, with its timezone, source "app" and a stable externalId', () => {
    const plan = planCheckInImport([tap({})], habits, new Set())
    expect(plan.toSave).toHaveLength(1)
    expect(plan.toSave[0].input).toEqual({
      habitId: 'mood',
      value: 3,
      occurredStart: '2026-12-03T19:00:00.000Z',
      timezone: 'Europe/Paris',
      comment: null,
      origin: { source: 'app', externalId: 'checkin:tap-1' },
    })
  })

  it('already saved (or listed twice): not saved again, only the phone copy goes', () => {
    const again = tap({})
    const plan = planCheckInImport([again, again], habits, new Set(['checkin:tap-1']))
    expect(plan.toSave).toEqual([])
    expect(plan.alreadySaved).toEqual([again, again])
    const twice = planCheckInImport([tap({ id: 'x' }), tap({ id: 'x' })], habits, new Set())
    expect(twice.toSave).toHaveLength(1)
    expect(twice.alreadySaved).toHaveLength(1)
  })

  it('problems are reported with their reason, never dropped', () => {
    const lines = [
      'garbage',
      tap({ id: 'a', habitId: 'gone' }),
      tap({ id: 'b', value: 'Good' }),
      tap({ id: 'c', habitId: 'feeling', value: 'Great' }),
    ]
    const plan = planCheckInImport(lines, habits, new Set())
    expect(plan.toSave).toEqual([])
    expect(plan.problems.map((problem) => [problem.line, problem.reason])).toEqual([
      ['garbage', 'unreadable'],
      [lines[1], 'habitMissing'],
      [lines[2], 'valueNotAllowed'],
      [lines[3], 'valueNotAllowed'],
    ])
  })

  it('a label tap is saved when the label is one of the habit\'s', () => {
    const plan = planCheckInImport([tap({ habitId: 'feeling', value: 'OK' })], habits, new Set())
    expect(plan.toSave[0].input).toMatchObject({ habitId: 'feeling', value: 'OK' })
  })

  it('a checkbox tap ("Done") is saved as true; a number cannot go into a checkbox habit', () => {
    const plan = planCheckInImport([tap({ habitId: 'pill', value: true, label: 'Done', button: 0 }), tap({ id: 'n', habitId: 'pill', value: 3 })], habits, new Set())
    expect(plan.toSave.map((item) => item.input)).toEqual([expect.objectContaining({ habitId: 'pill', value: true })])
    expect(plan.problems.map((problem) => problem.reason)).toEqual(['valueNotAllowed'])
  })

  it('"save into" another habit applies only to the chosen lines', () => {
    const lost = tap({ id: 'lost', habitId: 'gone' })
    const other = tap({ id: 'other', habitId: 'gone2' })
    const plan = planCheckInImport([lost, other], habits, new Set(), { habit: mood, lines: new Set([lost]) })
    expect(plan.toSave.map((item) => item.input.habitId)).toEqual(['mood'])
    expect(plan.problems.map((problem) => problem.line)).toEqual([other])
  })
})

describe('importCheckIns (database + phone)', () => {
  let mood: Habit
  let feeling: Habit

  beforeEach(async () => {
    await db.delete()
    await db.open()
    mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    feeling = await createHabit({ name: 'Feeling', type: 'label', labelOptions: ['Good', 'OK', 'Bad'] })
  })

  afterEach(async () => {
    db.close()
    await db.delete()
  })

  it('saves the taps, then removes them from the phone; a second start saves nothing more', async () => {
    const phone = fakePhone([tap({ habitId: mood.id }), tap({ id: 'tap-2', habitId: feeling.id, value: 'Good', timezone: 'America/New_York' })])
    expect(await importCheckIns(phone)).toEqual({ saved: 2, problems: [] })
    expect(phone.lines).toEqual([])

    const entries = await db.entries.toArray()
    expect(entries).toHaveLength(2)
    const byHabit = new Map(entries.map((entry) => [entry.habitId, entry]))
    expect(byHabit.get(mood.id)).toMatchObject({ value: 3, occurredStart: '2026-12-03T19:00:00.000Z', timezone: 'Europe/Paris', source: 'app', externalId: 'checkin:tap-1' })
    expect(byHabit.get(feeling.id)).toMatchObject({ value: 'Good', timezone: 'America/New_York' })
    expect(entries.every(isCheckInEntry)).toBe(true)

    expect(await importCheckIns(phone)).toEqual({ saved: 0, problems: [] })
    expect(await db.entries.count()).toBe(2)
  })

  it('a checkbox check-in ("Done") is saved in the database as done', async () => {
    const pill = await createHabit({ name: 'Medication', type: 'checkbox' })
    const phone = fakePhone([tap({ habitId: pill.id, value: true, label: 'Done', button: 0 })])
    expect(await importCheckIns(phone)).toEqual({ saved: 1, problems: [] })
    expect((await db.entries.toArray())[0]).toMatchObject({ habitId: pill.id, value: true, source: 'app' })
  })

  it('a crash after saving but before cleaning the phone: the next start does not save it twice', async () => {
    const line = tap({ habitId: mood.id })
    const phone = fakePhone([line])
    phone.removeTapLines = async () => {
      throw new Error('crash')
    }
    await expect(importCheckIns(phone)).rejects.toThrow('crash')
    expect(await db.entries.count()).toBe(1)

    const restarted = fakePhone([line])
    expect(await importCheckIns(restarted)).toEqual({ saved: 0, problems: [] })
    expect(await db.entries.count()).toBe(1)
    expect(restarted.lines).toEqual([])
  })

  it('two imports at the same moment save each tap once', async () => {
    const phone = fakePhone([tap({ habitId: mood.id })])
    await Promise.all([importCheckIns(phone), importCheckIns(phone)])
    expect(await db.entries.count()).toBe(1)
  })

  it('a check-in the user deleted is not brought back', async () => {
    const line = tap({ habitId: mood.id })
    await importCheckIns(fakePhone([line]))
    const [entry] = await db.entries.toArray()
    await deleteEntry(entry.id)
    const phone = fakePhone([line])
    expect(await importCheckIns(phone)).toEqual({ saved: 0, problems: [] })
    expect(phone.lines).toEqual([])
  })

  it('problems stay on the phone; good taps are still saved', async () => {
    await setHabitArchived(feeling.id, true)
    const gone = await createHabit({ name: 'Old', type: 'number', unit: null })
    await deleteHabit(gone.id)
    const good = tap({ id: 'good', habitId: mood.id })
    const archived = tap({ id: 'arch', habitId: feeling.id, value: 'OK' })
    const deleted = tap({ id: 'del', habitId: gone.id })
    const phone = fakePhone([good, 'broken', archived, deleted])

    const result = await importCheckIns(phone)
    expect(result.saved).toBe(1)
    expect(result.problems.map((problem) => problem.reason)).toEqual(['unreadable', 'habitArchived', 'habitMissing'])
    expect(phone.lines).toEqual(['broken', archived, deleted])
  })

  it('the user saves problem taps into a chosen habit, or discards them', async () => {
    const lost = tap({ id: 'lost', habitId: 'no-such-habit', value: 4 })
    const phone = fakePhone([lost, 'broken'])
    const result = await saveCheckInsInto(mood.id, [lost, 'broken'], phone)
    expect(result.saved).toBe(1)
    expect((await db.entries.toArray())[0]).toMatchObject({ habitId: mood.id, value: 4, externalId: 'checkin:lost' })
    expect(phone.lines).toEqual(['broken'])

    await discardCheckIns(['broken'], phone)
    expect(phone.lines).toEqual([])
  })
})
