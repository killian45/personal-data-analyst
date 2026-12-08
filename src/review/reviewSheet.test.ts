import { describe, expect, it } from 'vitest'

import { bedtime, input, meditated, mood, RANGE, steps } from './reviewFixtures.test-helpers'
import { buildReviewSheet } from './reviewSheet'

describe('buildReviewSheet (hand-calculated figures)', () => {
  it('only the ticked measures appear, in the order of the measure list', () => {
    const sheet = buildReviewSheet(input({ measureIds: [bedtime.id, mood.id] }))
    expect(sheet.measures.map((line) => line.measure.id)).toEqual(['habit:mood', 'sleep:bedtime'])
    expect(sheet.goals).toEqual([])
    expect(sheet.comments).toBeNull()
    expect(buildReviewSheet(input({})).measures).toEqual([])
  })

  it('periods: 10 days, compared with the 10 days before and the same dates a year earlier', () => {
    const sheet = buildReviewSheet(input({}))
    expect(sheet.days).toBe(10)
    expect(sheet.previousRange).toEqual({ start: '2026-06-21', end: '2026-06-30' })
    expect(sheet.yearRange).toEqual({ start: '2025-07-01', end: '2025-07-10' })
  })

  it('number: mean of the days with data (a missing day is not a zero), change and percent', () => {
    const [line] = buildReviewSheet(input({ measureIds: [mood.id] })).measures
    // 1+2+3+4+5+9 = 24 over 6 days (the null day is left out; with it as 0 the mean would be 3.43).
    expect(line.current).toEqual({ range: RANGE, days: 10, daysWithData: 6, filledDays: 0, daysDone: null, value: 4 })
    expect(line.previous).toMatchObject({ days: 10, daysWithData: 5, value: 3, insufficient: false, absolute: 1 })
    expect(line.previous.percent).toBeCloseTo(33.333, 3)
    // No data a year earlier: left out.
    expect(line.yearEarlier).toBeNull()
  })

  it('checkbox: share of the days with data that were done', () => {
    const [line] = buildReviewSheet(input({ measureIds: [meditated.id] })).measures
    expect(line.current).toMatchObject({ daysWithData: 8, daysDone: 6, value: 0.75 })
    expect(line.previous).toMatchObject({ daysWithData: 5, daysDone: 2, value: 0.4, insufficient: false })
    expect(line.previous.absolute).toBeCloseTo(0.35, 10)
    // A year earlier: 2 days with data → shown, but not enough to compare.
    expect(line.yearEarlier).toMatchObject({ daysWithData: 2, daysDone: 2, value: null, insufficient: true, absolute: null })
  })

  it('clock time: change in hours, never a percent', () => {
    const [line] = buildReviewSheet(input({ measureIds: [bedtime.id] })).measures
    expect(line.current.value).toBe(24)
    expect(line.previous).toMatchObject({ value: 23.5, absolute: 0.5, percent: null })
  })

  it('fewer than 5 days with data: no value and no change', () => {
    const [line] = buildReviewSheet(input({ measureIds: [steps.id] })).measures
    expect(line.current).toMatchObject({ daysWithData: 4, value: null })
    expect(line.previous).toMatchObject({ daysWithData: 0, insufficient: true, absolute: null, percent: null })
  })

  it('a ticked goal: its own dates, progress and whether the target is met', () => {
    const [line] = buildReviewSheet(input({ goalIds: ['g1'] })).goals
    expect(line.period).toEqual({ start: '2026-07-01', end: '2026-07-10' })
    expect(line.progress).toMatchObject({ status: 'finished', daysWithData: 6, value: 4, met: true })
    // Its measure removed meanwhile: shown as such.
    const [orphan] = buildReviewSheet(input({ goalIds: ['g1'], goalMeasures: [] })).goals
    expect(orphan).toMatchObject({ measure: null, progress: null })
  })

  it('comments only when chosen: ticked habits, inside the period (local date), not deleted or empty, in time order', () => {
    expect(buildReviewSheet(input({ measureIds: [mood.id] })).comments).toBeNull()
    const sheet = buildReviewSheet(input({ measureIds: [mood.id], includeComments: true }))
    expect(sheet.comments).toEqual([
      {
        habitName: 'Mood',
        comments: [
          { date: '2026-07-01', text: 'Started a new job' },
          { date: '2026-07-05', text: 'Long walk *with* friends' },
        ],
      },
    ])
  })
})
