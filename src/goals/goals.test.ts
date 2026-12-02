import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { validateSettingRecord } from '../backup/restore/validateRecords'
import { db } from '../database/db'
import { putSetting } from '../database/settings'

import { baselineShare, cleanProfile, EMPTY_PROFILE, GoalFieldError, goalProgress, goalTargets, parseGoals, parseProfile, rulesFor, validateGoal } from './goals'
import type { Goal } from './goals'
import { deleteGoal, loadGoals, loadProfile, saveGoal, saveProfile } from './goalsStore'

const goal = (changes: Partial<Goal> = {}): Goal => ({
  id: 'g1', title: 'Sleep 7 h 30 on average', kind: 'outcome', progressMeasure: 'sleep:duration',
  success: { measure: 'sleep:duration', rule: 'mean-at-least', target: 7.5, share: null },
  intention: 'Feel rested', requirements: { relevant: true, accessible: true, variable: true, distinct: true }, ambitiousRealistic: true, startUtc: '2026-11-01T07:00:00.000Z', endUtc: '2026-11-10T21:00:00.000Z', timezone: 'Europe/Paris',
  createdAt: '2026-10-31T10:00:00.000Z', updatedAt: '2026-10-31T10:00:00.000Z', ...changes,
})
const period = { start: '2026-11-01', end: '2026-11-10' }
const days = (values: (number | null)[], start = 1) =>
  values.flatMap((value, index) => (value === null ? [] : [{ date: `2026-11-${String(start + index).padStart(2, '0')}`, value }]))

