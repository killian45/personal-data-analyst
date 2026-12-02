import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { db } from '../database/db'
import { getSettingValue, putSetting } from '../database/settings'

import { loadSleepPlace, movedSleepPlace, parseSleepPlace, saveSleepPlace, SLEEP_PLACE_KEY, sleepLoggerIndex } from './sleepLoggerPlace'

describe('sleep logger place', () => {
  it('reads "end", a number, and treats anything else as "end"', () => {
    expect(parseSleepPlace(null)).toBe('end')
    expect(parseSleepPlace('end')).toBe('end')
    expect(parseSleepPlace('0')).toBe(0)
    expect(parseSleepPlace('3')).toBe(3)
    for (const bad of ['', '-1', '2.5', 'first', '99999']) expect(parseSleepPlace(bad)).toBe('end')
  })

  it('gives its index among the habits shown, never past the last', () => {
    expect(sleepLoggerIndex('end', 4)).toBe(4)
    expect(sleepLoggerIndex(1, 4)).toBe(1)
    expect(sleepLoggerIndex(7, 4)).toBe(4) // habits were archived or deleted
    expect(sleepLoggerIndex('end', 0)).toBe(0)
  })

  it('moves one place at a time; at the bottom it is "end" again', () => {
    expect(movedSleepPlace('end', 3, -1)).toBe(2)
    expect(movedSleepPlace(2, 3, -1)).toBe(1)
    expect(movedSleepPlace(0, 3, -1)).toBe(0) // already first
    expect(movedSleepPlace(1, 3, 1)).toBe(2)
    expect(movedSleepPlace(2, 3, 1)).toBe('end')
    expect(movedSleepPlace('end', 3, 1)).toBe('end')
    expect(movedSleepPlace(9, 3, -1)).toBe(2)
  })

  describe('storage (synced setting)', () => {
    beforeEach(async () => {
      await db.delete()
      await db.open()
    })
    afterEach(async () => {
      db.close()
      await db.delete()
    })

    it('is "end" until saved, then keeps what was saved', async () => {
      expect(await loadSleepPlace()).toBe('end')
      await saveSleepPlace(2)
      expect(await getSettingValue(SLEEP_PLACE_KEY)).toBe('2')
      expect(await loadSleepPlace()).toBe(2)
      await putSetting(SLEEP_PLACE_KEY, 'nonsense')
      expect(await loadSleepPlace()).toBe('end')
    })
  })
})
