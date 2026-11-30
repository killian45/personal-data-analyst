import { describe, expect, it } from 'vitest'

import { buildVoiceEntries, buildVoiceSleep, isLaterThanNow, startReview, type ReviewRow } from './voiceReview'
import { testHabit } from './testHabits'

// Made-up habits only.
const coffee = testHabit('coffee', 'Coffee', 'number')
const meditation = testHabit('meditation', 'Meditation', 'checkbox')
const mood = testHabit('mood', 'Mood', 'label')
const journal = testHabit('journal', 'Journal', 'text')
const reading = testHabit('reading', 'Reading', 'stopwatch')
const HABITS = [coffee, meditation, mood, journal, reading]

const PARIS = 'Europe/Paris'
// 29 Nov 2026, 15:00 in Paris (UTC+1).
const NOW = new Date('2026-11-29T14:00:00.000Z')

function row(habit: ReviewRow['habit'], raw: string, key = habit.id): ReviewRow {
  return { key, habit, raw, range: null, comment: '', flag: null, heard: '' }
}

describe('startReview', () => {
  it('"30 minutes ago": the time is 30 minutes before now, and a session starts then', () => {
    const review = startReview('reading 20 minutes 30 minutes ago', HABITS, 'en', NOW, PARIS)
    expect(review.localDateTime).toBe('2026-11-29T14:30')
    expect(review.startsAtTime).toBe(true)
    expect(review.rows.map((r) => [r.habit.id, r.raw])).toEqual([['reading', '20']])
  })

  it('makes one row per habit named, with the heard value', () => {
    const review = startReview('2 coffees, meditated, mood good, journal nice day, reading 1h30', HABITS, 'en', NOW, PARIS)
    expect(review.rows.map((r) => [r.habit.id, r.raw, r.flag])).toEqual([
      ['coffee', '2', null],
      ['meditation', 'true', null],
      ['mood', 'good', null],
      ['journal', 'nice day', null],
      ['reading', '90', null],
    ])
    expect(review.notes).toEqual([])
    expect(review.localDateTime).toBeNull()
    expect(review.startsAtTime).toBe(false)
  })

  it('keeps a row, empty and flagged, for a habit without a clear value', () => {
    const review = startReview('coffee, mood great', HABITS, 'en', NOW, PARIS)
    expect(review.rows.map((r) => [r.habit.id, r.raw, r.flag])).toEqual([
      ['coffee', '', 'missingValue'],
      ['mood', '', 'missingValue'],
    ])
  })

  it('lists what cannot become a row as notes', () => {
    const review = startReview('coffee 2, walked the dog, start reading', HABITS, 'en', NOW, PARIS)
    expect(review.rows.map((r) => r.habit.id)).toEqual(['coffee'])
    expect(review.notes.map((n) => n.problem)).toEqual(['notUnderstood', 'stopwatchStartStop'])
  })

  it('carries the day and time said', () => {
    const review = startReview('yesterday at 8 pm coffee 2', HABITS, 'en', NOW, PARIS)
    expect(review.localDateTime).toBe('2026-11-28T20:00')
    expect(review.startsAtTime).toBe(true)
  })

  it('a day without a time: same clock time, sessions end then', () => {
    const review = startReview('yesterday reading 30 minutes', HABITS, 'en', NOW, PARIS)
    expect(review.localDateTime).toBe('2026-11-28T15:00')
    expect(review.startsAtTime).toBe(false)
  })
})

