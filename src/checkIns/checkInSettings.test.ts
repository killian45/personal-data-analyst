import { afterEach, describe, expect, it } from 'vitest'

import type { Habit } from '../database/types'
import {
  CHECK_INS_STORAGE_KEY,
  checkInButtons,
  checkInHabits,
  DEFAULT_CHECK_IN_SETTINGS,
  labelButtons,
  loadCheckInSettings,
  newReminder,
  parseCheckInSettings,
  parseSchedule,
  reminderProblem,
  remindersOf,
  saveCheckInSettings,
  withoutReminder,
  withReminder,
  type CheckInReminder,
} from './checkInSettings'

const habit = (fields: Partial<Habit> & Pick<Habit, 'id' | 'type'>) =>
  ({ name: fields.id, deletedAt: null, archived: false, labelOptions: null, ...fields }) as Habit
const mood = habit({ id: 'mood', type: 'number' })
const pill = habit({ id: 'pill', type: 'checkbox' })
const feeling = habit({ id: 'feeling', type: 'label', labelOptions: ['A', 'B', 'C', 'D', 'E', 'F'] } as Partial<Habit> & Pick<Habit, 'id' | 'type'>)
const reminder = (changes: Partial<CheckInReminder>): CheckInReminder => ({ ...newReminder('mood', 'r1'), ...changes })

afterEach(() => localStorage.removeItem(CHECK_INS_STORAGE_KEY))

