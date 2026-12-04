import type { Measure } from '../analysis/measures'
import type { Entry, Habit } from '../database/types'
import type { Goal } from '../goals/goals'
import type { Observation } from '../stats/subjects'

import type { ReviewInput } from './reviewSheet'

/** Made-up data for the review tests (hand-calculated figures in the comments). */

export function daily(start: string, values: (number | null)[]): Observation[] {
  const [year, month, day] = start.split('-').map(Number)
  return values.map((value, index) => ({ date: new Date(Date.UTC(year, month - 1, day + index)).toISOString().slice(0, 10), value }))
}

export function measure(fields: Partial<Measure> & Pick<Measure, 'id' | 'label' | 'kind'>): Measure {
  return { group: 'Habits', unit: null, per: 'day', daily: [], ...fields }
}

// Review period 01/07/2026–10/07/2026 (10 days, not a quarter):
// previous period 21/06–30/06/2026, one year earlier 01/07–10/07/2025.
export const RANGE = { start: '2026-07-01', end: '2026-07-10' }

// Mood: this period 1,2,3,4,5,9 on 6 days (one day null = missing) → mean 24/6 = 4;
// previous 2,2,3,3,5 on 5 days → mean 15/5 = 3; change +1 = +33.3 %; no data a year earlier.
export const mood = measure({
  id: 'habit:mood',
  label: 'Mood',
  kind: 'number',
  daily: [...daily('2026-06-21', [2, 2, 3, 3, 5]), ...daily('2026-07-01', [1, 2, null, 3, 4, 5, 9])],
})

// Meditated: this period 8 days, 6 done → 75 %; previous 5 days, 2 done → 40 %;
// a year earlier 2 days only → not enough data.
export const meditated = measure({
  id: 'habit:med',
  label: 'Meditated',
  kind: 'binary',
  daily: [...daily('2025-07-01', [1, 1]), ...daily('2026-06-21', [1, 0, 1, 0, 0]), ...daily('2026-07-01', [1, 1, 1, 1, 1, 1, 0, 0])],
})

// Bedtime (hours after midnight of the evening's date: 24 = 00:00):
// this period 5 nights at 00:00, previous 5 nights at 23:30 → 30 min later.
export const bedtime = measure({
  id: 'sleep:bedtime',
  label: 'Bedtime',
  group: 'Sleep',
  kind: 'clock',
  per: 'night',
  daily: [...daily('2026-06-21', [23.5, 23.5, 23.5, 23.5, 23.5]), ...daily('2026-07-01', [24, 24, 24, 24, 24])],
})

// Only 4 days: not enough data.
export const steps = measure({ id: 'health:steps', label: 'Steps', group: 'Health', kind: 'number', unit: 'steps', daily: daily('2026-07-01', [5000, 6000, 7000, 8000]) })

export const habits = [
  { id: 'mood', name: 'Mood', type: 'number' },
  { id: 'med', name: 'Meditated', type: 'checkbox' },
  { id: 'other', name: 'Other', type: 'number' },
] as unknown as Habit[]

function entry(id: string, habitId: string, occurredStart: string, comment: string | null, deletedAt: string | null = null): Entry {
  return { id, habitId, occurredStart, timezone: 'Europe/Paris', comment, deletedAt, value: 1, habitType: 'number', source: 'manual', externalId: null } as unknown as Entry
}

export const entries: Entry[] = [
  entry('e2', 'mood', '2026-07-05T18:00:00.000Z', 'Long walk *with* friends'),
  // 30/06 22:30 UTC = 01/07 00:30 in Paris: inside the period.
  entry('e1', 'mood', '2026-06-30T22:30:00.000Z', 'Started a new job'),
  entry('e3', 'mood', '2026-06-29T10:00:00.000Z', 'Before the period'),
  entry('e4', 'mood', '2026-07-06T10:00:00.000Z', 'Deleted', '2026-07-07T00:00:00.000Z'),
  entry('e5', 'mood', '2026-07-07T10:00:00.000Z', '   '),
  entry('e6', 'other', '2026-07-03T10:00:00.000Z', 'Not ticked'),
]

// Goal: mood on average at least 3 from 01/07 to 10/07/2026 (Paris) → mean 4, met, finished.
export const goal = {
  id: 'g1',
  title: 'Better mood',
  kind: 'process',
  progressMeasure: 'habit:mood',
  success: { measure: 'habit:mood', rule: 'mean-at-least', target: 3, share: null },
  startUtc: '2026-06-30T22:00:00.000Z',
  endUtc: '2026-07-10T21:59:59.000Z',
  timezone: 'Europe/Paris',
  createdAt: '2026-06-30T22:00:00.000Z',
  updatedAt: '2026-06-30T22:00:00.000Z',
} as unknown as Goal

export function input(changes: Partial<ReviewInput>): ReviewInput {
  const measures = [mood, meditated, bedtime, steps]
  return {
    range: RANGE,
    today: '2026-12-04',
    measures,
    goalMeasures: measures,
    goals: [goal],
    habits,
    entries,
    displayTimezone: 'event',
    measureIds: [],
    goalIds: [],
    includeComments: false,
    ...changes,
  }
}
