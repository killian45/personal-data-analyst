import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '../database/db'
import type { AutoImporterDeps } from '../screenTime/autoImport'

import type { PluginSleepRecord } from './healthConnectDevice'
import type { SleepImportPlan } from './sleepImport'

// A simulated Health Connect on the phone.
const plugin = vi.hoisted(() => ({
  permission: { sleep: true, history: true as boolean | null },
  records: [] as unknown[],
  asked: 0,
}))

vi.mock('./healthConnectPlugin', () => ({
  healthConnectStatus: async () => 'available',
  checkSleepPermission: async () => plugin.permission,
  requestSleepPermission: async () => {
    plugin.asked += 1
    return plugin.permission
  },
  readAllSleepSessions: async () => plugin.records,
}))

const { previewDeviceSleepImport } = await import('./deviceSleepImport')
const { applySleepImport } = await import('./sleepImport')
const { plannedNightDates, sleepImporter, SLEEP_AUTO_IMPORT_STORAGE_KEY } = await import('./sleepAutoImport')

function night(id: string, start: string, end: string): PluginSleepRecord {
  return {
    metadata: { id, clientRecordVersion: 0, lastModifiedTime: '2026-11-10T08:00:00Z', dataOrigin: 'com.example.sleep' },
    startTime: start,
    startZoneOffset: '+01:00',
    endTime: end,
    endZoneOffset: '+01:00',
    stages: [{ startTime: start, endTime: end, stage: 4 }],
  }
}

const HOUR = 60 * 60 * 1000
const START = Date.parse('2026-11-11T09:00:00Z')

/** The same functions the app passes to the automatic import (App.tsx). */
function deps(nowMs: number, access = true): AutoImporterDeps<SleepImportPlan> {
  return {
    readSyncGate: async () => ({ kind: 'not-linked' }),
    hasAccess: async () => access,
    preview: () => previewDeviceSleepImport({ askPermission: false }),
    apply: applySleepImport,
    nowMs: () => nowMs,
    timezone: () => 'Europe/Paris',
  }
}

describe('automatic Health Connect sleep import', () => {
  beforeEach(async () => {
    localStorage.removeItem(SLEEP_AUTO_IMPORT_STORAGE_KEY)
    sleepImporter.resetForTests()
    plugin.permission = { sleep: true, history: true }
    plugin.asked = 0
    plugin.records = [
      night('aaaaaaaa-0000-4000-8000-000000000001', '2026-11-09T22:00:00Z', '2026-11-10T06:00:00Z'),
      night('aaaaaaaa-0000-4000-8000-000000000002', '2026-11-10T23:30:00Z', '2026-11-11T07:00:00Z'),
    ]
    await db.delete()
    await db.open()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    localStorage.removeItem(SLEEP_AUTO_IMPORT_STORAGE_KEY)
    sleepImporter.resetForTests()
    db.close()
    await db.delete()
  })

  it('is on by default, imports new nights, names them by night date, and skips them next time', async () => {
    expect(sleepImporter.getState()).toEqual({ enabled: true, last: null })

    const first = await sleepImporter.maybeRun(deps(START))
    // 23:00 Paris on 9 Nov → night of 9 Nov; 00:30 Paris on 11 Nov → night of 10 Nov (§7.2).
    expect(first).toEqual({ kind: 'imported', atMs: START, dates: ['2026-11-09', '2026-11-10'] })
    expect(await db.sleepSessions.count()).toBe(2)

    // Within the hour, the same day: not run again.
    expect(await sleepImporter.maybeRun(deps(START + HOUR / 2))).toBeNull()
    // Later: nothing new, nothing written twice.
    expect(await sleepImporter.maybeRun(deps(START + 2 * HOUR))).toEqual({ kind: 'nothing-new', atMs: START + 2 * HOUR })
    expect(await db.sleepSessions.count()).toBe(2)
    expect(sleepImporter.getState().last?.kind).toBe('nothing-new')
  })

  it('never touches a night already in the app that was deleted there', async () => {
    await sleepImporter.maybeRun(deps(START))
    const [first] = await db.sleepSessions.toArray()
    await db.sleepSessions.update(first.id, { deletedAt: '2026-11-11T10:00:00.000Z' })
    expect(await sleepImporter.maybeRun(deps(START + 2 * HOUR))).toEqual({ kind: 'nothing-new', atMs: START + 2 * HOUR })
    expect((await db.sleepSessions.get(first.id))?.deletedAt).not.toBeNull()
  })

  it('does nothing without access or when turned off, and never asks for permission', async () => {
    expect(await sleepImporter.maybeRun(deps(START, false))).toBeNull()
    sleepImporter.setEnabled(false)
    expect(await sleepImporter.maybeRun(deps(START))).toBeNull()
    expect(await db.sleepSessions.count()).toBe(0)

    // Permission withdrawn between the check and the read: it fails, without a permission screen.
    sleepImporter.setEnabled(true)
    plugin.permission = { sleep: false, history: null }
    const outcome = await sleepImporter.maybeRun(deps(START))
    expect(outcome?.kind).toBe('failed')
    expect(plugin.asked).toBe(0)
    expect(await db.sleepSessions.count()).toBe(0)
  })

  it('waits for a successful sync on a device linked to sync', async () => {
    const linked = { ...deps(START), readSyncGate: async () => ({ kind: 'linked' as const, running: false, lastStatus: null }) }
    expect(await sleepImporter.maybeRun(linked)).toBeNull()
    expect(await db.sleepSessions.count()).toBe(0)
  })

  it('the manual check still asks for permission when needed', async () => {
    plugin.permission = { sleep: false, history: null }
    await expect(previewDeviceSleepImport()).rejects.toThrow(/Permission to read sleep was not given/)
    expect(plugin.asked).toBe(1)
  })

  it('plannedNightDates: one date per added session', async () => {
    const plan = await previewDeviceSleepImport({ askPermission: false })
    expect(plannedNightDates(plan)).toEqual(['2026-11-09', '2026-11-10'])
  })
})
