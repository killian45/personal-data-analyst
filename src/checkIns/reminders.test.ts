import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({ configureCheckIns: vi.fn() }))
vi.mock('./checkInPlugin', () => plugin)

import { db } from '../database/db'
import { createHabit } from '../database/habits'
import type { Habit } from '../database/types'
import { setLanguage } from '../i18n'

import { nativeCheckInConfig } from './checkInConfig'
import { CHECK_INS_STORAGE_KEY, loadCheckInSettings, newReminder, saveCheckInSettings, type CheckInReminder } from './checkInSettings'
import { describeReminder, describeSchedule } from './checkInText'
import { saveHabitReminders, withHabitReminders } from './habitReminders'
import { draftFrom, reminderFromDraft } from './reminderDraft'

const habit = (fields: Partial<Habit> & Pick<Habit, 'id' | 'type'>) =>
  ({ name: fields.id, deletedAt: null, archived: false, labelOptions: null, ...fields }) as Habit
const mood = habit({ id: 'mood', name: 'Mood', type: 'number' })
const pill = habit({ id: 'pill', name: 'Pill', type: 'checkbox' })
const feeling = habit({ id: 'feeling', name: 'Feeling', type: 'label', labelOptions: ['Good', 'OK', 'Low'] } as Partial<Habit> & Pick<Habit, 'id' | 'type'>)
const TODAY = '2026-12-08'

beforeEach(async () => {
  await db.delete()
  await db.open()
  plugin.configureCheckIns.mockResolvedValue(Date.UTC(2026, 11, 8, 19, 0))
})

afterEach(async () => {
  vi.clearAllMocks()
  localStorage.removeItem(CHECK_INS_STORAGE_KEY)
  setLanguage('en')
  db.close()
  await db.delete()
})

describe('reminder editor drafts', () => {
  it('a new reminder opens as typed text: 20:00, every day, 5 buttons, start date today', () => {
    expect(draftFrom(newReminder('mood', 'r1'), TODAY)).toEqual({
      id: 'r1',
      timeTexts: ['20:00'],
      kind: 'daily',
      weekdays: [],
      everyDaysText: '2',
      everyWeeksText: '2',
      fromText: '08/12/2026',
      monthDaysText: '',
      buttonCount: 5,
      valueTexts: ['1', '2', '3', '4', '5'],
      labelChoices: [],
    })
  })

  it('each schedule kind round-trips through the editor', () => {
    const schedules: CheckInReminder['schedule'][] = [
      { kind: 'daily' },
      { kind: 'weekdays', days: [1, 4] },
      { kind: 'everyNDays', every: 2, from: '2026-12-07' },
      { kind: 'everyNWeeks', every: 3, days: [7], from: '2026-12-07' },
      { kind: 'monthDays', days: [1, 15] },
    ]
    for (const schedule of schedules) {
      const reminder = { ...newReminder('mood', 'r1'), schedule }
      expect(reminderFromDraft(draftFrom(reminder, TODAY), mood, [])).toEqual({ reminder, problem: null })
    }
  })

  it('two buttons with own values; switching back to five shows the defaults for the rest', () => {
    const draft = { ...draftFrom(newReminder('mood', 'r1'), TODAY), buttonCount: 2, valueTexts: ['0,5', '10', '3', '4', '5'] }
    const result = reminderFromDraft(draft, mood, [])
    expect(result.reminder?.numberValues).toEqual([0.5, 10])
    expect(draftFrom(result.reminder!, TODAY).valueTexts).toEqual(['0.5', '10', '3', '4', '5'])
    expect(draftFrom(result.reminder!, TODAY).buttonCount).toBe(2)
  })

  it('says what is wrong with typed text', () => {
    const base = draftFrom(newReminder('mood', 'r1'), TODAY)
    expect(reminderFromDraft({ ...base, kind: 'everyNDays', fromText: '31/02/2026' }, mood, []).problem).toBe('badFrom')
    expect(reminderFromDraft({ ...base, kind: 'everyNDays', everyDaysText: 'x' }, mood, []).problem).toBe('badEvery')
    expect(reminderFromDraft({ ...base, kind: 'everyNWeeks', everyWeeksText: '2', weekdays: [] }, mood, []).problem).toBe('noDays')
    expect(reminderFromDraft({ ...base, kind: 'monthDays', monthDaysText: '1, 32' }, mood, []).problem).toBe('badMonthDay')
    expect(reminderFromDraft({ ...base, kind: 'monthDays', monthDaysText: '' }, mood, []).problem).toBe('noDays')
    expect(reminderFromDraft({ ...base, kind: 'weekdays', weekdays: [] }, mood, []).problem).toBe('noDays')
    expect(reminderFromDraft({ ...base, valueTexts: ['1', '', '3', '4', '5'] }, mood, []).problem).toBe('badValue')
    expect(reminderFromDraft({ ...base, timeTexts: ['20:00', '20:00'] }, mood, []).problem).toBe('sameTime')
    // "1 15" and "1;15" are read like "1, 15".
    expect(reminderFromDraft({ ...base, kind: 'monthDays', monthDaysText: '15 1' }, mood, []).reminder?.schedule).toEqual({ kind: 'monthDays', days: [1, 15] })
  })

  it('label and checkbox habits: buttons from the labels, or one "Done"', () => {
    const base = draftFrom(newReminder('feeling', 'r1'), TODAY)
    expect(reminderFromDraft({ ...base, labelChoices: ['Low', 'gone'] }, feeling, []).reminder?.labelChoices).toEqual(['Low'])
    expect(reminderFromDraft(draftFrom(newReminder('pill', 'r2'), TODAY), pill, []).reminder?.numberValues).toEqual([1, 2, 3, 4, 5])
  })
})

