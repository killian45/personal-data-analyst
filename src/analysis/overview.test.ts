import { describe, expect, it } from 'vitest'

import { benjaminiHochberg, correlate } from '../stats/correlation'
import { addDays } from '../stats/subjects'

import type { Measure } from './measures'
import { buildOverview, linkedByConstruction, MAX_OVERVIEW_MEASURES, measureWindow, rankAllPairs } from './overview'

const m = (id: string, values: (number | null)[], start = '2026-10-01', step = 2): Measure => ({
  id, label: id, group: 'Habits', kind: 'number', unit: null, per: 'day',
  daily: values.map((value, i) => ({ date: addDays(start, i * step), value })),
})

// Every other day (no day-to-day correction), 12 days.
const A = m('A', [1, 3, 2, 4, 1, 2, 5, 3, 2, 4, 1, 3])
const B = m('B', [2, 6, 4, 9, 2, 4, 10, 6, 5, 8, 2, 6]) // almost 2 × A
const C = m('C', [5, 1, 4, 2, 3, 5, 1, 2, 4, 3, 5, 2]) // unrelated-ish
const SHORT = m('Short', [1, 2, 3, 4, 5]) // too few days
const FLAT = m('Flat', Array(12).fill(7)) // no variation

describe('measureWindow', () => {
  it('keeps X days in the range and Y days in the range moved by the delay', () => {
    const range = { start: '2026-10-03', end: '2026-10-07' }
    expect(measureWindow(A, range, 0).map((o) => o.date)).toEqual(['2026-10-03', '2026-10-05', '2026-10-07'])
    expect(measureWindow(A, range, 2).map((o) => o.date)).toEqual(['2026-10-05', '2026-10-07', '2026-10-09'])
    expect(measureWindow(A, null, 3)).toBe(A.daily)
  })
})

describe('buildOverview', () => {
  it('compares every pair once, adjusts p-values over the comparable pairs, and sorts by strength', () => {
    const overview = buildOverview([A, B, C, SHORT, FLAT], null)
    expect(overview.pairs).toBe(10) // 5 measures → 5·4/2
    // Comparable: A–B, A–C, B–C. Pairs with Short: too few days; with Flat: no variation.
    expect(overview.comparisons).toBe(3)

    const names = overview.rows.map((row) => `${row.x.id}-${row.y.id}:${row.result.status}`)
    expect(names[0]).toBe('A-B:ok') // strongest first
    expect(names.slice(3)).toEqual([
      'A-Flat:no-variation', 'B-Flat:no-variation', 'C-Flat:no-variation',
      'A-Short:too-few-days', 'B-Short:too-few-days', 'C-Short:too-few-days', 'Short-Flat:too-few-days',
    ])

    // Adjusted p-values equal Benjamini–Hochberg over the three comparable pairs.
    const ps = [correlate(A.daily, B.daily), correlate(A.daily, C.daily), correlate(B.daily, C.daily)].map((r) => r.pearson!.p)
    const expected = benjaminiHochberg(ps)
    const byPair = new Map(overview.rows.map((row) => [`${row.x.id}-${row.y.id}`, row.adjustedP]))
    expect([byPair.get('A-B'), byPair.get('A-C'), byPair.get('B-C')]).toEqual(expected)
    expect(byPair.get('A-Short')).toBeNull()
  })

  it('applies the date range', () => {
    const overview = buildOverview([A, B], { start: '2026-10-01', end: '2026-10-10' })
    expect(overview.rows[0].result.status).toBe('too-few-days') // only 5 days in range
    expect(overview.rows[0].result.n).toBe(5)
  })

  it('handles fewer than two measures and refuses too many', () => {
    expect(buildOverview([A], null)).toEqual({ rows: [], comparisons: 0, pairs: 0 })
    const many = Array.from({ length: MAX_OVERVIEW_MEASURES + 1 }, (_, i) => m(`M${i}`, [1, 2]))
    expect(() => buildOverview(many, null)).toThrow(/at most 20/)
  })
})

