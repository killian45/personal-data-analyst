import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { db } from '../database/db'
import { createHabit } from '../database/habits'
import { createManualSleepSession, hasOverlappingSleep } from '../database/sleepSessions'

import { saveVoiceLog } from './saveVoiceLog'

// Made-up data only.
const NIGHT = { startUtc: '2026-11-28T22:00:00.000Z', endUtc: '2026-11-29T06:00:00.000Z', timezone: 'Europe/Paris', comment: null }

beforeEach(async () => {
  await db.delete()
  await db.open()
})

afterEach(async () => {
  db.close()
  await db.delete()
})

async function coffeeHabit() {
  return createHabit({ name: 'Coffee', type: 'number', unit: null, labelOptions: null, color: '#000000', dailyAggregation: 'sum', target: null })
}

describe('saveVoiceLog', () => {
  it('saves the entries and the night', async () => {
    const coffee = await coffeeHabit()
    await saveVoiceLog([{ habitId: coffee.id, value: 2, occurredStart: '2026-11-29T07:00:00.000Z', timezone: 'Europe/Paris' }], [NIGHT])
    expect(await db.entries.count()).toBe(1)
    const [session] = await db.sleepSessions.toArray()
    expect(session).toMatchObject({ source: 'manual', startUtc: NIGHT.startUtc, endUtc: NIGHT.endUtc })
  })

  it('a night alone is saved', async () => {
    await saveVoiceLog([], [NIGHT])
    expect(await db.sleepSessions.count()).toBe(1)
  })

  it('all or nothing: an entry that cannot be saved keeps the night out too', async () => {
    await expect(
      saveVoiceLog([{ habitId: 'missing-habit', value: 2, occurredStart: '2026-11-29T07:00:00.000Z', timezone: 'Europe/Paris' }], [NIGHT]),
    ).rejects.toThrow()
    expect(await db.sleepSessions.count()).toBe(0)
    expect(await db.entries.count()).toBe(0)
  })

  it('the same night twice is refused, like the "Log sleep" form', async () => {
    await saveVoiceLog([], [NIGHT])
    await expect(saveVoiceLog([], [NIGHT])).rejects.toThrow()
    expect(await db.sleepSessions.count()).toBe(1)
  })
})

describe('hasOverlappingSleep', () => {
  it('finds a saved night that overlaps, and ignores touching, separate and deleted ones', async () => {
    expect(await hasOverlappingSleep(NIGHT.startUtc, NIGHT.endUtc)).toBe(false)
    const saved = await createManualSleepSession(NIGHT)
    expect(await hasOverlappingSleep('2026-11-29T05:00:00.000Z', '2026-11-29T07:00:00.000Z')).toBe(true)
    expect(await hasOverlappingSleep('2026-11-28T20:00:00.000Z', '2026-11-29T08:00:00.000Z')).toBe(true)
    expect(await hasOverlappingSleep('2026-11-29T06:00:00.000Z', '2026-11-29T07:00:00.000Z')).toBe(false)
    expect(await hasOverlappingSleep('2026-11-29T22:00:00.000Z', '2026-11-30T06:00:00.000Z')).toBe(false)
    await db.sleepSessions.update(saved.id, { deletedAt: '2026-11-29T10:00:00.000Z' })
    expect(await hasOverlappingSleep(NIGHT.startUtc, NIGHT.endUtc)).toBe(false)
  })
})
