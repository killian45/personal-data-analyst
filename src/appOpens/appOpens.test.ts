import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { validateEntryRecord } from '../backup/restore/validateRecords'
import { db } from '../database/db'
import { deleteHabit, setHabitArchived } from '../database/habits'
import { getSettingValue, putSetting } from '../database/settings'
import type { SyncStateRecord } from '../database/types'
import { setFeatures } from '../settings/features'
import type { SyncController, SyncSnapshot } from '../sync/syncController'

import {
  APP_OPENS_HABIT_KEY,
  createReturnTracker,
  flushOpenings,
  MAX_PENDING_OPENINGS,
  noteOpening,
  PENDING_OPENINGS_KEY,
  readPendingOpenings,
  RETURN_AFTER_MS,
  type PendingOpening,
} from './appOpens'
import { resetAppOpensForTests, useAppOpens } from './useAppOpens'

function opening(id: string, at = '2026-11-29T08:00:00.000Z', device: PendingOpening['device'] = 'android'): PendingOpening {
  return { id, at, timezone: 'Europe/Paris', device }
}

async function appOpenedEntries() {
  const habitId = await getSettingValue(APP_OPENS_HABIT_KEY)
  return habitId ? db.entries.where('habitId').equals(habitId).sortBy('occurredStart') : []
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.removeItem(PENDING_OPENINGS_KEY)
  resetAppOpensForTests()
})

afterEach(async () => {
  db.close()
  await db.delete()
  localStorage.removeItem(PENDING_OPENINGS_KEY)
})

describe('the 5-minute rule', () => {
  it('counts a return after at least 5 minutes away', () => {
    let now = 0
    const tracker = createReturnTracker(() => now)
    expect(tracker.visible()).toBe(false)

    tracker.hidden()
    now = RETURN_AFTER_MS - 1
    expect(tracker.visible()).toBe(false)

    tracker.hidden()
    now += RETURN_AFTER_MS
    expect(tracker.visible()).toBe(true)
  })

  it('measures from the first time the app left the screen', () => {
    let now = 0
    const tracker = createReturnTracker(() => now)
    tracker.hidden()
    now = RETURN_AFTER_MS - 1000
    tracker.hidden()
    now = RETURN_AFTER_MS
    expect(tracker.visible()).toBe(true)
  })
})

describe('openings noted on the device', () => {
  it('keeps valid openings only', () => {
    localStorage.setItem(PENDING_OPENINGS_KEY, JSON.stringify([opening('a'), { id: 'b' }, { ...opening('c'), timezone: 'Mars/Base' }]))
    expect(readPendingOpenings().map((o) => o.id)).toEqual(['a'])
    localStorage.setItem(PENDING_OPENINGS_KEY, 'not json')
    expect(readPendingOpenings()).toEqual([])
  })

  it('keeps at most the limit, dropping the oldest', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    localStorage.setItem(
      PENDING_OPENINGS_KEY,
      JSON.stringify(Array.from({ length: MAX_PENDING_OPENINGS }, (_, i) => opening(`o${i}`))),
    )
    noteOpening(opening('newest'))
    const list = readPendingOpenings()
    expect(list).toHaveLength(MAX_PENDING_OPENINGS)
    expect(list[0].id).toBe('o1')
    expect(list[list.length - 1].id).toBe('newest')
    vi.restoreAllMocks()
  })
})

