import { describe, expect, it } from 'vitest'

import type { Habit } from '../database/types'
import { testHabit, testHabitWithOptions } from './testHabits'
import { spokenClock, spokenRecap } from './voiceRecap'
import type { ReviewRow, SleepRow } from './voiceReview'

// Made-up habits only.
const coffee = testHabit('coffee', 'Coffee', 'number')
const water = testHabit('water', 'Water', 'number', { unit: 'ml' } as Partial<Habit>)
const meditation = testHabit('meditation', 'Meditation', 'checkbox')
const mood = testHabitWithOptions('mood', 'Mood', ['happy', 'calm'])
const study = testHabit('study', 'Study', 'stopwatch')

function row(habit: Habit, raw: string, extra: Partial<ReviewRow> = {}): ReviewRow {
  return { key: habit.id, habit, raw, range: null, comment: '', flag: null, heard: '', ...extra }
}

const night: SleepRow = { key: 's', startDate: '28/11/2026', startTime: '23:00', endDate: '29/11/2026', endTime: '07:00', comment: '', heard: '' }

describe('spokenRecap', () => {
  it('reads each line: habit, type, value, comment; then the time and the question', () => {
    const text = spokenRecap(
      {
        rows: [
          row(coffee, '2', { comment: 'long night' }),
          row(water, '500'),
          row(meditation, 'true'),
          row(mood, 'happy'),
          row(study, '90', { range: { start: '16:16', end: '17:13' } }),
          row(study, '30'),
        ],
        sleep: [],
        notes: [],
        localDateTime: '2026-11-29T14:48',
        today: '2026-11-29',
      },
      'en',
    )
    expect(text).toBe(
      'I understood 6 entries. Coffee, number: 2. Comment: long night. Water, number: 500 ml. Meditation, checkbox: done. ' +
        'Mood, category: happy. Study, stopwatch: from 16:16 to 17:13. Study, stopwatch: 30 minutes. ' +
        'Time: today at 14:48. Say save, again, repeat, or cancel.',
    )
  })

  it('says what is missing, the night, "now", and what was not understood', () => {
    const text = spokenRecap(
      {
        rows: [row(mood, '', { flag: 'missingValue' }), row(coffee, '', { flag: 'unclearValue' })],
        sleep: [{ ...night, endTime: '', comment: 'tired' }],
        notes: [{ kind: 'problem', problem: 'notUnderstood', heard: 'walked the dog' }],
        localDateTime: null,
        today: '2026-11-29',
      },
      'en',
    )
    expect(text).toBe(
      'I understood 3 entries. Mood, category: no value heard. Coffee, number: value unclear. ' +
        'Sleep: bedtime 23:00, wake time not said. Comment: tired. Time: now. Not understood: "walked the dog" ' +
        'Say save, again, repeat, or cancel.',
    )
  })

  it('yesterday, another day, a night alone (no time line), nothing understood', () => {
    const base = { sleep: [], notes: [], today: '2026-11-29' }
    expect(spokenRecap({ ...base, rows: [row(coffee, '2')], localDateTime: '2026-11-28T08:05' }, 'en')).toContain('Time: yesterday at 8:05.')
    expect(spokenRecap({ ...base, rows: [row(coffee, '2')], localDateTime: '2026-11-27T20:00' }, 'en')).toContain('Time: 27 November at 20:00.')
    expect(spokenRecap({ ...base, rows: [], sleep: [night], localDateTime: null }, 'en')).toBe(
      'I understood 1 entry. Sleep: bedtime 23:00, wake time 7:00. Say save, again, repeat, or cancel.',
    )
    expect(spokenRecap({ ...base, rows: [], localDateTime: null }, 'en')).toBe(
      'I did not understand any habit or night. Say save, again, repeat, or cancel.',
    )
  })

  it('in French', () => {
    const text = spokenRecap(
      { rows: [row(meditation, 'false'), row(coffee, '2')], sleep: [night], notes: [], localDateTime: '2026-11-29T20:30', today: '2026-11-29' },
      'fr',
    )
    expect(text).toBe(
      "J'ai compris 3 saisies. Meditation, case à cocher : pas fait. Coffee, nombre : 2. Sommeil : coucher 23 h, réveil 7 h. " +
        "Heure : aujourd'hui à 20 h 30. Dites enregistrer, recommencer, répète, ou annuler.",
    )
  })
})

describe('spokenClock', () => {
  it('reads times the way voices say them', () => {
    expect(spokenClock('07:00', 'en')).toBe('7:00')
    expect(spokenClock('14:48', 'en')).toBe('14:48')
    expect(spokenClock('07:00', 'fr')).toBe('7 h')
    expect(spokenClock('07:15', 'fr')).toBe('7 h 15')
    expect(spokenClock('?', 'en')).toBe('?')
  })
})