describe('buildVoiceEntries', () => {
  const nowTiming = { localDateTime: null, startsAtTime: false }

  it('builds manual entries at the current time', () => {
    const built = buildVoiceEntries(
      [row(coffee, '2,5'), row(meditation, 'false'), row(mood, 'very good'), row(journal, '  a note  ')],
      nowTiming,
      PARIS,
      NOW,
    )
    expect(built).toEqual({
      ok: true,
      ambiguousTime: false,
      inputs: [
        { habitId: 'coffee', value: 2.5, occurredStart: NOW.toISOString(), timezone: PARIS, comment: null },
        { habitId: 'meditation', value: false, occurredStart: NOW.toISOString(), timezone: PARIS, comment: null },
        { habitId: 'mood', value: 'very good', occurredStart: NOW.toISOString(), timezone: PARIS, comment: null },
        { habitId: 'journal', value: 'a note', occurredStart: NOW.toISOString(), timezone: PARIS, comment: null },
      ],
    })
  })

  it('stopwatch without a time: the session ends now', () => {
    const built = buildVoiceEntries([row(reading, '30')], nowTiming, PARIS, NOW)
    expect(built.ok && built.inputs[0]).toEqual({
      habitId: 'reading',
      value: null,
      occurredStart: '2026-11-29T13:30:00.000Z',
      occurredEnd: '2026-11-29T14:00:00.000Z',
      timezone: PARIS,
      comment: null,
    })
  })

  it('stopwatch with a time: the session starts then', () => {
    const built = buildVoiceEntries([row(reading, '90')], { localDateTime: '2026-11-28T20:00', startsAtTime: true }, PARIS, NOW)
    expect(built.ok && [built.inputs[0].occurredStart, built.inputs[0].occurredEnd]).toEqual([
      '2026-11-28T19:00:00.000Z',
      '2026-11-28T20:30:00.000Z',
    ])
  })

  it('stopwatch with only a day: the session ends at that day and clock time', () => {
    const built = buildVoiceEntries([row(reading, '30')], { localDateTime: '2026-11-28T15:00', startsAtTime: false }, PARIS, NOW)
    expect(built.ok && [built.inputs[0].occurredStart, built.inputs[0].occurredEnd]).toEqual([
      '2026-11-28T13:30:00.000Z',
      '2026-11-28T14:00:00.000Z',
    ])
  })

  it('measures a session across the clock change by real elapsed time', () => {
    // 25 Oct 2026: Paris clocks go back at 03:00 → 02:00. A 120-minute
    // session starting at 01:30 ends at 02:30 local (second occurrence).
    const built = buildVoiceEntries([row(reading, '120')], { localDateTime: '2026-10-25T01:30', startsAtTime: true }, PARIS, NOW)
    expect(built.ok && built.inputs[0]).toMatchObject({
      occurredStart: '2026-10-24T23:30:00.000Z',
      occurredEnd: '2026-10-25T01:30:00.000Z',
    })
  })

  it('reports a repeated local time (clocks going back)', () => {
    const built = buildVoiceEntries([row(coffee, '1')], { localDateTime: '2026-10-25T02:30', startsAtTime: true }, PARIS, NOW)
    expect(built.ok && built.ambiguousTime).toBe(true)
  })

  it('refuses a time that does not exist (clocks going forward)', () => {
    const built = buildVoiceEntries([row(coffee, '1')], { localDateTime: '2026-03-29T02:30', startsAtTime: true }, PARIS, NOW)
    expect(built.ok).toBe(false)
    expect(!built.ok && built.error).toBeTruthy()
  })

  it('reports every invalid row and saves nothing', () => {
    const built = buildVoiceEntries(
      [row(coffee, ''), row(mood, 'great'), row(journal, '   '), row(reading, '0'), row(meditation, 'true')],
      nowTiming,
      PARIS,
      NOW,
    )
    expect(built.ok).toBe(false)
    expect(!built.ok && Object.keys(built.rowErrors)).toEqual(['coffee', 'mood', 'journal', 'reading'])
  })

  it('refuses an empty list', () => {
    const built = buildVoiceEntries([], nowTiming, PARIS, NOW)
    expect(built.ok).toBe(false)
  })
})

describe('isLaterThanNow', () => {
  it('compares the chosen time with now', () => {
    expect(isLaterThanNow({ localDateTime: '2026-11-29T20:00', startsAtTime: true }, PARIS, NOW)).toBe(true)
    expect(isLaterThanNow({ localDateTime: '2026-11-29T08:00', startsAtTime: true }, PARIS, NOW)).toBe(false)
    expect(isLaterThanNow({ localDateTime: null, startsAtTime: false }, PARIS, NOW)).toBe(false)
  })
})

describe('start and end times (stopwatch)', () => {
  const study = testHabit('study', 'Study', 'stopwatch')

  it('startReview gives a row with editable start and end times', () => {
    const review = startReview('study 16 hours 16 to 17 hours 13', [study], 'en', NOW, PARIS)
    expect(review.rows).toHaveLength(1)
    expect(review.rows[0].range).toEqual({ start: '16:16', end: '17:13' })
    expect(review.rows[0].raw).toBe('57')
  })

  function rangeRow(start: string, end: string): ReviewRow {
    return { key: 'study', habit: study, raw: '', range: { start, end }, comment: '', flag: null, heard: '' }
  }

  it('saves the session today when no day was said', () => {
    const built = buildVoiceEntries([rangeRow('16:16', '17:13')], { localDateTime: null, startsAtTime: false }, PARIS, NOW)
    expect(built.ok && built.inputs[0]).toEqual({
      habitId: 'study',
      value: null,
      occurredStart: '2026-11-29T15:16:00.000Z',
      occurredEnd: '2026-11-29T16:13:00.000Z',
      timezone: PARIS,
      comment: null,
    })
  })

  it('uses the date of the check screen ("yesterday")', () => {
    const built = buildVoiceEntries(
      [rangeRow('16:16', '17:13')],
      { localDateTime: '2026-11-28T15:00', startsAtTime: false },
      PARIS,
      NOW,
    )
    expect(built.ok && built.inputs[0].occurredStart).toBe('2026-11-28T15:16:00.000Z')
  })

  it('an end earlier than the start is on the next day', () => {
    const built = buildVoiceEntries([rangeRow('23:30', '00:15')], { localDateTime: null, startsAtTime: false }, PARIS, NOW)
    expect(built.ok && [built.inputs[0].occurredStart, built.inputs[0].occurredEnd]).toEqual([
      '2026-11-29T22:30:00.000Z',
      '2026-11-29T23:15:00.000Z',
    ])
  })

  it('across the clock change, the real elapsed time is kept', () => {
    // 25 Oct 2026 in Paris: 01:00 → 04:00 local is 4 real hours (clocks go back at 03:00).
    const built = buildVoiceEntries(
      [rangeRow('01:00', '04:00')],
      { localDateTime: '2026-10-25T12:00', startsAtTime: false },
      PARIS,
      NOW,
    )
    expect(built.ok && built.inputs[0]).toMatchObject({
      occurredStart: '2026-10-24T23:00:00.000Z',
      occurredEnd: '2026-10-25T03:00:00.000Z',
    })
  })

  it('refuses unreadable or equal times', () => {
    const timing = { localDateTime: null, startsAtTime: false }
    const unreadable = buildVoiceEntries([rangeRow('16:16', '25:00')], timing, PARIS, NOW)
    const equal = buildVoiceEntries([rangeRow('16:16', '16:16')], timing, PARIS, NOW)
    expect(!unreadable.ok && Object.keys(unreadable.rowErrors)).toEqual(['study'])
    expect(!equal.ok && Object.keys(equal.rowErrors)).toEqual(['study'])
  })
})

