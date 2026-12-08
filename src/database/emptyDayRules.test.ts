import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createDemoData, isDemoId, removeDemoData } from '../demo/demoData'
import { EMPTY_DAY_RULES_KEY } from '../habits/emptyDays'
import { formatInTimezone, getDeviceTimezone } from '../time/time'

import { db } from './db'
import { firstEntryDate, loadEmptyDayRules, saveEmptyDayRule } from './emptyDayRules'
import { createEntry } from './entries'
import { createHabit, setHabitArchived, updateHabitAndEmptyDayRule } from './habits'
import { putSetting } from './settings'

const RULE = { from: '2026-11-01', until: null }

beforeEach(async () => {
  await db.delete()
  await db.open()
})

afterEach(async () => {
  db.close()
  await db.delete()
})

describe('empty-day rules storage', () => {
  it('saves, reads and removes one habit\'s rule as one synchronised setting', async () => {
    expect(await loadEmptyDayRules()).toEqual({})

    await saveEmptyDayRule('h1', RULE)
    await saveEmptyDayRule('h2', { from: '2026-11-05', until: null })
    expect(await loadEmptyDayRules()).toEqual({ h1: RULE, h2: { from: '2026-11-05', until: null } })

    const record = await db.settings.get(EMPTY_DAY_RULES_KEY)
    expect(record?.syncStatus).toBe('pending')

    await saveEmptyDayRule('h1', null)
    expect(await loadEmptyDayRules()).toEqual({ h2: { from: '2026-11-05', until: null } })
  })

  it('turning off a rule that is not there writes nothing', async () => {
    await saveEmptyDayRule('h1', null)
    expect(await db.settings.get(EMPTY_DAY_RULES_KEY)).toBeUndefined()
  })

  it('refuses to overwrite an unreadable value', async () => {
    await putSetting(EMPTY_DAY_RULES_KEY, 'not json')
    await expect(saveEmptyDayRule('h1', RULE)).rejects.toThrow(/cannot be read/)
    expect((await db.settings.get(EMPTY_DAY_RULES_KEY))?.value).toBe('not json')
  })

  it('first entry date in the display timezone, deleted entries ignored', async () => {
    const habit = await createHabit({ name: 'Study', type: 'checkbox' })
    expect(await firstEntryDate(habit.id, 'event')).toBeNull()
    await createEntry({ habitId: habit.id, value: true, occurredStart: '2026-11-03T23:30:00.000Z', timezone: 'Europe/Paris' })
    await createEntry({ habitId: habit.id, value: true, occurredStart: '2026-11-05T08:00:00.000Z', timezone: 'Europe/Paris' })
    // 23:30 UTC on 3 Nov = 00:30 on 4 Nov in Paris.
    expect(await firstEntryDate(habit.id, 'event')).toBe('2026-11-04')
    expect(await firstEntryDate(habit.id, 'UTC')).toBe('2026-11-03')
  })
})

describe('updateHabitAndEmptyDayRule (edit form, one step)', () => {
  it('saves the habit and its rule; no entry is created or deleted', async () => {
    const habit = await createHabit({ name: 'Coffee', type: 'number' })
    await createEntry({ habitId: habit.id, value: 2, occurredStart: '2026-11-02T08:00:00.000Z', timezone: 'Europe/Paris' })

    await updateHabitAndEmptyDayRule(habit.id, { name: 'Coffees' }, RULE)
    expect((await db.habits.get(habit.id))?.name).toBe('Coffees')
    expect(await loadEmptyDayRules()).toEqual({ [habit.id]: RULE })

    await updateHabitAndEmptyDayRule(habit.id, {}, null)
    expect(await loadEmptyDayRules()).toEqual({})
    expect(await db.entries.count()).toBe(1)
  })

  it('removes the rule when the daily value becomes an average', async () => {
    const habit = await createHabit({ name: 'Coffee', type: 'number' })
    await saveEmptyDayRule(habit.id, RULE)
    await updateHabitAndEmptyDayRule(habit.id, { dailyAggregation: 'mean' }, RULE)
    expect(await loadEmptyDayRules()).toEqual({})
  })

  it('saves nothing when the habit change is refused', async () => {
    const habit = await createHabit({ name: 'Coffee', type: 'number' })
    await expect(updateHabitAndEmptyDayRule(habit.id, { name: '   ' }, RULE)).rejects.toThrow()
    expect(await loadEmptyDayRules()).toEqual({})
  })
})

describe('archiving', () => {
  it('stops the rule the day before archiving, and clears that when brought back', async () => {
    const habit = await createHabit({ name: 'Study', type: 'stopwatch' })
    await saveEmptyDayRule(habit.id, RULE)
    const now = new Date('2026-11-20T12:00:00.000Z')
    const archiveDay = formatInTimezone(now.toISOString(), getDeviceTimezone(), 'yyyy-MM-dd')
    const dayBefore = formatInTimezone(new Date(now.getTime() - 86_400_000).toISOString(), getDeviceTimezone(), 'yyyy-MM-dd')

    await setHabitArchived(habit.id, true, now)
    expect(archiveDay).not.toBe(dayBefore)
    expect((await loadEmptyDayRules())[habit.id]).toEqual({ from: '2026-11-01', until: dayBefore })

    await setHabitArchived(habit.id, false, now)
    expect((await loadEmptyDayRules())[habit.id]).toEqual(RULE)
  })

  it('archiving a habit without a rule writes no setting', async () => {
    const habit = await createHabit({ name: 'Study', type: 'stopwatch' })
    await setHabitArchived(habit.id, true)
    expect(await db.settings.get(EMPTY_DAY_RULES_KEY)).toBeUndefined()
  })
})

describe('demo removal', () => {
  it('removes the demo habits\' rules, moves a kept one, keeps the others', async () => {
    await createDemoData(db, '2026-12-04', 'Europe/Paris')
    const demo = (await db.habits.toArray()).filter((habit) => isDemoId(habit.id))
    // Demo ids are random, so pick by type (a stopwatch entry needs periods).
    const kept = demo.find((habit) => habit.type !== 'stopwatch')!
    const dropped = demo.find((habit) => habit.id !== kept.id)!
    const real = await createHabit({ name: 'Real', type: 'checkbox' })
    await saveEmptyDayRule(kept.id, RULE)
    await saveEmptyDayRule(dropped.id, RULE)
    await saveEmptyDayRule(real.id, { from: '2026-10-01', until: null })
    // A real entry in a demo habit keeps that habit (under a new id).
    const value = kept.type === 'checkbox' ? true : kept.type === 'label' ? kept.labelOptions[0] : 1
    await createEntry({ habitId: kept.id, value, occurredStart: '2026-12-04T10:00:00.000Z', timezone: 'Europe/Paris' } as never)

    await removeDemoData(db)

    const keptHabit = (await db.habits.toArray()).find((habit) => !isDemoId(habit.id) && habit.id !== real.id)!
    expect(await loadEmptyDayRules()).toEqual({
      [real.id]: { from: '2026-10-01', until: null },
      [keptHabit.id]: RULE,
    })
  })
})
