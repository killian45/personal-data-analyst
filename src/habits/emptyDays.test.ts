import { describe, expect, it } from 'vitest'

import { habitDailyObservations } from '../dashboard/observations'
import type { Entry, Habit } from '../database/types'
import { mean as meanOf } from '../stats/descriptive'
import { checkboxSummary } from '../stats/habitSummaries'

import {
  allowsEmptyDayRule,
  countFilled,
  defaultEmptyDayStart,
  emptyDayWindow,
  fillEmptyDays,
  isIsoDate,
  parseEmptyDayRules,
  rulesAfterArchive,
  serializeEmptyDayRules,
  withEmptyDayRule,
} from './emptyDays'
import type { EmptyDayRules } from './emptyDays'
import type { Observation } from '../stats/subjects'

const RECORD = {
  syncStatus: 'pending' as const,
  revision: 1,
  syncedRevision: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  deletedAt: null,
}
const HABIT = { ...RECORD, color: '#2563eb', archived: false, sortOrder: 0, unit: null, labelOptions: null }

const study: Habit = { ...HABIT, id: 'study', name: 'Study', type: 'stopwatch' }
const coffee: Habit = { ...HABIT, id: 'coffee', name: 'Coffee', type: 'number', dailyAggregation: 'sum', target: null }
const weight: Habit = { ...HABIT, id: 'weight', name: 'Weight', type: 'number', dailyAggregation: 'mean', target: null }
const gym: Habit = { ...HABIT, id: 'gym', name: 'Gym', type: 'checkbox' }

/** A stopwatch session of `hours` starting at `start` (UTC). */
function session(id: string, start: string, hours: number, timezone = 'Europe/Paris'): Entry {
  const end = new Date(Date.parse(start) + hours * 3_600_000).toISOString()
  return {
    ...RECORD, id, habitId: 'study', habitType: 'stopwatch', source: 'manual', externalId: null, comment: null,
    timezone, occurredStart: start, occurredEnd: end, value: { segments: [{ start, end }] },
  }
}

function count(id: string, start: string, value: number): Entry {
  return {
    ...RECORD, id, habitId: 'coffee', habitType: 'number', source: 'manual', externalId: null, comment: null,
    timezone: 'Europe/Paris', occurredStart: start, occurredEnd: null, value,
  }
}

function done(id: string, start: string, value: boolean): Entry {
  return {
    ...RECORD, id, habitId: 'gym', habitType: 'checkbox', source: 'manual', externalId: null, comment: null,
    timezone: 'Europe/Paris', occurredStart: start, occurredEnd: null, value,
  }
}

const mean = (values: (number | null)[]) => meanOf(values.filter((value): value is number => value !== null))

describe('rules setting', () => {
  it('reads valid rules and refuses anything else', () => {
    expect(parseEmptyDayRules('{"a":{"from":"2026-11-01","until":null},"b":{"from":"2026-01-31","until":"2026-02-28"}}')).toEqual({
      a: { from: '2026-11-01', until: null },
      b: { from: '2026-01-31', until: '2026-02-28' },
    })
    expect(parseEmptyDayRules('{}')).toEqual({})
    for (const bad of [
      'not json', '[]', 'null', '"x"',
      '{"a":{"from":"2026-02-30","until":null}}', // no 30 February
      '{"a":{"from":"01/11/2026","until":null}}',
      '{"a":{"from":"2026-11-01"}}', // until missing
      '{"a":{"from":"2026-11-01","until":null,"extra":1}}',
      '{"":{"from":"2026-11-01","until":null}}',
      '{"a":null}',
    ]) {
      expect(parseEmptyDayRules(bad), bad).toBeNull()
    }
  })

  it('writes the same text for the same rules, whatever the order', () => {
    const one: EmptyDayRules = { b: { from: '2026-11-02', until: null }, a: { from: '2026-11-01', until: null } }
    const two: EmptyDayRules = { a: { from: '2026-11-01', until: null }, b: { from: '2026-11-02', until: null } }
    expect(serializeEmptyDayRules(one)).toBe(serializeEmptyDayRules(two))
    expect(parseEmptyDayRules(serializeEmptyDayRules(one))).toEqual(two)
  })

  it('sets and removes one habit without touching the others', () => {
    const rules = withEmptyDayRule({ a: { from: '2026-11-01', until: null } }, 'b', { from: '2026-11-05', until: null })
    expect(Object.keys(rules).sort()).toEqual(['a', 'b'])
    expect(withEmptyDayRule(rules, 'a', null)).toEqual({ b: { from: '2026-11-05', until: null } })
  })

  it('checks real calendar dates', () => {
    expect(isIsoDate('2028-02-29')).toBe(true)
    expect(isIsoDate('2026-02-29')).toBe(false)
    expect(isIsoDate('2026-13-01')).toBe(false)
  })
})