describe('reminder texts', () => {
  it('describes each schedule in English and French', () => {
    expect(describeSchedule({ kind: 'daily' })).toBe('every day')
    expect(describeSchedule({ kind: 'weekdays', days: [1, 4] })).toBe('on Mon, Thu')
    expect(describeSchedule({ kind: 'everyNDays', every: 2, from: '2026-12-07' })).toBe('every 2 days from 07/12/2026')
    expect(describeSchedule({ kind: 'everyNWeeks', every: 3, days: [7], from: '2026-12-07' })).toBe('every 3 weeks on Sun from 07/12/2026')
    expect(describeSchedule({ kind: 'everyNWeeks', every: 1, days: [6, 7], from: '2026-12-07' })).toBe('every week on Sat, Sun from 07/12/2026')
    expect(describeSchedule({ kind: 'monthDays', days: [1, 15] })).toBe('on day 1, 15 of the month')
    expect(describeReminder({ ...newReminder('mood', 'r1'), times: ['20:00', '08:00'], numberValues: [1, 5] }, mood)).toBe('08:00, 20:00, every day · buttons: 1 5')
    setLanguage('fr')
    expect(describeSchedule({ kind: 'weekdays', days: [1, 4] })).toBe('le lun, jeu')
    expect(describeSchedule({ kind: 'everyNWeeks', every: 3, days: [7], from: '2026-12-07' })).toBe('toutes les 3 semaines le dim à partir du 07/12/2026')
    expect(describeSchedule({ kind: 'monthDays', days: [1, 15] })).toBe('le 1, 15 du mois')
    expect(describeReminder(newReminder('pill', 'r1'), pill)).toBe('20:00, tous les jours · boutons : Fait')
  })
})

describe('what the phone receives', () => {
  it('one item per reminder of an active habit, with its schedule and buttons; others kept but not sent', () => {
    const archived = habit({ id: 'old', name: 'Old', type: 'number', archived: true })
    const settings = {
      enabled: true,
      reminders: [
        { ...newReminder('mood', 'a'), numberValues: [2, 4] },
        { ...newReminder('mood', 'b'), times: ['08:00'], schedule: { kind: 'weekdays' as const, days: [1 as const, 4 as const] } },
        newReminder('pill', 'c'),
        newReminder('old', 'd'),
        newReminder('gone', 'e'),
      ],
    }
    const config = nativeCheckInConfig(settings, new Map([mood, pill, archived].map((item) => [item.id, item])))
    expect(config.enabled).toBe(true)
    expect(config.items.map((item) => item.reminderId)).toEqual(['a', 'b', 'c'])
    expect(config.items[0]).toEqual({
      reminderId: 'a',
      habitId: 'mood',
      times: ['20:00'],
      schedule: { kind: 'daily' },
      buttons: [{ label: '2', value: 2 }, { label: '4', value: 4 }],
      title: expect.stringContaining('Mood'),
      text: expect.any(String),
    })
    expect(config.items[1].schedule).toEqual({ kind: 'weekdays', days: [1, 4] })
    expect(config.items[2].buttons).toEqual([{ label: 'Done', value: true }])
  })
})

describe('saving a habit\'s reminders', () => {
  it('replaces only that habit\'s reminders; the others stay in place', () => {
    const settings = { enabled: true, reminders: [newReminder('pill', 'p'), newReminder('mood', 'm1'), newReminder('feeling', 'f')] }
    const next = withHabitReminders(settings, 'mood', [newReminder('', 'm2'), newReminder('', 'm3')])
    expect(next.reminders.map((item) => [item.id, item.habitId])).toEqual([['p', 'pill'], ['f', 'feeling'], ['m2', 'mood'], ['m3', 'mood']])
  })

  it('saves on this device and on the phone; nothing to do when the habit has no reminder before or after', async () => {
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'glasses' })
    saveCheckInSettings({ enabled: true, reminders: [newReminder('other', 'o')] })
    expect(await saveHabitReminders(water, [])).toBe('unchanged')
    expect(plugin.configureCheckIns).not.toHaveBeenCalled()

    const next = await saveHabitReminders(water, [{ ...newReminder('', 'w1'), schedule: { kind: 'everyNDays', every: 2, from: '2026-12-07' } }])
    expect(next).toBe(Date.UTC(2026, 11, 8, 19, 0))
    expect(loadCheckInSettings().reminders.map((item) => [item.id, item.habitId])).toEqual([['o', 'other'], ['w1', water.id]])
    expect(plugin.configureCheckIns).toHaveBeenCalledTimes(1)
    expect(plugin.configureCheckIns.mock.calls[0][0].items).toEqual([
      expect.objectContaining({ reminderId: 'w1', habitId: water.id, schedule: { kind: 'everyNDays', every: 2, from: '2026-12-07' } }),
    ])

    // Removing the last reminder updates the phone too.
    await saveHabitReminders(water, [])
    expect(loadCheckInSettings().reminders.map((item) => item.id)).toEqual(['o'])
    expect(plugin.configureCheckIns).toHaveBeenCalledTimes(2)
  })
})
