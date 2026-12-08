import { afterEach, describe, expect, it } from 'vitest'

import { setLanguage } from '../i18n'

import type { Measure } from '../analysis/measures'
import { addDays } from '../stats/subjects'
import type { Observation } from '../stats/subjects'

import { buildReviewSheet } from './reviewSheet'
import { reviewMarkdown, reviewText, usualRangeText } from './reviewText'
import { longestRuns, movingRanges, usualRange } from './usualRange'

const BASE = { start: '2026-01-01', end: '2026-01-31' }
const PERIOD = { start: '2026-02-01', end: '2026-02-28' }

/** Baseline: 1–25 Jan, odd days 4 and even days 6, 13 Jan missing. */
function baseline(low = 4, high = 6): Observation[] {
  const days: Observation[] = []
  for (let day = 1; day <= 25; day++) {
    if (day === 13) continue
    days.push({ date: addDays('2025-12-31', day), value: day % 2 === 1 ? low : high })
  }
  return days
}

/** Period values from 1 Feb, one per day; null = no data that day. */
function period(values: (number | null)[]): Observation[] {
  return values.map((value, index) => ({ date: addDays('2026-02-01', index), value }))
}

describe('usualRange (hand-calculated XmR)', () => {
  it('centre, moving ranges and limits; a missing day breaks a moving range', () => {
    // 12 fours and 12 sixes → centre 5. Pairs 1–12 Jan (11) and 14–25 Jan (11): 22 ranges of 2
    // (12→14 Jan is not a pair; counted wrongly it would add a 0 and give 44 / 23 = 1.913).
    const points = baseline().map((o) => ({ date: o.date, value: o.value as number }))
    expect(movingRanges(points)).toHaveLength(22)

    const check = usualRange([...baseline(), ...period([5, 5, 5, 5, 5, 5, 5, 5])], BASE, PERIOD)
    expect(check.status).toBe('checked')
    if (check.status !== 'checked') return
    expect(check.centre).toBe(5)
    expect(check.meanMovingRange).toBe(2)
    expect(check.upper).toBeCloseTo(5 + 2.66 * 2, 10) // 10.32
    // 5 − 5.32 = −0.32 < 0 while every baseline value is ≥ 0: natural boundary 0.
    expect(check.lower).toBe(0)
    expect(check.baselineDays).toBe(24)
    expect(check.movingRanges).toBe(22)
  })

  it('keeps a negative lower limit when the baseline has negative values', () => {
    const check = usualRange([...baseline(-1, 1), ...period(Array(8).fill(0))], BASE, PERIOD)
    if (check.status !== 'checked') throw new Error('expected a check')
    expect(check.centre).toBe(0)
    expect(check.lower).toBeCloseTo(-5.32, 10)
  })

  it('8 days with data in a row above the centre: shift above (a missing day does not break the run)', () => {
    const check = usualRange([...baseline(), ...period([7, 7, 7, null, 7, 7, 7, 7, 7])], BASE, PERIOD)
    if (check.status !== 'checked') throw new Error('expected a check')
    expect(check.longestAbove).toBe(8)
    expect(check.shift).toBe('above')
    expect(usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, check)).toMatch(
      /^Shift above your usual level \(8 days with data in a row above the usual average\) · usual range 0 to 10\.3/,
    )
  })

  it('8 in a row below: shift below; 7 in a row: no shift', () => {
    const below = usualRange([...baseline(), ...period([3, 3, 3, 3, 3, 3, 3, 3])], BASE, PERIOD)
    if (below.status !== 'checked') throw new Error('expected a check')
    expect(below.shift).toBe('below')

    const seven = usualRange([...baseline(), ...period([7, 7, 7, 7, 7, 7, 7, 3, 7])], BASE, PERIOD)
    if (seven.status !== 'checked') throw new Error('expected a check')
    expect(seven.longestAbove).toBe(7)
    expect(seven.shift).toBeNull()
    expect(usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, seven)).toMatch(/^Within your usual range · /)
  })

  it('unchanged data (same ups and downs as before): within your usual range', () => {
    const check = usualRange([...baseline(), ...period([4, 6, 4, 6, 4, 6, 4, 6, 4, 6])], BASE, PERIOD)
    if (check.status !== 'checked') throw new Error('expected a check')
    expect(check).toMatchObject({ shift: null, daysAbove: 0, daysBelow: 0 })
    expect(usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, check)).toBe('Within your usual range · usual range 0 to 10.32 (usual average 5)')
  })

  it('a value exactly on the centre breaks a run', () => {
    expect(longestRuns([7, 7, 7, 7, 5, 7, 7, 7, 7], 5)).toEqual({ above: 4, below: 0 })
    expect(longestRuns([7, 3, 3, 7], 5)).toEqual({ above: 1, below: 2 })
  })

  it('counts days outside the limits (no lasting shift)', () => {
    const check = usualRange([...baseline(), ...period([11, 5, 4, 6, 5, 11, 4, 6])], BASE, PERIOD)
    if (check.status !== 'checked') throw new Error('expected a check')
    expect(check.daysAbove).toBe(2)
    expect(check.daysBelow).toBe(0)
    expect(check.shift).toBeNull()
    expect(usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, check)).toMatch(
      /^No lasting shift from your usual level · usual range .* · 2 days above that range$/,
    )
  })

  it('not enough data: < 20 baseline days, < 10 moving ranges, or < 8 period days', () => {
    const short = baseline().slice(0, 19)
    expect(usualRange([...short, ...period(Array(8).fill(5))], BASE, PERIOD).status).toBe('insufficient')
    expect(usualRange([...baseline(), ...period(Array(7).fill(5))], BASE, PERIOD)).toEqual({
      status: 'insufficient', baselineDays: 24, movingRanges: 22, periodDays: 7,
    })
    // 20 days with data, every other day: no consecutive pair at all.
    const sparse = Array.from({ length: 20 }, (_, index) => ({ date: addDays('2025-12-01', index * 2), value: 5 }))
    const check = usualRange([...sparse, ...period(Array(8).fill(5))], { start: '2025-12-01', end: '2026-01-31' }, PERIOD)
    expect(check).toMatchObject({ status: 'insufficient', baselineDays: 20, movingRanges: 0 })
    expect(usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, check)).toBe('Not enough data for this check')
  })

  it('clock times across midnight use the continuous axis (23:30 and 00:30 → usual average 00:00)', () => {
    const nights = baseline(23.5, 24.5)
    const check = usualRange([...nights, ...period(Array(8).fill(25))], BASE, PERIOD)
    if (check.status !== 'checked') throw new Error('expected a check')
    expect(check.centre).toBe(24)
    expect(check.meanMovingRange).toBe(1)
    expect(check.shift).toBe('above')
    const text = usualRangeText({ id: 'sleep:bedtime', label: 'Bedtime', group: '', kind: 'clock', unit: null, per: 'night' }, check)
    // 24 − 2.66 = 21.34 h = 21:20; 24 + 2.66 = 26.66 h = 02:40.
    expect(text).toContain('usual range 21:20 to 02:40 (usual average 00:00)')
    expect(text).toContain('8 nights with data in a row')
  })
})

