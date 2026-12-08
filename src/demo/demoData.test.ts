import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { db } from '../database/db'
import { createEntry } from '../database/entries'
import { createHabit } from '../database/habits'
import { createManualSleepSession } from '../database/sleepSessions'
import { startStopwatch } from '../database/stopwatches'
import { setLanguage } from '../i18n'

import { createDemoData, DemoRefusedError, demoReviewMeasureIds, hasDemoData, isDemoId, removeDemoData } from './demoData'

const TODAY = '2026-12-04'
const PARIS = 'Europe/Paris'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

afterEach(async () => {
  setLanguage('en')
  db.close()
  await db.delete()
})

async function demoCounts() {
  return {
    habits: (await db.habits.toArray()).filter((record) => isDemoId(record.id)).length,
    entries: (await db.entries.toArray()).filter((record) => isDemoId(record.id)).length,
    nights: (await db.sleepSessions.toArray()).filter((record) => isDemoId(record.id)).length,
  }
}

describe('demo data (Phase 4)', () => {
  it('creates four demo habits, entries and nights, every one tagged "demo-"', async () => {
    expect(await hasDemoData(db)).toBe(false)
    const created = await createDemoData(db, TODAY, PARIS)

    expect(created.habits).toBe(4)
    expect(created.entries).toBeGreaterThan(1000)
    expect(created.nights).toBeGreaterThan(200)
    expect(await demoCounts()).toEqual({ habits: created.habits, entries: created.entries, nights: created.nights })
    expect((await db.habits.orderBy('sortOrder').toArray()).map((habit) => habit.name)).toEqual(['Mood (demo)', 'Water (demo)', 'Exercise (demo)', 'Meditated (demo)'])
    expect(await hasDemoData(db)).toBe(true)
  })

  it('is refused on a device that already has a habit, an entry or a night', async () => {
    await createHabit({ name: 'Mine', type: 'checkbox' })
    await expect(createDemoData(db, TODAY, PARIS)).rejects.toBeInstanceOf(DemoRefusedError)
    expect(await hasDemoData(db)).toBe(false)

    await db.habits.clear()
    await createManualSleepSession({ startUtc: '2026-12-01T22:00:00.000Z', endUtc: '2026-12-02T06:00:00.000Z', timezone: PARIS })
    await expect(createDemoData(db, TODAY, PARIS)).rejects.toBeInstanceOf(DemoRefusedError)
    expect(await db.habits.count()).toBe(0)
  })

  it('removal in a mixed database: zero demo records left, every real record kept', async () => {
    await createDemoData(db, TODAY, PARIS)
    const habits = await db.habits.toArray()
    const demoMood = habits.find((habit) => habit.name === 'Mood (demo)')!
    const demoExercise = habits.find((habit) => habit.name === 'Exercise (demo)')!

    // Real records made meanwhile.
    const mine = await createHabit({ name: 'Reading', type: 'number', unit: 'pages' })
    const myEntry = await createEntry({ habitId: mine.id, value: 12, occurredStart: '2026-12-04T09:00:00.000Z', timezone: PARIS })
    const myNight = await createManualSleepSession({ startUtc: '2026-12-03T22:00:00.000Z', endUtc: '2026-12-04T06:00:00.000Z', timezone: PARIS })
    const intoDemo = await createEntry({ habitId: demoMood.id, value: 4, occurredStart: '2026-12-04T10:00:00.000Z', timezone: PARIS, comment: 'logged by me' })
    await startStopwatch(demoExercise.id, { timezone: PARIS })
    const before = { habit: await db.habits.get(mine.id), entry: await db.entries.get(myEntry.id), night: await db.sleepSessions.get(myNight.id) }

    const removed = await removeDemoData(db)

    expect(await demoCounts()).toEqual({ habits: 0, entries: 0, nights: 0 })
    expect(await hasDemoData(db)).toBe(false)
    expect([...removed.keptHabits].sort()).toEqual(['Exercise', 'Mood'])
    // Untouched.
    expect(await db.habits.get(mine.id)).toEqual(before.habit)
    expect(await db.entries.get(myEntry.id)).toEqual(before.entry)
    expect(await db.sleepSessions.get(myNight.id)).toEqual(before.night)
    // The real entry of the demo habit moved to a new habit "Mood", waiting for sync.
    const moved = (await db.entries.get(intoDemo.id))!
    const keptMood = (await db.habits.get(moved.habitId))!
    expect(keptMood.name).toBe('Mood')
    expect(isDemoId(keptMood.id)).toBe(false)
    expect(keptMood.type === 'number' && keptMood.dailyAggregation).toBe('mean')
    expect(moved.comment).toBe('logged by me')
    expect(moved.syncStatus).toBe('pending')
    // The running stopwatch follows its habit.
    const timers = await db.activeTimers.toArray()
    expect(timers).toHaveLength(1)
    expect((await db.habits.get(timers[0].habitId))!.name).toBe('Exercise')
    // Only real records remain.
    expect(await db.entries.count()).toBe(2)
    expect(await db.sleepSessions.count()).toBe(1)
    expect((await db.habits.toArray()).map((habit) => habit.name).sort()).toEqual(['Exercise', 'Mood', 'Reading'])
  })

  it('French names; "(démo)" is removed from a kept habit', async () => {
    setLanguage('fr')
    await createDemoData(db, TODAY, PARIS)
    const water = (await db.habits.toArray()).find((habit) => habit.name === 'Eau (démo)')!
    await createEntry({ habitId: water.id, value: 250, occurredStart: '2026-12-04T10:00:00.000Z', timezone: PARIS })
    expect((await removeDemoData(db)).keptHabits).toEqual(['Eau'])
  })
})

describe('demo review sheet (batch 2026-12-07)', () => {
  it('ticks sleep duration and the demo habits with a measure, keeping earlier ticks', () => {
    const habits = [
      { id: 'demo-a', type: 'number' as const },
      { id: 'demo-b', type: 'checkbox' as const },
      { id: 'demo-c', type: 'label' as const },
      { id: 'mine', type: 'number' as const },
    ]
    expect(demoReviewMeasureIds(habits, ['habit:mine'])).toEqual(['habit:mine', 'sleep:duration', 'habit:demo-a', 'habit:demo-b'])
  })
})