describe('comments', () => {
  it('the reason said becomes the row comment and the entry comment', () => {
    const review = startReview('coffee 2 because long night', HABITS, 'en', NOW, PARIS)
    expect(review.rows[0].comment).toBe('long night')
    const built = buildVoiceEntries(review.rows, { localDateTime: null, startsAtTime: false }, PARIS, NOW)
    expect(built.ok && built.inputs[0].comment).toBe('long night')
  })

  it('an emptied comment is saved as no comment', () => {
    const built = buildVoiceEntries([{ ...row(coffee, '1'), comment: '   ' }], { localDateTime: null, startsAtTime: false }, PARIS, NOW)
    expect(built.ok && built.inputs[0].comment).toBeNull()
  })

  it('uses the aliases given', () => {
    const review = startReview('espresso 2', HABITS, 'en', NOW, PARIS, { coffee: ['espresso'] })
    expect(review.rows.map((r) => [r.habit.id, r.raw])).toEqual([['coffee', '2']])
  })
})

describe('sleep rows (dates of a night said by voice)', () => {
  const night = (text: string, now = NOW) => startReview(text, HABITS, 'en', now, PARIS).sleep
  const fields = (rows: ReturnType<typeof night>) => rows.map((r) => [r.startDate, r.startTime, r.endDate, r.endTime])

  it('the night ends at the most recent wake time; a later bedtime is the evening before', () => {
    expect(fields(night('went to bed at 11 pm and woke up at 7'))).toEqual([['28/11/2026', '23:00', '29/11/2026', '07:00']])
  })

  it('a wake time later than now is yesterday', () => {
    expect(fields(night('went to bed at 1 am and woke up at 4 pm'))).toEqual([['28/11/2026', '01:00', '28/11/2026', '16:00']])
  })

  it('a nap: bedtime earlier than the wake time on the same day', () => {
    expect(fields(night('slept from 13:00 to 14:00'))).toEqual([['29/11/2026', '13:00', '29/11/2026', '14:00']])
  })

  it('bedtime only: wake time left to fill in, on the likely date', () => {
    // Said at 15:00: 23:00 has not come yet today, so last night.
    expect(fields(night('went to bed at 11 pm'))).toEqual([['28/11/2026', '23:00', '29/11/2026', '']])
    // Said at 23:30: tonight.
    expect(fields(night('went to bed at 11 pm', new Date('2026-11-29T22:30:00.000Z')))).toEqual([['29/11/2026', '23:00', '30/11/2026', '']])
    // After midnight: the same day.
    expect(fields(night('went to bed at 1 am'))).toEqual([['29/11/2026', '01:00', '29/11/2026', '']])
  })

  it('wake time only: bedtime left to fill in, the day before', () => {
    expect(fields(night('woke up at 6:30'))).toEqual([['28/11/2026', '', '29/11/2026', '06:30']])
  })

  it('"yesterday" moves the night back one day; the comment is kept', () => {
    const [row] = night('yesterday went to bed at 11 pm and woke up at 7 because of the noise')
    expect([row.startDate, row.endDate, row.comment]).toEqual(['27/11/2026', '28/11/2026', 'of the noise'])
  })

  it('buildVoiceSleep gives the "Log sleep" input, with its checks', () => {
    const [row] = night('went to bed at 11 pm and woke up at 7 because of the noise')
    expect(buildVoiceSleep([row], PARIS)).toEqual({
      ok: true,
      inputs: [{ startUtc: '2026-11-28T22:00:00.000Z', endUtc: '2026-11-29T06:00:00.000Z', timezone: PARIS, comment: 'of the noise' }],
      ambiguousTime: false,
    })
    const [bedOnly] = night('went to bed at 11 pm')
    const built = buildVoiceSleep([bedOnly], PARIS)
    expect(built.ok).toBe(false)
    expect(built.ok ? null : Object.keys(built.rowErrors)).toEqual([bedOnly.key])
  })
})
