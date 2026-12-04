import { describe, expect, it } from 'vitest'

import { formatInTimezone } from '../time/time'

import { demoFirstDay, generateDemoData } from './demoGenerator'

const PARIS = 'Europe/Paris'

function localDay(utc: string, zone = PARIS): string {
  return formatInTimezone(utc, zone, 'yyyy-MM-dd')
}

describe('demo data generator (made-up data, Phase 4)', () => {
  it('starts at the start of the quarter before the last full quarter', () => {
    // 04/12/2026: last full quarter 01/07–30/09, the one before starts 01/04.
    expect(demoFirstDay('2026-12-04')).toBe('2026-04-01')
    expect(demoFirstDay('2026-01-15')).toBe('2025-07-01')
    // The first day of a quarter: the quarter that just ended is the last full one.
    expect(demoFirstDay('2026-04-01')).toBe('2025-10-01')
    expect(demoFirstDay('2026-03-31')).toBe('2025-07-01')
  })

  it('is deterministic: the same day and timezone give exactly the same data', () => {
    expect(generateDemoData('2026-12-04', PARIS)).toEqual(generateDemoData('2026-12-04', PARIS))
  })

  it('covers 01/04 to yesterday with some missing days for each habit', () => {
    const data = generateDemoData('2026-12-04', PARIS)
    // 01/04/2026 to 03/12/2026 = 247 days.
    const total = 247
    const all = [...data.entries.map((entry) => entry.occurredStart), ...data.nights.map((night) => night.endUtc)].map((utc) => localDay(utc))
    expect(all.reduce((a, b) => (a < b ? a : b))).toBe('2026-04-01')
    expect(all.reduce((a, b) => (a > b ? a : b))).toBe('2026-12-03')

    for (const habit of ['mood', 'water', 'meditated'] as const) {
      const days = new Set(data.entries.filter((entry) => entry.habit === habit).map((entry) => localDay(entry.occurredStart)))
      // About 85 % of days: some missing, most present.
      expect(days.size).toBeGreaterThan(total * 0.7)
      expect(days.size).toBeLessThan(total * 0.95)
    }
    const exerciseDays = data.entries.filter((entry) => entry.habit === 'exercise').length
    expect(exerciseDays).toBeGreaterThan(total * 0.35)
    expect(exerciseDays).toBeLessThan(total * 0.65)
    const nightDays = new Set(data.nights.map((night) => localDay(night.endUtc)))
    expect(nightDays.size).toBeGreaterThan(total * 0.8)
    expect(nightDays.size).toBeLessThan(total)
  })

  it('gives valid values: mood 1–5, glasses of 250 or 500 ml, yes/no, sessions and nights that end after they start', () => {
    const data = generateDemoData('2026-12-04', PARIS)
    for (const entry of data.entries) {
      if (entry.habit === 'mood') expect([1, 2, 3, 4, 5]).toContain(entry.value)
      if (entry.habit === 'water') expect([250, 500]).toContain(entry.value)
      if (entry.habit === 'meditated') expect(typeof entry.value).toBe('boolean')
      if (entry.habit === 'exercise') {
        expect(entry.value).toBeNull()
        const minutes = (Date.parse(entry.occurredEnd as string) - Date.parse(entry.occurredStart)) / 60_000
        expect(minutes).toBeGreaterThanOrEqual(20)
        expect(minutes).toBeLessThanOrEqual(60)
      }
    }
    for (const night of data.nights) {
      const hours = (Date.parse(night.endUtc) - Date.parse(night.startUtc)) / 3_600_000
      // 6 h to 8 h 30 of real elapsed time, ±1 h on a clock-change night.
      expect(hours).toBeGreaterThanOrEqual(5)
      expect(hours).toBeLessThanOrEqual(9.5)
    }
  })

  it('works across clock changes and in other timezones', () => {
    // Paris changes on 29/03 and 25/10/2026; New York on 08/03 and 01/11/2026.
    expect(() => generateDemoData('2026-12-04', PARIS)).not.toThrow()
    expect(() => generateDemoData('2026-06-15', PARIS)).not.toThrow()
    const york = generateDemoData('2026-12-04', 'America/New_York')
    expect(york.entries.filter((entry) => entry.habit === 'mood').every((entry) => formatInTimezone(entry.occurredStart, 'America/New_York', 'HH:mm') === '21:00')).toBe(true)
  })
})
