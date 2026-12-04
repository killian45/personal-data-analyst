import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '../database/db'
import { createEntry } from '../database/entries'
import { createHabit } from '../database/habits'
import { createKeys } from '../sync/crypto'
import { runSyncRound } from '../sync/engine'
import { createMemoryServer, type MemoryServer } from '../sync/testing/memoryServer'

import { createDemoData, isDemoId, removeDemoData } from './demoData'

const USER = 'user-1'
let dataKey: CryptoKey
let server: MemoryServer

beforeAll(async () => {
  dataKey = (await createKeys('correct horse battery staple', { iterations: 100_000 })).dataKey
})

beforeEach(async () => {
  await db.delete()
  await db.open()
  server = createMemoryServer(USER)
  // A linked device (only possible here if the demo came from a restored backup).
  await db.syncState.put({ id: 'current', userId: USER, lastServerSeq: 0, keyVersion: 1, dataKey, linkedAt: '2026-11-10T00:00:00.000Z' })
})

afterEach(async () => {
  db.close()
  await db.delete()
})

function sync() {
  return runSyncRound({ db, server, now: () => new Date('2026-12-04T12:00:00.000Z') })
}

describe('demo data and sync (Phase 4)', () => {
  it('sync is paused while demo data exists; real changes are uploaded after removal, demo records never', async () => {
    await createDemoData(db, '2026-12-04', 'Europe/Paris')
    const mine = await createHabit({ name: 'Reading', type: 'number', unit: 'pages' })
    await createEntry({ habitId: mine.id, value: 12, occurredStart: '2026-12-04T09:00:00.000Z', timezone: 'Europe/Paris' })
    const demoMood = (await db.habits.toArray()).find((habit) => habit.name === 'Mood (demo)')!
    const intoDemo = await createEntry({ habitId: demoMood.id, value: 4, occurredStart: '2026-12-04T10:00:00.000Z', timezone: 'Europe/Paris' })

    expect(await sync()).toEqual({ status: 'demo-data' })
    expect(server.rows()).toHaveLength(0)

    await removeDemoData(db)
    const result = await sync()
    expect(result.status).toBe('ok')
    const uploaded = server.rows()
    expect(uploaded.some((row) => isDemoId(row.recordId))).toBe(false)
    const keptMood = (await db.entries.get(intoDemo.id))!.habitId
    expect(uploaded.map((row) => row.recordId).sort()).toEqual([mine.id, keptMood, intoDemo.id, (await db.entries.where('habitId').equals(mine.id).first())!.id].sort())
  })
})