describe('on the review sheet', () => {
  const measure = (kind: Measure['kind'], daily: Observation[]): Measure => ({
    id: `m-${kind}`, label: kind === 'binary' ? 'Meditated' : 'Water', group: 'Habits', kind, unit: kind === 'number' ? 'ml' : null, per: 'day', daily,
  })
  const input = (measures: Measure[]) => ({
    range: PERIOD, today: '2026-03-05', measures, goalMeasures: [], goals: [], habits: [], entries: [],
    displayTimezone: 'event' as const, measureIds: measures.map((item) => item.id), goalIds: [], includeComments: false,
  })

  it('the screen rows and the Markdown file carry the same result; checkbox measures are not checked', () => {
    // Baseline = the previous calendar period of equal length: 4–31 Jan for 1–28 Feb.
    const water = measure('number', [...baseline(1000, 1500).map((o) => ({ ...o, date: addDays(o.date, 6) })), ...period(Array(10).fill(2000))])
    const meditated = measure('binary', period([1, 0, 1, 1, 0, 1, 1, 1]))
    const sheet = buildReviewSheet(input([water, meditated]))
    expect(sheet.measures[0].usualRange).toMatchObject({ status: 'checked', shift: 'above' })
    expect(sheet.measures[1].usualRange).toBeNull()

    const text = reviewText(sheet, '2026-03-05')
    const row = text.measures[0].rows.find((item) => item.label === 'Usual range')
    expect(row?.text).toMatch(/^Shift above your usual level \(10 days with data in a row above the usual average\)/)
    expect(text.measures[1].rows.some((item) => item.label === 'Usual range')).toBe(false)
    expect(text.usualRangeNote).toMatch(/does not say why/)

    const markdown = reviewMarkdown(text)
    expect(markdown).toContain(`- **Usual range**: ${row?.text}`)
    expect(markdown).toContain('when a value depends on the day before'.replace('when', 'When'))
  })

  it('no note when no measure has the check', () => {
    const sheet = buildReviewSheet(input([measure('binary', period([1, 0, 1]))]))
    expect(reviewText(sheet, '2026-03-05').usualRangeNote).toBeNull()
  })
})

describe('French', () => {
  afterEach(() => setLanguage('en'))

  it('says the result in French', () => {
    setLanguage('fr')
    const check = usualRange([...baseline(), ...period([7, 7, 7, 7, 7, 7, 7, 7])], BASE, PERIOD)
    const text = usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, check)
    expect(text).toMatch(/^Décalage au-dessus de votre niveau habituel \(8 jours avec données d'affilée au-dessus de la moyenne habituelle\) · plage habituelle de 0 à /)
    expect(usualRangeText({ id: 'm', label: 'M', group: '', kind: 'number', unit: null, per: 'day' }, { status: 'insufficient', baselineDays: 3, movingRanges: 0, periodDays: 3 }))
      .toBe('Pas assez de données pour ce contrôle')
  })
})