describe('rankAllPairs (all relations, strongest first)', () => {
  const withId = (measure: Measure, id: string, uses?: string[]): Measure => ({ ...measure, id, label: id, uses })
  const sleepA = withId(A, 'sleep:duration')
  const sleepB = withId(B, 'sleep:bedtime')
  const placeA = withId(A, 'location:in:home')
  const placeB = withId(B, 'location:away:home')
  const formula = withId(B, 'formula:f1', ['habit:A'])
  const habitA = withId(A, 'habit:A')

  it('knows which pairs are linked by how they are measured', () => {
    expect(linkedByConstruction(sleepA, sleepB)).toBe(true)
    expect(linkedByConstruction(placeA, placeB)).toBe(true)
    expect(linkedByConstruction(withId(A, 'health:steps'), withId(B, 'health:distance'))).toBe(true)
    expect(linkedByConstruction(formula, habitA)).toBe(true)
    expect(linkedByConstruction(habitA, formula)).toBe(true)
    // Two labels of one label habit are linked; labels of different habits are not.
    expect(linkedByConstruction(withId(A, 'label:h1:R29vZA'), withId(B, 'label:h1:QmFk'))).toBe(true)
    expect(linkedByConstruction(withId(A, 'label:h1:R29vZA'), withId(B, 'label:h2:R29vZA'))).toBe(false)
    expect(linkedByConstruction(withId(A, 'label:h1:R29vZA'), habitA)).toBe(false)
    // Two habits, or measures from different sources, are not linked.
    expect(linkedByConstruction(habitA, withId(B, 'habit:B'))).toBe(false)
    expect(linkedByConstruction(sleepA, placeA)).toBe(false)
    expect(linkedByConstruction(formula, withId(C, 'habit:C'))).toBe(false)
  })

  it('leaves linked pairs out unless asked, lists only pairs with a coefficient, strongest first', () => {
    const measures = [sleepA, sleepB, withId(C, 'habit:C'), SHORT, FLAT]
    const ranking = rankAllPairs(measures, null)
    // 10 pairs, 1 linked (the two sleep measures) left out → 9 compared.
    expect(ranking.linkedLeftOut).toBe(1)
    expect(ranking.pairs).toBe(9)
    // Comparable: sleep:duration–habit:C and sleep:bedtime–habit:C.
    expect(ranking.comparisons).toBe(2)
    expect(ranking.rows.map((row) => `${row.x.id}-${row.y.id}`)).toHaveLength(2)
    const sizes = ranking.rows.map((row) => Math.abs(row.result.pearson!.value))
    expect(sizes[0]).toBeGreaterThanOrEqual(sizes[1])

    const all = rankAllPairs(measures, null, true)
    expect(all.linkedLeftOut).toBe(0)
    expect(all.pairs).toBe(10)
    expect(`${all.rows[0].x.id}-${all.rows[0].y.id}`).toBe('sleep:duration-sleep:bedtime') // the strongest, now included
    // Adjusted over the 3 comparable pairs.
    const ps = all.rows.map((row) => row.result.pearson!.p)
    const expected = benjaminiHochberg(ps)
    expect(all.rows.map((row) => row.adjustedP)).toEqual(expected)
  })

  it('has no cap on the number of measures', () => {
    const many = Array.from({ length: MAX_OVERVIEW_MEASURES + 5 }, (_, i) =>
      m(`M${i}`, A.daily.map((o, k) => (o.value as number) * (i + 1) + ((k * (i + 3)) % 5))))
    const ranking = rankAllPairs(many, null)
    expect(ranking.pairs).toBe((25 * 24) / 2)
    expect(ranking.rows.length).toBe(ranking.pairs)
    for (let k = 1; k < ranking.rows.length; k += 1) {
      const before = ranking.rows[k - 1].result
      const after = ranking.rows[k].result
      if (before.status === after.status) expect(Math.abs(before.pearson!.value)).toBeGreaterThanOrEqual(Math.abs(after.pearson!.value))
    }
  })

  it('handles fewer than two measures', () => {
    expect(rankAllPairs([A], null)).toEqual({ rows: [], pairs: 0, comparisons: 0, linkedLeftOut: 0 })
  })
})