describe('flushOpenings', () => {
  it('creates the "App opened" habit once and saves each opening as 1, source "app"', async () => {
    noteOpening(opening('a', '2026-11-29T08:00:00.000Z', 'android'))
    noteOpening(opening('b', '2026-11-29T09:00:00.000Z', 'web'))

    const result = await flushOpenings()
    expect(result).toEqual({ saved: 2, createdHabit: true, discarded: 0, waiting: false })

    const habitId = await getSettingValue(APP_OPENS_HABIT_KEY)
    const habit = await db.habits.get(habitId ?? '')
    expect(habit).toMatchObject({ name: 'App opened', type: 'number', dailyAggregation: 'sum', unit: null })

    const entries = await appOpenedEntries()
    expect(entries.map((e) => [e.value, e.source, e.externalId, e.comment, e.occurredStart])).toEqual([
      [1, 'app', 'a', 'Android app', '2026-11-29T08:00:00.000Z'],
      [1, 'app', 'b', 'Browser', '2026-11-29T09:00:00.000Z'],
    ])
    expect(readPendingOpenings()).toEqual([])

    noteOpening(opening('c', '2026-11-29T10:00:00.000Z'))
    expect(await flushOpenings()).toEqual({ saved: 1, createdHabit: false, discarded: 0, waiting: false })
    expect(await db.habits.count()).toBe(1)
  })

  it('never saves the same opening twice', async () => {
    noteOpening(opening('a'))
    await flushOpenings()
    // As if the app had stopped before forgetting it.
    noteOpening(opening('a'))
    expect((await flushOpenings()).saved).toBe(0)
    expect(await appOpenedEntries()).toHaveLength(1)
    expect(readPendingOpenings()).toEqual([])
  })

  it('two flushes at the same time create one habit and no duplicates', async () => {
    noteOpening(opening('a'))
    noteOpening(opening('b'))
    await Promise.all([flushOpenings(), flushOpenings()])
    expect(await db.habits.count()).toBe(1)
    expect(await appOpenedEntries()).toHaveLength(2)
  })

  it('waits while the habit named by the synchronised setting has not arrived', async () => {
    await putSetting(APP_OPENS_HABIT_KEY, 'habit-from-another-device')
    noteOpening(opening('a'))
    expect(await flushOpenings()).toMatchObject({ waiting: true, saved: 0 })
    expect(readPendingOpenings()).toHaveLength(1)
    expect(await db.habits.count()).toBe(0)
  })

  it('stops when the user archived or deleted the habit', async () => {
    noteOpening(opening('a'))
    await flushOpenings()
    const habitId = (await getSettingValue(APP_OPENS_HABIT_KEY)) ?? ''

    await setHabitArchived(habitId, true)
    noteOpening(opening('b'))
    expect(await flushOpenings()).toMatchObject({ discarded: 1, saved: 0 })

    await setHabitArchived(habitId, false)
    await deleteHabit(habitId)
    noteOpening(opening('c'))
    expect(await flushOpenings()).toMatchObject({ discarded: 1, saved: 0 })
    expect(await db.habits.count()).toBe(1)
    expect(readPendingOpenings()).toEqual([])
  })

  it('its entries pass the checks used by sync and backups', async () => {
    noteOpening(opening('a'))
    await flushOpenings()
    const [entry] = await appOpenedEntries()
    const habit = await db.habits.get(entry.habitId)
    expect(validateEntryRecord({ ...entry }, habit)).toMatchObject({ source: 'app', externalId: 'a' })
  })
})

function fakeController(snapshot: Partial<SyncSnapshot>): SyncController & { syncNow: ReturnType<typeof vi.fn> } {
  const full: SyncSnapshot = { running: false, linkedUserId: 'u1', pending: 0, issues: 0, lastResult: null, lastFinishedAt: null, ...snapshot }
  return {
    getSnapshot: () => full,
    subscribe: () => () => {},
    onDataChanged: () => () => {},
    refresh: async () => {},
    syncNow: vi.fn().mockResolvedValue(null),
    start: () => () => {},
  }
}

async function linkDevice() {
  await db.syncState.put({ id: 'current', userId: 'u1', lastServerSeq: 0, keyVersion: 1 } as unknown as SyncStateRecord)
}

describe('useAppOpens', () => {
  it('notes the page load once and writes it on a device without sync', async () => {
    const onSaved = vi.fn()
    const { rerender } = renderHook(() => useAppOpens({ ready: true, controller: null, syncConfigured: false, onSaved }))
    rerender()
    await waitFor(async () => expect(await appOpenedEntries()).toHaveLength(1))
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('notes nothing while the welcome screen is shown or the feature is off', async () => {
    renderHook(() => useAppOpens({ ready: false, controller: null, syncConfigured: false, onSaved: vi.fn() }))
    setFeatures({ appOpens: false })
    renderHook(() => useAppOpens({ ready: true, controller: null, syncConfigured: false, onSaved: vi.fn() }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(readPendingOpenings()).toEqual([])
    expect(await db.habits.count()).toBe(0)
  })

  it('on a synchronised device, waits for a successful sync round, then syncs', async () => {
    await linkDevice()
    const props = { ready: true, controller: null as SyncController | null, syncConfigured: true, onSaved: vi.fn() }
    const { rerender } = renderHook((p) => useAppOpens(p), { initialProps: props })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(readPendingOpenings()).toHaveLength(1)
    expect(await db.habits.count()).toBe(0)

    // Sync still running: still waiting.
    rerender({ ...props, controller: fakeController({ running: true }) })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await db.habits.count()).toBe(0)

    const ready = fakeController({ lastResult: { status: 'ok' } as SyncSnapshot['lastResult'] })
    rerender({ ...props, controller: ready })
    await waitFor(async () => expect(await appOpenedEntries()).toHaveLength(1))
    await waitFor(() => expect(ready.syncNow).toHaveBeenCalled())
  })

  it('counts a return to the app after 5 minutes away', async () => {
    let now = Date.parse('2026-11-29T08:00:00.000Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    renderHook(() => useAppOpens({ ready: true, controller: null, syncConfigured: false, onSaved: vi.fn() }))
    await waitFor(async () => expect(await appOpenedEntries()).toHaveLength(1))

    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    now += RETURN_AFTER_MS
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))

    await waitFor(async () => expect(await appOpenedEntries()).toHaveLength(2))
    vi.restoreAllMocks()
  })
})