describe('allowsEmptyDayRule', () => {
  it('only stopwatch, checkbox and number habits with a daily total', () => {
    expect(allowsEmptyDayRule(study)).toBe(true)
    expect(allowsEmptyDayRule(gym)).toBe(true)
    expect(allowsEmptyDayRule(coffee)).toBe(true)
    expect(allowsEmptyDayRule(weight)).toBe(false)
    expect(allowsEmptyDayRule({ type: 'label' })).toBe(false)
    expect(allowsEmptyDayRule({ type: 'text' })).toBe(false)
  })
})

describe('emptyDayWindow', () => {
  const rule = { from: '2026-11-01', until: null }

  it('from the start date to yesterday, never today', () => {
    expect(emptyDayWindow(rule, study, '2026-11-08', null)).toEqual({ start: '2026-11-01', end: '2026-11-07' })
  })

  it('none without a rule, or when the start date is today or later', () => {
    expect(emptyDayWindow(undefined, study, '2026-11-08', null)).toBeNull()
    expect(emptyDayWindow({ from: '2026-11-08', until: null }, study, '2026-11-08', null)).toBeNull()
    expect(emptyDayWindow({ from: '2026-12-01', until: null }, study, '2026-11-08', null)).toBeNull()
  })

  it('archived habit: stops at until, or at the last entry without one', () => {
    const archived = { archived: true }
    expect(emptyDayWindow({ from: '2026-11-01', until: '2026-11-04' }, archived, '2026-11-20', '2026-11-02')).toEqual({ start: '2026-11-01', end: '2026-11-04' })
    expect(emptyDayWindow(rule, archived, '2026-11-20', '2026-11-06')).toEqual({ start: '2026-11-01', end: '2026-11-06' })
    expect(emptyDayWindow(rule, archived, '2026-11-20', null)).toBeNull()
    // until is only used while archived
    expect(emptyDayWindow({ from: '2026-11-01', until: '2026-11-04' }, study, '2026-11-08', null)).toEqual({ start: '2026-11-01', end: '2026-11-07' })
  })

  it('archiving sets until to the day before; bringing back clears it', () => {
    const rules: EmptyDayRules = { study: rule }
    const archived = rulesAfterArchive(rules, 'study', true, '2026-11-10')
    expect(archived.study).toEqual({ from: '2026-11-01', until: '2026-11-09' })
    expect(rulesAfterArchive(archived, 'study', false, '2026-11-15').study).toEqual(rule)
    // Without a rule nothing changes (same object: nothing to save).
    expect(rulesAfterArchive(rules, 'gym', true, '2026-11-10')).toBe(rules)
  })

  it('default start: first entry date, or today', () => {
    expect(defaultEmptyDayStart('2026-10-03', '2026-11-08')).toBe('2026-10-03')
    expect(defaultEmptyDayStart(null, '2026-11-08')).toBe('2026-11-08')
  })
})

describe('fillEmptyDays', () => {
  it('adds a marked 0 for each date without a value and keeps real values', () => {
    const filled = fillEmptyDays([{ date: '2026-11-02', value: 3 }], { start: '2026-11-01', end: '2026-11-03' })
    expect(filled).toEqual([
      { date: '2026-11-01', value: 0, filled: true },
      { date: '2026-11-02', value: 3 },
      { date: '2026-11-03', value: 0, filled: true },
    ])
    expect(countFilled(filled)).toBe(2)
    expect(fillEmptyDays([{ date: '2026-11-02', value: 3 }], null)).toEqual([{ date: '2026-11-02', value: 3 }])
  })
})

