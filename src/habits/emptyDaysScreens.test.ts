import { describe, expect, it } from 'vitest'

import { buildMeasures } from '../analysis/measures'
import { habitDailyObservations } from '../dashboard/observations'
import { inRange } from '../dashboard/periods'
import type { Entry, Habit } from '../database/types'
import { goalProgress } from '../goals/goals'
import { buildReviewSheet } from '../review/reviewSheet'
import { reviewMarkdown, reviewText } from '../review/reviewText'
import { processSleep } from '../sleep/engine/processSleep'

/**
 * The rule is applied in ONE place (habitDailyObservations), so the
 * Dashboard panel, the measures (Analysis, Review, Goals, local AI) and the
 * review sheet's text all show the same figure for the same period.
 */

const RECORD = {
  syncStatus: 'pending' as const, revision: 1, syncedRevision: null,
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null,
}
const study: Habit = { ...RECORD, id: 'study', name: 'Study', type: 'stopwatch', unit: null, labelOptions: null, color: '#2563eb', archived: false, sortOrder: 0 }

function session(day: string): Entry {
  const start = `2026-11-${day}T08:00:00.000Z`
  const end = `2026-11-${day}T10:00:00.000Z`
  return {
    ...RECORD, id: `s${day}`, habitId: 'study', habitType: 'stopwatch', source: 'manual', externalId: null, comment: null,
    timezone: 'Europe/Paris', occurredStart: start, occurredEnd: end, value: { segments: [{ start, end }] },
  }
}

// 2 h on 5 days of 2–15 Nov; rule from 2 Nov; today 16 Nov → 14 days, 9 filled.
const entries = ['02', '04', '07', '10', '13'].map(session)
const TODAY = '2026-11-16'
const RANGE = { start: '2026-11-02', end: '2026-11-15' }
const data = {
  habits: [study], entries, sleep: processSleep([]), screenTime: [], location: [], placeNames: {},
  displayTimezone: 'event' as const,
  emptyDayRules: { study: { from: '2026-11-02', until: null } },
}

describe('same figures on every screen', () => {
  it('Dashboard panel, measures, review sheet and goal progress agree: 10 h ÷ 14 days = 42.86 min', () => {
    const dashboard = inRange(habitDailyObservations(study, entries, 'event', { rules: data.emptyDayRules, today: TODAY }), RANGE)
    const measure = buildMeasures(data, TODAY, TODAY).find((item) => item.id === 'habit:study')!
    expect(inRange(measure.daily, RANGE)).toEqual(dashboard)
    expect(measure.label).toBe('Study (empty days count as 0)')

    const expectedHours = 10 / 14
    const sheet = buildReviewSheet({
      range: RANGE, today: TODAY, measures: [measure], goalMeasures: [measure], goals: [], habits: [study], entries,
      displayTimezone: 'event', measureIds: [measure.id], goalIds: [], includeComments: false,
    })
    const line = sheet.measures[0]
    expect(line.current.value).toBeCloseTo(expectedHours, 10)
    expect(line.current.daysWithData).toBe(14)
    expect(line.current.filledDays).toBe(9)

    const goal = goalProgress({ success: { measure: 'habit:study', rule: 'mean-at-least', target: 0.5, share: null } }, RANGE, measure.daily, TODAY)
    expect(goal.value).toBeCloseTo(expectedHours, 10)
    expect(goal.daysWithData).toBe(14)

    const markdown = reviewMarkdown(reviewText(sheet, TODAY))
    expect(markdown).toContain('Study (empty days count as 0)')
    expect(markdown).toContain('14 of 14 days with data, including 9 empty days counted as 0')
  })

  it('turning the rule off restores the previous figures', () => {
    const off = buildMeasures({ ...data, emptyDayRules: {} }, TODAY, TODAY).find((item) => item.id === 'habit:study')!
    expect(off.label).toBe('Study')
    expect(inRange(off.daily, RANGE).map((o) => o.value)).toEqual([2, 2, 2, 2, 2])
  })
})
