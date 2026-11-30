import { describe, expect, it } from 'vitest'

import type { Observation } from '../stats/subjects'

import { bandDays, bandLevel, bandsIn, goalBands, goalMeasureIds, soleLevel } from './goalRange'
import type { Goal } from './goals'

const goal = (success: Partial<Goal['success']> = {}, changes: Partial<Goal> = {}): Goal => ({
  id: 'g1', title: 'Drink', kind: 'process', progressMeasure: 'habit:water',
  success: { measure: 'habit:water', rule: 'days-at-least', target: 500, share: 100, ...success },
  startUtc: '2026-11-02T07:00:00.000Z', endUtc: '2026-11-08T21:00:00.000Z', timezone: 'Europe/Paris',
  createdAt: '2026-10-31T10:00:00.000Z', updatedAt: '2026-10-31T10:00:00.000Z', ...changes,
})
const day = (number: number) => `2026-11-${String(number).padStart(2, '0')}`
const values = (entries: Record<number, number>): Observation[] => Object.entries(entries).map(([number, value]) => ({ date: day(Number(number)), value }))
const range = { start: '2026-11-01', end: '2026-11-10' }

describe('goalBands', () => {
  it('takes the goals judged on the measure, on their local days', () => {
    expect(goalBands([goal(), goal({ measure: 'sleep:duration' }, { id: 'g2' })], 'habit:water')).toEqual([
      { id: 'g1:success', title: 'Drink', start: '2026-11-02', end: '2026-11-08', atMost: false, level: 500, share: 100, pace: false },
    ])
    // 23:30 UTC on 1 Nov is already 2 Nov in Paris.
    expect(goalBands([goal({}, { startUtc: '2026-11-01T23:30:00.000Z' })], 'habit:water')[0].start).toBe('2026-11-02')
  })

  it('for a total, the level is the daily pace: 3500 over 7 days = 500', () => {
    expect(goalBands([goal({ rule: 'total-at-least', target: 3500, share: null })], 'habit:water')[0]).toMatchObject({ level: 500, pace: true })
  })
})

describe('outcome goals', () => {
  // Outcome: weight at most 70 kg on average; process: water at least 500 ml on 80 % of days.
  const outcome = goal({ measure: 'habit:weight', rule: 'mean-at-most', target: 70, share: null }, {
    kind: 'outcome', progressTarget: { rule: 'days-at-least', target: 500, share: 80 },
  })

  it('give a band on the process measure (its own target) and one on the outcome measure', () => {
    expect(goalBands([outcome], 'habit:water')).toEqual([
      { id: 'g1:progress', title: 'Drink', start: '2026-11-02', end: '2026-11-08', atMost: false, level: 500, share: 80, pace: false },
    ])
    expect(goalBands([outcome], 'habit:weight')).toMatchObject([{ id: 'g1:success', atMost: true, level: 70 }])
    expect(goalMeasureIds([outcome, goal({}, { id: 'g2' })])).toEqual(['habit:weight', 'habit:water'])
  })

  it('older outcome goals (no process target) give no band on the process measure', () => {
    expect(goalBands([{ ...outcome, progressTarget: undefined }], 'habit:water')).toEqual([])
  })

  it('both targets on the same measure: two bands with different ids', () => {
    const same = { ...outcome, success: { ...outcome.success, measure: 'habit:water' } }
    expect(goalBands([same], 'habit:water').map((band) => band.id)).toEqual(['g1:success', 'g1:progress'])
  })
})

describe('bandLevel', () => {
  it('yes/no habits: done per day; a week or month is compared with the share of days', () => {
    const [band] = goalBands([goal({ target: 1, share: 80 })], 'habit:water')
    expect([bandLevel(band, 'day', true), bandLevel(band, 'week', true), bandLevel(band, 'week', false)]).toEqual([1, 0.8, 1])
  })
})

describe('summaries', () => {
  const daily = values({ 1: 900, 2: 499, 3: 500, 4: 800, 9: 100 })

  it('counts days with data inside both the goal and the shown dates', () => {
    const [band] = goalBands([goal()], 'habit:water')
    expect(bandDays(band, daily, range)).toEqual({ inRange: 2, total: 3 })
    expect(bandDays(band, daily, { start: day(4), end: day(10) })).toEqual({ inRange: 1, total: 1 })
  })

  it('at most: above is out; not fooled by floating-point noise (7 h 40 min)', () => {
    const [atMost] = goalBands([goal({ rule: 'days-at-most', target: 2 })], 'habit:water')
    expect(bandDays(atMost, values({ 2: 2, 3: 2.1 }), range)).toEqual({ inRange: 1, total: 2 })
    const noisy = (7 * 60 + 40) * 60_000 / 3_600_000 - 1e-12
    const [hours] = goalBands([goal({ rule: 'mean-at-least', target: 7 + 40 / 60, share: null })], 'habit:water')
    expect(bandDays(hours, values({ 2: noisy }), range)).toEqual({ inRange: 1, total: 1 })
  })

  it('keeps the goals covering some shown day', () => {
    const bands = goalBands([goal()], 'habit:water')
    expect(bandsIn(bands, { start: day(8), end: day(10) })).toHaveLength(1)
    expect(bandsIn(bands, { start: day(9), end: day(10) })).toHaveLength(0)
  })

  it('soleLevel: one level only, never the pace of a total', () => {
    const levels = (...goals: Goal[]) => soleLevel(goalBands(goals, 'habit:water'), range)
    expect(levels(goal())).toBe(500)
    expect(levels(goal(), goal({ target: 600 }, { id: 'g2' }))).toBeNull()
    expect(levels(goal({ rule: 'total-at-least', share: null }))).toBeNull()
    expect(levels()).toBeNull()
  })
})
