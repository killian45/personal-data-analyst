import { describe, expect, it } from 'vitest'

import type { Habit } from '../database/types'
import {
  checkInButtons,
  checkInHabits,
  checkInSettingsProblem,
  DEFAULT_CHECK_IN_SETTINGS,
  labelButtons,
  newCheckInItem,
  parseCheckInSettings,
  type CheckInItem,
} from './checkInSettings'

const habit = (fields: Partial<Habit> & Pick<Habit, 'id' | 'type'>) =>
  ({ name: fields.id, deletedAt: null, archived: false, labelOptions: null, ...fields }) as Habit
const mood = habit({ id: 'mood', type: 'number' })
const pill = habit({ id: 'pill', type: 'checkbox' })
const feeling = habit({ id: 'feeling', type: 'label', labelOptions: ['A', 'B', 'C', 'D', 'E', 'F'] } as Partial<Habit> & Pick<Habit, 'id' | 'type'>)
const habits = new Map([mood, pill, feeling].map((item) => [item.id, item]))
const item = (changes: Partial<CheckInItem>): CheckInItem => ({ ...newCheckInItem(), habitId: 'mood', ...changes })

describe('check-in settings (per device)', () => {
  it('off by default, no habit yet; a new habit starts at 20:00 with buttons 1–5', () => {
    expect(parseCheckInSettings(null)).toEqual({ enabled: false, items: [] })
    expect(newCheckInItem()).toEqual({ habitId: null, times: ['20:00'], numberValues: [1, 2, 3, 4, 5], labelChoices: [] })
  })

  it('reads stored settings and ignores what is damaged', () => {
    const stored = {
      enabled: true,
      items: [
        { habitId: 'mood', times: ['08:00', 'bad', '19:00'], numberValues: [0, 2.5, 5, 7.5, 10] },
        { habitId: 'water', times: ['10:00', '16:00'], numberValues: [1, 2] },
        { habitId: 'mood', times: ['12:00'] },
        { times: ['09:00'] },
        'nope',
      ],
    }
    expect(parseCheckInSettings(JSON.stringify(stored))).toEqual({
      enabled: true,
      items: [
        { habitId: 'mood', times: ['08:00', '19:00'], numberValues: [0, 2.5, 5, 7.5, 10], labelChoices: [] },
        { habitId: 'water', times: ['10:00', '16:00'], numberValues: [1, 2, 3, 4, 5], labelChoices: [] },
      ],
    })
    expect(parseCheckInSettings('nope')).toEqual(DEFAULT_CHECK_IN_SETTINGS)
  })

  it('settings saved by the first version (one habit) become the first habit of the list', () => {
    expect(parseCheckInSettings('{"enabled":true,"habitId":"mood","times":["20:00"],"numberValues":[1,2,3,4,5],"labelChoices":[]}')).toEqual({
      enabled: true,
      items: [{ habitId: 'mood', times: ['20:00'], numberValues: [1, 2, 3, 4, 5], labelChoices: [] }],
    })
    expect(parseCheckInSettings('{"enabled":false,"habitId":null,"times":["20:00"]}')).toEqual({ enabled: false, items: [] })
  })

  it('only active number, checkbox and label habits can be chosen', () => {
    const list = [mood, pill, feeling, habit({ id: 'text', type: 'text' }), habit({ id: 'old', type: 'number', archived: true })]
    expect(checkInHabits(list).map((each) => each.id)).toEqual(['mood', 'pill', 'feeling'])
  })

  it('buttons: five values (number), the chosen labels or the first five (label), one "Done" (checkbox)', () => {
    expect(checkInButtons(item({ numberValues: [250, 500, 750, 1000, 1500] }), mood, 'Done').map((button) => button.value)).toEqual([250, 500, 750, 1000, 1500])
    expect(labelButtons(feeling, [])).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(labelButtons(feeling, ['F', 'B', 'gone'])).toEqual(['F', 'B'])
    expect(checkInButtons(item({ labelChoices: ['C'] }), feeling, 'Done')).toEqual([{ label: 'C', value: 'C' }])
    expect(checkInButtons(item({}), pill, 'Done')).toEqual([{ label: 'Done', value: true }])
  })

  it('says why settings cannot be saved, and for which habit of the list', () => {
    const settings = (items: CheckInItem[], enabled = true) => ({ enabled, items })
    const three = [item({ times: ['08:00', '19:00'] }), item({ habitId: 'pill', times: ['12:00'] }), item({ habitId: 'feeling', times: ['10:00'] })]
    expect(checkInSettingsProblem(settings(three), habits)).toBeNull()
    expect(checkInSettingsProblem(settings([]), habits)).toEqual({ problem: 'noItems', index: null })
    expect(checkInSettingsProblem(settings([], false), habits)).toBeNull()
    expect(checkInSettingsProblem(settings(Array.from({ length: 9 }, () => item({}))), habits)).toEqual({ problem: 'tooManyHabits', index: null })
    expect(checkInSettingsProblem(settings([item({}), item({ habitId: null })]), habits)).toEqual({ problem: 'noHabit', index: 1 })
    expect(checkInSettingsProblem(settings([item({}), item({ habitId: 'gone' })]), habits)).toEqual({ problem: 'noHabit', index: 1 })
    expect(checkInSettingsProblem(settings([item({}), item({ times: ['09:00'] })]), habits)).toEqual({ problem: 'sameHabit', index: 1 })
    expect(checkInSettingsProblem(settings([item({ times: [] })]), habits)).toEqual({ problem: 'noTime', index: 0 })
    expect(checkInSettingsProblem(settings([item({ times: ['8:00'] })]), habits)).toEqual({ problem: 'badTime', index: 0 })
    expect(checkInSettingsProblem(settings([item({ times: ['08:00', '08:00'] })]), habits)).toEqual({ problem: 'sameTime', index: 0 })
    expect(checkInSettingsProblem(settings([item({ times: ['01:00', '02:00', '03:00', '04:00', '05:00'] })]), habits)).toEqual({ problem: 'tooManyTimes', index: 0 })
    expect(checkInSettingsProblem(settings([item({ numberValues: [1, 2, Number.NaN, 4, 5] })]), habits)).toEqual({ problem: 'badValue', index: 0 })
    expect(checkInSettingsProblem(settings([item({ habitId: 'feeling', labelChoices: ['A', 'B', 'C', 'D', 'E', 'F'] })]), habits)).toEqual({ problem: 'tooManyLabels', index: 0 })
    // Two habits may share a time.
    expect(checkInSettingsProblem(settings([item({ times: ['12:00'] }), item({ habitId: 'pill', times: ['12:00'] })]), habits)).toBeNull()
  })
})