describe('habitDailyObservations with the rule (hand-calculated)', () => {
  // Week Mon 2 – Sun 8 Nov 2026; today = Mon 9 Nov. 2 h of study on 3 days.
  const entries = [
    session('a', '2026-11-02T08:00:00.000Z', 2),
    session('b', '2026-11-04T08:00:00.000Z', 2),
    session('c', '2026-11-07T08:00:00.000Z', 2),
  ]
  const week = (daily: Observation[]) =>
    daily.filter((o) => o.date >= '2026-11-02' && o.date <= '2026-11-08')

  it('rule on: 6 h over 7 days = 0.857 h ≈ 51.4 min a day; rule off: 2 h a day with data', () => {
    const on = week(habitDailyObservations(study, entries, 'event', { rules: { study: { from: '2026-11-02', until: null } }, today: '2026-11-09' }))
    expect(on).toHaveLength(7)
    expect(countFilled(on)).toBe(4)
    expect((mean(on.map((o) => o.value)) ?? 0) * 60).toBeCloseTo(360 / 7, 6) // 51.428… min

    const off = week(habitDailyObservations(study, entries, 'event', { rules: {}, today: '2026-11-09' }))
    expect(off).toHaveLength(3)
    expect(mean(off.map((o) => o.value))).toBe(2)
  })

  it('start date in the middle: days before it stay missing', () => {
    const daily = week(habitDailyObservations(study, entries, 'event', { rules: { study: { from: '2026-11-05', until: null } }, today: '2026-11-09' }))
    // Real 2, 4, 7 Nov + filled 5, 6, 8 Nov; 3 Nov stays missing.
    expect(daily.map((o) => `${o.date}=${o.value}${o.filled ? '*' : ''}`)).toEqual([
      '2026-11-02=2', '2026-11-04=2', '2026-11-05=0*', '2026-11-06=0*', '2026-11-07=2', '2026-11-08=0*',
    ])
    expect(mean(daily.map((o) => o.value))).toBe(1) // 6 h / 6 days
  })

  it('today without an entry is not filled; today with an entry counts', () => {
    const rules = { study: { from: '2026-11-02', until: null } }
    const withoutToday = habitDailyObservations(study, entries, 'event', { rules, today: '2026-11-08' })
    expect(withoutToday.at(-1)).toEqual({ date: '2026-11-07', value: 2 })

    const withToday = habitDailyObservations(study, [...entries, session('d', '2026-11-08T08:00:00.000Z', 1)], 'event', { rules, today: '2026-11-08' })
    expect(withToday.at(-1)).toEqual({ date: '2026-11-08', value: 1 })
  })

  it('archived habit: no zeros after until', () => {
    const archived: Habit = { ...study, archived: true }
    const daily = habitDailyObservations(archived, entries, 'event', { rules: { study: { from: '2026-11-02', until: '2026-11-05' } }, today: '2026-11-20' })
    expect(daily.map((o) => o.date)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-07'])
  })

  it('clock-change week (Paris, Sun 29 March 2026): 7 dates, none doubled or dropped', () => {
    const springEntries = [
      session('s1', '2026-03-23T07:00:00.000Z', 1), // Mon, UTC+1
      session('s2', '2026-03-29T00:30:00.000Z', 1), // Sun 01:30 local, just before the change
      session('s3', '2026-03-29T22:30:00.000Z', 1), // Mon 30 00:30 local (UTC+2)
    ]
    const daily = habitDailyObservations(study, springEntries, 'event', { rules: { study: { from: '2026-03-23', until: null } }, today: '2026-03-31' })
    expect(daily.map((o) => o.date)).toEqual([
      '2026-03-23', '2026-03-24', '2026-03-25', '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30',
    ])
    expect(daily.map((o) => o.value)).toEqual([1, 0, 0, 0, 0, 0, 1, 1])
  })

  it('number habit with a daily total: empty days are 0', () => {
    const daily = habitDailyObservations(coffee, [count('a', '2026-11-02T08:00:00.000Z', 3), count('b', '2026-11-02T14:00:00.000Z', 1)], 'event', {
      rules: { coffee: { from: '2026-11-02', until: null } },
      today: '2026-11-05',
    })
    expect(daily).toEqual([
      { date: '2026-11-02', value: 4 },
      { date: '2026-11-03', value: 0, filled: true },
      { date: '2026-11-04', value: 0, filled: true },
    ])
  })

  it('number habit with a daily average: never filled, even with a stored rule', () => {
    const entry = { ...count('a', '2026-11-02T08:00:00.000Z', 72), habitId: 'weight' }
    const daily = habitDailyObservations(weight, [entry], 'event', { rules: { weight: { from: '2026-11-01', until: null } }, today: '2026-11-05' })
    expect(daily).toEqual([{ date: '2026-11-02', value: 72 }])
  })

  it('checkbox: empty days are not done, in the share and the streaks', () => {
    // Done 2 and 3 Nov, empty 4 Nov, done 5 Nov; today 6 Nov.
    const daily = habitDailyObservations(gym, [
      done('a', '2026-11-02T08:00:00.000Z', true),
      done('b', '2026-11-03T08:00:00.000Z', true),
      done('c', '2026-11-05T08:00:00.000Z', true),
    ], 'event', { rules: { gym: { from: '2026-11-02', until: null } }, today: '2026-11-06' })
    const range = { start: '2026-11-02', end: '2026-11-05' }
    const summary = checkboxSummary(daily.map((o) => ({ date: o.date, done: o.value === 1 })), range)
    expect(summary.completionRate).toBe(3 / 4)
    expect(summary.longestStreak).toBe(2)
    expect(summary.currentStreak).toBe(1) // the empty 4 Nov broke the streak

    const off = habitDailyObservations(gym, [
      done('a', '2026-11-02T08:00:00.000Z', true),
      done('b', '2026-11-03T08:00:00.000Z', true),
      done('c', '2026-11-05T08:00:00.000Z', true),
    ], 'event', { rules: {}, today: '2026-11-06' })
    const before = checkboxSummary(off.map((o) => ({ date: o.date, done: o.value === 1 })), range)
    expect(before.completionRate).toBe(1)
    expect(before.currentStreak).toBe(3)
  })
})