describe('validateGoal (every field required)', () => {
  it('accepts a complete goal', () => {
    expect(() => validateGoal(goal())).not.toThrow()
  })

  it('names the missing or wrong field', () => {
    expect(() => validateGoal(goal({ title: '  ' }))).toThrow('Describe the goal')
    expect(() => validateGoal(goal({ progressMeasure: '' }))).toThrow('Choose the progress measure')
    expect(() => validateGoal(goal({ success: { measure: 'sleep:duration', rule: 'days-at-least', target: 7, share: null } }))).toThrow('share of days')
    expect(() => validateGoal(goal({ intention: ' ' }))).toThrow('Write your intention')
    expect(() => validateGoal(goal({ ambitiousRealistic: 'yes' as never }))).toThrow('ambitious yet realistic')
    expect(() => validateGoal(goal({ endUtc: '2026-11-01T07:00:00.000Z' }))).toThrow('finish must be after the start')
  })

  it('asks new goals for an intention, a yes/no answer and process or outcome', () => {
    const complete = (changes: Partial<Goal>) => () => validateGoal(goal({ progressTarget: { rule: 'mean-at-least', target: 7, share: null }, ...changes }), { complete: true })
    expect(complete({})).not.toThrow()
    expect(complete({ ambitiousRealistic: false })).not.toThrow()
    expect(complete({ intention: undefined })).toThrow('Write your intention')
    // The four requirements (since 2026-12-01): each answered; "no" is an answer.
    expect(complete({ requirements: undefined })).toThrow('Answer the four questions')
    expect(complete({ requirements: { relevant: true, accessible: false, variable: true, distinct: false } })).not.toThrow()
    expect(complete({ requirements: { relevant: true } as never })).toThrow('Answer the four questions')
    // Goals made before have none: still read; a broken answer is refused.
    expect(() => validateGoal(goal({ requirements: undefined }))).not.toThrow()
    expect(() => validateGoal(goal({ requirements: { relevant: 'yes' } as never }))).toThrow('Answer the four questions')
    expect(complete({ ambitiousRealistic: undefined })).toThrow('ambitious yet realistic')
    expect(complete({ kind: 'other' })).toThrow('a process or an outcome')
  })

  it('outcome goals: the process measure has its own target (required for new ones)', () => {
    const processTarget = { rule: 'days-at-least', target: 30, share: 80 } as const
    expect(() => validateGoal(goal({ progressTarget: processTarget }), { complete: true })).not.toThrow()
    expect(() => validateGoal(goal(), { complete: true })).toThrow('progress measure’s target')
    // Outcome goals made before 2026-11-26 have none: still read.
    expect(() => validateGoal(goal())).not.toThrow()
    expect(() => validateGoal(goal({ progressTarget: { ...processTarget, share: null } }))).toThrow('share of days')
    expect(() => validateGoal(goal({ progressTarget: { rule: 'nope' as never, target: 1, share: null } }))).toThrow('progress measure’s target')
    // A process goal's success already applies to its process measure: a target
    // left behind (older app version changing the kind) is read, then ignored.
    const leftOver = goal({ kind: 'process', progressTarget: processTarget })
    expect(parseGoals(JSON.stringify([leftOver]))).toEqual([leftOver])
    expect(goalTargets(leftOver)).toHaveLength(1)
  })

  it('goalTargets: the success target, then the process target with its measure', () => {
    const outcome = goal({ progressMeasure: 'habit:reading', progressTarget: { rule: 'total-at-least', target: 200, share: null } })
    expect(goalTargets(outcome)).toEqual([
      { role: 'success', success: outcome.success },
      { role: 'progress', success: { measure: 'habit:reading', rule: 'total-at-least', target: 200, share: null } },
    ])
    expect(goalTargets(goal())).toHaveLength(1)
  })

  it('still reads goals made before 2026-11-25, with their ratings kept', () => {
    const { intention: _intention, ambitiousRealistic: _answer, ...rest } = goal({ kind: 'other', ambition: 6, realism: 7 })
    expect(parseGoals(JSON.stringify([rest]))).toEqual([rest])
    expect(parseGoals(JSON.stringify([{ ...rest, ambition: 11 }]))).toBeNull()
  })

  it('tags each form field error so the form never depends on the wording', () => {
    const fieldOf = (changes: Partial<Goal>) => {
      try {
        validateGoal(goal(changes))
      } catch (caught) {
        return caught instanceof GoalFieldError ? caught.field : 'untagged'
      }
      return 'no error'
    }
    expect(fieldOf({ success: { measure: 'sleep:duration', rule: 'mean-at-least', target: Number.NaN, share: null } })).toBe('target')
    expect(fieldOf({ progressTarget: { rule: 'mean-at-least', target: Number.NaN, share: null } })).toBe('progressTarget')
    expect(fieldOf({ startUtc: '' })).toBe('dates')
    expect(fieldOf({ title: '' })).toBe('title')
    expect(fieldOf({ requirements: {} as never })).toBe('requirements')
    expect(fieldOf({ endUtc: '2026-10-01T00:00:00.000Z' })).toBe('order')
    expect(fieldOf({ success: { measure: 'sleep:duration', rule: 'days-at-least', target: 7, share: null } })).toBe('share')
    expect(fieldOf({ id: '' })).toBe('untagged')
  })

  it('reads a stored list and refuses broken ones (also in backups and sync)', () => {
    expect(parseGoals(JSON.stringify([goal()]))).toEqual([goal()])
    expect(parseGoals(JSON.stringify([goal(), goal()]))).toBeNull() // same id twice
    expect(parseGoals(JSON.stringify([goal({ kind: 'dream' as never })]))).toBeNull()
    const base = { key: 'goals.list', updatedAt: '2026-11-12T10:00:00.000Z', syncStatus: 'pending', revision: 1, syncedRevision: null, deletedAt: null }
    expect(() => validateSettingRecord({ ...base, value: '[{"id":"x"}]' })).toThrow('invalid list of goals')
  })
})

describe('profile (every field optional)', () => {
  it('trims texts and drops empty epochs; too long is refused', () => {
    const cleaned = cleanProfile({ ...EMPTY_PROFILE, virtues: '  patient ', epochs: [{ title: 'University', text: ' Lyon ' }, { title: ' ', text: '' }] })
    expect(cleaned).toEqual({ ...EMPTY_PROFILE, virtues: 'patient', epochs: [{ title: 'University', text: 'Lyon' }] })
    expect(parseProfile(JSON.stringify(cleaned))).toEqual(cleaned)
    expect(parseProfile(JSON.stringify({ ...EMPTY_PROFILE, faults: 'x'.repeat(5001) }))).toBeNull()
  })
})