describe('check-in settings (per device)', () => {
  it('off by default, no reminder; a new reminder is 20:00 every day with buttons 1–5', () => {
    expect(parseCheckInSettings(null)).toEqual({ enabled: false, reminders: [] })
    expect(newReminder('mood', 'r1')).toEqual({
      id: 'r1',
      habitId: 'mood',
      times: ['20:00'],
      schedule: { kind: 'daily' },
      numberValues: [1, 2, 3, 4, 5],
      labelChoices: [],
    })
    expect(newReminder('mood').id).toMatch(/^r-/)
  })

  it('old settings (one item per habit) become one "every day" reminder each: same times, values and labels', () => {
    const stored = {
      enabled: true,
      items: [
        { habitId: 'mood', times: ['08:00', 'bad', '19:00'], numberValues: [0, 2.5, 5, 7.5, 10] },
        { habitId: 'water', times: ['10:00', '16:00'], numberValues: [1, 2] },
        { habitId: 'feeling', times: ['21:00'], labelChoices: ['B', 'D'] },
        { habitId: 'mood', times: ['12:00'] },
        { times: ['09:00'] },
        'nope',
      ],
    }
    expect(parseCheckInSettings(JSON.stringify(stored))).toEqual({
      enabled: true,
      reminders: [
        { id: 'v1-mood', habitId: 'mood', times: ['08:00', '19:00'], schedule: { kind: 'daily' }, numberValues: [0, 2.5, 5, 7.5, 10], labelChoices: [] },
        // Damaged values took the default, as before.
        { id: 'v1-water', habitId: 'water', times: ['10:00', '16:00'], schedule: { kind: 'daily' }, numberValues: [1, 2, 3, 4, 5], labelChoices: [] },
        { id: 'v1-feeling', habitId: 'feeling', times: ['21:00'], schedule: { kind: 'daily' }, numberValues: [1, 2, 3, 4, 5], labelChoices: ['B', 'D'] },
      ],
    })
    expect(parseCheckInSettings('nope')).toEqual(DEFAULT_CHECK_IN_SETTINGS)
  })

  it('the very first version (one habit at the top level) is converted too; off stays off', () => {
    expect(parseCheckInSettings('{"enabled":true,"habitId":"mood","times":["20:00"],"numberValues":[1,2,3,4,5],"labelChoices":[]}')).toEqual({
      enabled: true,
      reminders: [{ id: 'v1-mood', habitId: 'mood', times: ['20:00'], schedule: { kind: 'daily' }, numberValues: [1, 2, 3, 4, 5], labelChoices: [] }],
    })
    expect(parseCheckInSettings('{"enabled":false,"habitId":null,"times":["20:00"]}')).toEqual({ enabled: false, reminders: [] })
  })

  it('converted settings saved again read back identically (version 2); the conversion is stable', () => {
    const old = JSON.stringify({ enabled: true, items: [{ habitId: 'mood', times: ['08:00'], numberValues: [1, 2, 3, 4, 5] }] })
    expect(parseCheckInSettings(old)).toEqual(parseCheckInSettings(old))
    localStorage.setItem(CHECK_INS_STORAGE_KEY, old)
    const converted = loadCheckInSettings()
    saveCheckInSettings(converted)
    expect(JSON.parse(localStorage.getItem(CHECK_INS_STORAGE_KEY) ?? '')).toMatchObject({ version: 2 })
    expect(loadCheckInSettings()).toEqual(converted)
  })

  it('reads version 2 and leaves out only the damaged reminders, keeping the limits', () => {
    const good = (id: string, habitId: string) => ({ ...newReminder(habitId, id) })
    const stored = {
      version: 2,
      enabled: true,
      reminders: [
        good('a', 'mood'),
        { ...good('b', 'mood'), schedule: { kind: 'weekdays', days: [] } },
        { ...good('c', 'mood'), times: ['8:00'] },
        { ...good('d', 'mood'), numberValues: [3, 6] },
        good('a', 'mood'),
        good('e', 'mood'),
        good('f', 'mood'),
        good('g', 'mood'),
      ],
    }
    const parsed = parseCheckInSettings(JSON.stringify(stored))
    // a, d, e, f kept (4 per habit); b (no day), c (no valid time), second a (same id), g (fifth) left out.
    expect(parsed.reminders.map((item) => item.id)).toEqual(['a', 'd', 'e', 'f'])
    expect(parsed.reminders[1].numberValues).toEqual([3, 6])
    const nine = { version: 2, enabled: false, reminders: Array.from({ length: 9 }, (_, index) => good(`r${index}`, `habit${index}`)) }
    expect(parseCheckInSettings(JSON.stringify(nine)).reminders).toHaveLength(8)
  })

  it('schedules: each kind read and checked; days sorted, duplicates removed', () => {
    expect(parseSchedule({ kind: 'daily' })).toEqual({ kind: 'daily' })
    expect(parseSchedule({ kind: 'weekdays', days: [4, 1, 4] })).toEqual({ kind: 'weekdays', days: [1, 4] })
    expect(parseSchedule({ kind: 'weekdays', days: [0] })).toBeNull()
    expect(parseSchedule({ kind: 'everyNDays', every: 2, from: '2026-12-07' })).toEqual({ kind: 'everyNDays', every: 2, from: '2026-12-07' })
    expect(parseSchedule({ kind: 'everyNDays', every: 1, from: '2026-12-07' })).toBeNull()
    expect(parseSchedule({ kind: 'everyNDays', every: 31, from: '2026-12-07' })).toBeNull()
    expect(parseSchedule({ kind: 'everyNDays', every: 2, from: '2026-02-30' })).toBeNull()
    expect(parseSchedule({ kind: 'everyNWeeks', every: 3, days: [7], from: '2026-12-07' })).toEqual({ kind: 'everyNWeeks', every: 3, days: [7], from: '2026-12-07' })
    expect(parseSchedule({ kind: 'everyNWeeks', every: 13, days: [7], from: '2026-12-07' })).toBeNull()
    expect(parseSchedule({ kind: 'everyNWeeks', every: 1, days: [], from: '2026-12-07' })).toBeNull()
    expect(parseSchedule({ kind: 'monthDays', days: [15, 1] })).toEqual({ kind: 'monthDays', days: [1, 15] })
    expect(parseSchedule({ kind: 'monthDays', days: [32] })).toBeNull()
    expect(parseSchedule({ kind: 'monthDays', days: [1.5] })).toBeNull()
    expect(parseSchedule({ kind: 'yearly' })).toBeNull()
    expect(parseSchedule(null)).toBeNull()
  })

  it('adds, replaces and removes reminders; lists one habit\'s reminders in order', () => {
    let settings = withReminder(DEFAULT_CHECK_IN_SETTINGS, reminder({ id: 'r1' }))
    settings = withReminder(settings, newReminder('pill', 'r2'))
    settings = withReminder(settings, reminder({ id: 'r3', times: ['08:00'] }))
    settings = withReminder(settings, reminder({ id: 'r1', times: ['21:00'] }))
    expect(remindersOf(settings, 'mood').map((item) => [item.id, item.times[0]])).toEqual([['r1', '21:00'], ['r3', '08:00']])
    expect(remindersOf(withoutReminder(settings, 'r1'), 'mood').map((item) => item.id)).toEqual(['r3'])
  })

  it('only active number, checkbox and label habits can have check-ins', () => {
    const list = [mood, pill, feeling, habit({ id: 'text', type: 'text' }), habit({ id: 'old', type: 'number', archived: true })]
    expect(checkInHabits(list).map((each) => each.id)).toEqual(['mood', 'pill', 'feeling'])
  })

  it('buttons: 1–5 values (number), the chosen labels or the first five (label), one "Done" (checkbox)', () => {
    expect(checkInButtons(reminder({ numberValues: [250, 500, 750, 1000, 1500] }), mood, 'Done').map((button) => button.value)).toEqual([250, 500, 750, 1000, 1500])
    expect(checkInButtons(reminder({ numberValues: [1, 5] }), mood, 'Done').map((button) => button.value)).toEqual([1, 5])
    expect(labelButtons(feeling, [])).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(labelButtons(feeling, ['F', 'B', 'gone'])).toEqual(['F', 'B'])
    expect(checkInButtons(reminder({ labelChoices: ['C'] }), feeling, 'Done')).toEqual([{ label: 'C', value: 'C' }])
    expect(checkInButtons(reminder({}), pill, 'Done')).toEqual([{ label: 'Done', value: true }])
  })

  it('says why a reminder cannot be saved', () => {
    expect(reminderProblem(reminder({}), mood, [])).toBeNull()
    expect(reminderProblem(reminder({}), undefined, [])).toBe('noHabit')
    expect(reminderProblem(reminder({}), habit({ id: 'mood', type: 'text' }), [])).toBe('noHabit')
    expect(reminderProblem(reminder({ times: [] }), mood, [])).toBe('noTime')
    expect(reminderProblem(reminder({ times: ['8:00'] }), mood, [])).toBe('badTime')
    expect(reminderProblem(reminder({ times: ['08:00', '08:00'] }), mood, [])).toBe('sameTime')
    expect(reminderProblem(reminder({ times: ['01:00', '02:00', '03:00', '04:00', '05:00'] }), mood, [])).toBe('tooManyTimes')
    expect(reminderProblem(reminder({ numberValues: [] }), mood, [])).toBe('noValue')
    expect(reminderProblem(reminder({ numberValues: [1, 2, 3, 4, 5, 6] }), mood, [])).toBe('tooManyValues')
    expect(reminderProblem(reminder({ numberValues: [1, Number.NaN] }), mood, [])).toBe('badValue')
    expect(reminderProblem(reminder({ habitId: 'feeling', labelChoices: ['A', 'B', 'C', 'D', 'E', 'F'] }), feeling, [])).toBe('tooManyLabels')
    expect(reminderProblem(reminder({ schedule: { kind: 'weekdays', days: [] } }), mood, [])).toBe('noDays')
    expect(reminderProblem(reminder({ schedule: { kind: 'monthDays', days: [] } }), mood, [])).toBe('noDays')
    expect(reminderProblem(reminder({ schedule: { kind: 'everyNDays', every: 1, from: '2026-12-07' } }), mood, [])).toBe('badEvery')
    expect(reminderProblem(reminder({ schedule: { kind: 'everyNWeeks', every: 0, days: [1], from: '2026-12-07' } }), mood, [])).toBe('badEvery')
    expect(reminderProblem(reminder({ schedule: { kind: 'everyNDays', every: 2, from: '07/12/2026' } }), mood, [])).toBe('badFrom')
    // A checkbox reminder ignores number values.
    expect(reminderProblem(reminder({ habitId: 'pill', numberValues: [] }), pill, [])).toBeNull()
  })

  it('limits: four reminders per habit, eight habits; the reminder itself is not counted twice', () => {
    const four = ['a', 'b', 'c', 'd'].map((id) => reminder({ id }))
    expect(reminderProblem(reminder({ id: 'e' }), mood, four)).toBe('tooManyReminders')
    expect(reminderProblem(reminder({ id: 'a', times: ['07:00'] }), mood, four)).toBeNull()
    const eightHabits = Array.from({ length: 8 }, (_, index) => newReminder(`h${index}`, `x${index}`))
    expect(reminderProblem(reminder({}), mood, eightHabits)).toBe('tooManyHabits')
    expect(reminderProblem(newReminder('h0', 'new'), habit({ id: 'h0', type: 'number' }), eightHabits)).toBeNull()
  })
})