describe('goalProgress (hand-calculated)', () => {
  it('mean at least: average of the days WITH data (missing days are not 0)', () => {
    // 7, missing, 8, 6.5 → mean 7.17 < 7.5
    const progress = goalProgress(goal(), period, days([7, null, 8, 6.5]), '2026-11-04')
    expect(progress).toMatchObject({ status: 'in-progress', daysTotal: 10, daysElapsed: 4, daysWithData: 3, met: false })
    expect(progress.value).toBeCloseTo(7.1667, 3)
  })

  it('total at least: met when the pace reaches the target by the finish', () => {
    const steps = goal({ success: { measure: 'health:steps', rule: 'total-at-least', target: 80000, share: null } })
    // 5 days, 9,000 a day → 45,000 so far, 90,000 at this pace over 10 days.
    const progress = goalProgress(steps, period, days([9000, 9000, 9000, 9000, 9000]), '2026-11-05')
    expect(progress).toMatchObject({ value: 45000, projected: 90000, met: true })
    // Finished: only the real total counts.
    expect(goalProgress(steps, period, days([9000, 9000]), '2026-11-20')).toMatchObject({ status: 'finished', value: 18000, met: false })
  })

  it('days at least: share of the days with data reaching the level', () => {
    const habit = goal({ success: { measure: 'habit:x', rule: 'days-at-least', target: 1, share: 80 } })
    // 4 of 5 days done = 80 %
    expect(goalProgress(habit, period, days([1, 1, 0, 1, 1]), '2026-11-05')).toMatchObject({ value: 80, met: true })
    // at most: screen time ≤ 2 h on 50 % of days → 1 of 3 = 33 %
    const screen = goal({ success: { measure: 'screenTime', rule: 'days-at-most', target: 2, share: 50 } })
    expect(goalProgress(screen, period, days([1.5, 3, 2.5]), '2026-11-03').met).toBe(false)
  })

  it('before the start, and without data', () => {
    expect(goalProgress(goal(), period, days([7]), '2026-10-30')).toMatchObject({ status: 'not-started', daysElapsed: 0, value: null, met: null })
  })

  it('rules offered per kind of measure', () => {
    expect(rulesFor('clock')).not.toContain('total-at-least')
    expect(rulesFor('binary')).toEqual(['days-at-least'])
  })
})

describe('baselineShare (the data figure)', () => {
  it('share of the days before the start reaching the daily level', () => {
    const daily = [{ date: '2026-10-29', value: 8 }, { date: '2026-10-30', value: 7 }, { date: '2026-10-31', value: 7.5 }, { date: '2026-11-01', value: 9 }]
    expect(baselineShare(goal(), period, daily)).toEqual({ share: 67, n: 3, level: 7.5, mean: 7.5, first: '2026-10-29' }) // 8 and 7.5 of 3 days; 1 Nov is in the goal; mean (8 + 7 + 7.5) / 3
  })

  it('for totals, the daily level is the pace the total needs', () => {
    const steps = goal({ success: { measure: 'health:steps', rule: 'total-at-least', target: 80000, share: null } })
    expect(baselineShare(steps, period, [{ date: '2026-10-30', value: 9000 }, { date: '2026-10-31', value: 7000 }])).toEqual({ share: 50, n: 2, level: 8000, mean: 8000, first: '2026-10-30' })
  })

  it('covers 90 days by default, or all data before the start with days = null', () => {
    const daily = [{ date: '2025-12-05', value: 8 }, { date: '2026-10-31', value: 7 }]
    expect(baselineShare(goal(), period, daily)).toMatchObject({ share: 0, n: 1, first: '2026-10-31' })
    expect(baselineShare(goal(), period, daily, null)).toEqual({ share: 50, n: 2, level: 7.5, mean: 7.5, first: '2025-12-05' })
  })
})

describe('storage', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  afterEach(async () => {
    db.close()
    await db.delete()
  })

  it('saves the profile and goals as settings (synced, in backups)', async () => {
    expect(await loadProfile()).toEqual(EMPTY_PROFILE)
    await saveProfile({ ...EMPTY_PROFILE, aiStyle: ' direct ' })
    expect((await loadProfile()).aiStyle).toBe('direct')
    await saveGoal(goal())
    await saveGoal(goal({ id: 'g2', title: 'Second' }))
    await saveGoal(goal({ title: 'Edited' }))
    expect((await loadGoals()).map((g) => g.title)).toEqual(['Edited', 'Second'])
    await deleteGoal('g1')
    expect((await loadGoals()).map((g) => g.id)).toEqual(['g2'])
    await expect(saveGoal(goal({ id: 'g3', title: ' ' }))).rejects.toThrow('Describe the goal')
    expect(await db.settings.get('goals.list')).toMatchObject({ syncStatus: 'pending' })
  })

  it('never overwrites a goal list it cannot read (e.g. from a newer version)', async () => {
    await putSetting('goals.list', '[{"id":"from-the-future"}]')
    expect(await loadGoals()).toEqual([])
    await expect(saveGoal(goal())).rejects.toThrow('could not be read')
    await expect(deleteGoal('g1')).rejects.toThrow('could not be read')
    expect((await db.settings.get('goals.list'))?.value).toBe('[{"id":"from-the-future"}]')
  })
})
