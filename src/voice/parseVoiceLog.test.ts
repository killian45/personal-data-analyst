import { describe, expect, it } from 'vitest'

import type { Habit } from '../database/types'
import { parseVoiceLog, voiceLocalDateTime, type VoiceItem } from './parseVoiceLog'
import { testHabit as habit, testHabit, testHabitWithOptions } from './testHabits'

const coffee = habit('coffee', 'Coffee', 'number')
const water = habit('water', 'Water', 'number', { unit: 'ml' } as Partial<Habit>)
const meditation = habit('meditation', 'Meditation', 'checkbox')
const mood = habit('mood', 'Mood', 'label')
const journal = habit('journal', 'Journal', 'text')
const reading = habit('reading', 'Reading', 'stopwatch')
const EN_HABITS = [coffee, water, meditation, mood, journal, reading]

const cafe = habit('cafe', 'Café', 'number')
const sport = habit('sport', 'Sport', 'checkbox')
const humeur = habit('humeur', 'Humeur', 'label', { labelOptions: ['bonne', 'très bonne', 'mauvaise'] } as Partial<Habit>)
const lecture = habit('lecture', 'Lecture', 'stopwatch')
const FR_HABITS = [cafe, sport, humeur, lecture]

/** Short form of the items for readable expectations. */
function brief(items: VoiceItem[]): string[] {
  return items.map((item) => {
    if (item.kind === 'problem') {
      const who = 'habitId' in item ? ` ${item.habitId}` : 'habitIds' in item ? ` ${item.habitIds.join('+')}` : ''
      const why = 'comment' in item && item.comment ? ` [${item.comment}]` : ''
      return `${item.problem}${who}: ${item.heard}${why}`
    }
    const pad = (n: number) => String(n).padStart(2, '0')
    if (item.kind === 'sleep') {
      const clock = (c: { hour: number; minute: number } | null) => (c ? `${pad(c.hour)}:${pad(c.minute)}` : '?')
      return `sleep ${clock(item.bed)}-${clock(item.wake)}${item.comment ? ` [${item.comment}]` : ''}`
    }
    const value =
      item.habitType !== 'stopwatch'
        ? String(item.value)
        : item.range
          ? `${pad(item.range.start.hour)}:${pad(item.range.start.minute)}-${pad(item.range.end.hour)}:${pad(item.range.end.minute)} (${item.durationMs / 60_000} min)`
          : `${item.durationMs / 60_000} min`
    return `${item.habitId}=${value}${item.comment ? ` [${item.comment}]` : ''}`
  })
}

function en(text: string, habits: Habit[] = EN_HABITS) {
  return parseVoiceLog(text, habits, 'en')
}
function fr(text: string, habits: Habit[] = FR_HABITS) {
  return parseVoiceLog(text, habits, 'fr')
}

describe('parseVoiceLog — several habits in one recording (English)', () => {
  it("reads the example sentence of the plan (\"read\" = \"Reading\")", () => {
    const result = en('2 coffees, meditated, mood good, read 30 minutes')
    expect(brief(result.items)).toEqual(['coffee=2', 'meditation=true', 'mood=good', 'reading=30 min'])
    expect(result.when).toEqual({ dayOffset: 0, clock: null })
  })

  it('works without punctuation, cutting before each habit name', () => {
    expect(brief(en('coffee 2 water 500 meditation').items)).toEqual(['coffee=2', 'water=500', 'meditation=true'])
  })

  it('cuts at "and" and "then"', () => {
    expect(brief(en('I had 3 coffees and 750 ml of water then meditated').items)).toEqual([
      'coffee=3',
      'water=750',
      'meditation=true',
    ])
  })

  it('keeps the spoken order and quotes what was heard', () => {
    const result = en('Water 500, coffee 1')
    expect(result.items).toEqual([
      { kind: 'proposal', habitId: 'water', habitType: 'number', value: 500, heard: 'Water 500' },
      { kind: 'proposal', habitId: 'coffee', habitType: 'number', value: 1, heard: 'coffee 1' },
    ])
  })

  it('returns nothing for an empty or blank recording', () => {
    expect(en('').items).toEqual([])
    expect(en('   ').items).toEqual([])
  })
})

describe('parseVoiceLog — number habits', () => {
  it('reads digits, decimals with a dot or a comma, and number words', () => {
    expect(brief(en('coffee 2.5').items)).toEqual(['coffee=2.5'])
    expect(brief(fr('café 1,5').items)).toEqual(['cafe=1.5'])
    expect(brief(en('two coffees').items)).toEqual(['coffee=2'])
    expect(brief(en('water twenty five').items)).toEqual(['water=25'])
    expect(brief(fr('deux cafés').items)).toEqual(['cafe=2'])
    expect(brief(fr('vingt-cinq cafés').items)).toEqual(['cafe=25'])
  })

  it('reads "and a half"', () => {
    expect(brief(en('two and a half coffees').items)).toEqual(['coffee=2.5'])
  })

  it('reads "a coffee" as 1 and "zero" as 0', () => {
    expect(brief(en('a coffee').items)).toEqual(['coffee=1'])
    expect(brief(fr('un café').items)).toEqual(['cafe=1'])
    expect(brief(en('zero coffee').items)).toEqual(['coffee=0'])
  })

  it('never turns a missing number into zero', () => {
    expect(brief(en('coffee').items)).toEqual(['missingValue coffee: coffee'])
    expect(brief(en('no coffee').items)).toEqual(['missingValue coffee: no coffee'])
  })

  it('reports two numbers for one habit as unclear', () => {
    expect(brief(en('coffee 2 3').items)).toEqual(['unclearValue coffee: coffee 2 3'])
  })
})

describe('parseVoiceLog — checkbox, label and text habits', () => {
  it('checkbox: named = done; a negation = not done', () => {
    expect(brief(en('meditation').items)).toEqual(['meditation=true'])
    expect(brief(en("I didn't meditate").items)).toEqual(['meditation=false'])
    expect(brief(en('no meditation').items)).toEqual(['meditation=false'])
    expect(brief(fr('pas de sport').items)).toEqual(['sport=false'])
    expect(brief(fr('sport').items)).toEqual(['sport=true'])
  })

  it('label: one of the options, longest option first, stored spelling kept', () => {
    expect(brief(en('mood good').items)).toEqual(['mood=good'])
    expect(brief(en('mood very good').items)).toEqual(['mood=very good'])
    expect(brief(fr('humeur tres bonne').items)).toEqual(['humeur=très bonne'])
  })

  it('label: no option is a missing value', () => {
    expect(brief(en('mood great').items)).toEqual(['missingValue mood: mood great'])
  })

  it('label: several options give one entry each, in the order said', () => {
    expect(brief(en('mood bad good').items)).toEqual(['mood=bad', 'mood=good'])
    // The same option twice counts once; "very good" still wins over "good".
    expect(brief(en('mood good good very good').items)).toEqual(['mood=good', 'mood=very good'])
  })

  it('text: everything up to the next habit name, "and" and commas included', () => {
    const result = en('Journal: nice walk, saw a friend and had lunch. Coffee 2')
    expect(result.items[0]).toMatchObject({
      habitId: 'journal',
      habitType: 'text',
      value: 'nice walk, saw a friend and had lunch',
    })
    expect(brief(result.items).slice(1)).toEqual(['coffee=2'])
  })

  it('text: name alone is a missing value', () => {
    expect(brief(en('journal').items)).toEqual(['missingValue journal: journal'])
  })
})

describe('parseVoiceLog — stopwatch habits (durations only)', () => {
  it.each([
    ['reading 30 minutes', 30],
    ['reading 45 min', 45],
    ['reading 1 hour', 60],
    ['reading 1 hour 30', 90],
    ['reading 1 hour 15 minutes', 75],
    ['reading 1 hour and 30 minutes', 90],
    ['reading 1h30', 90],
    ['reading 1.5 hours', 90],
    ['reading an hour', 60],
    ['reading an hour and a half', 90],
    ['reading half an hour', 30],
    ['reading two hours', 120],
  ])('English: %s', (text, minutes) => {
    expect(brief(en(text).items)).toEqual([`reading=${minutes} min`])
  })

  it.each([
    ['lecture 30 minutes', 30],
    ['lecture une heure', 60],
    ['lecture une heure et demie', 90],
    ['lecture une demi-heure', 30],
    ['lecture 1 h 30', 90],
    ['lecture 1h15', 75],
  ])('French: %s', (text, minutes) => {
    expect(brief(fr(text).items)).toEqual([`lecture=${minutes} min`])
  })

  it('start/stop is not supported by voice', () => {
    expect(brief(en('start reading').items)).toEqual(['stopwatchStartStop reading: start reading'])
    expect(brief(fr('arrête la lecture').items)).toEqual(['stopwatchStartStop lecture: arrête la lecture'])
  })

  it('a number without minutes or hours is unclear; nothing is missing', () => {
    expect(brief(en('reading 30').items)).toEqual(['unclearValue reading: reading 30'])
    expect(brief(en('reading').items)).toEqual(['missingValue reading: reading'])
  })
})

describe('parseVoiceLog — habit names', () => {
  it('ignores accents and case', () => {
    expect(brief(fr('CAFE 2').items)).toEqual(['cafe=2'])
  })

  it('prefers the longest name', () => {
    const decaf = habit('decaf', 'Decaf coffee', 'number')
    expect(brief(en('decaf coffee 1, coffee 2', [coffee, decaf]).items)).toEqual(['decaf=1', 'coffee=2'])
  })

  it('keeps "and" inside a habit name', () => {
    const pen = habit('pen', 'Pen and paper', 'checkbox')
    expect(brief(en('pen and paper, coffee 1', [pen, coffee]).items)).toEqual(['pen=true', 'coffee=1'])
  })

  it('reports two habits with the same name', () => {
    const coffee2 = habit('coffee2', 'coffee', 'number')
    expect(brief(en('coffee 2', [coffee, coffee2]).items)).toEqual(['severalHabits coffee+coffee2: coffee 2'])
  })

  it('ignores archived and deleted habits', () => {
    const archived = habit('old', 'Tea', 'number', { archived: true })
    const deleted = habit('gone', 'Juice', 'number', { deletedAt: '2026-02-01T00:00:00.000Z' })
    expect(brief(en('tea 1, juice 2', [archived, deleted]).items)).toEqual([
      'notUnderstood: tea 1',
      'notUnderstood: juice 2',
    ])
  })

  it('does not match short unrelated words', () => {
    const run = habit('run', 'Run', 'checkbox')
    expect(brief(en('running', [run]).items)).toEqual(['notUnderstood: running'])
  })
})

describe('parseVoiceLog — nothing is silently discarded', () => {
  it('reports words that match no habit', () => {
    expect(brief(en('coffee 2, walked the dog').items)).toEqual(['coffee=2', 'notUnderstood: walked the dog'])
  })

  it('ignores filler words on their own', () => {
    expect(brief(en('ok so, coffee 2, yes').items)).toEqual(['coffee=2'])
  })

  it('reports a lone number', () => {
    expect(brief(en('coffee 2, 3').items)).toEqual(['coffee=2', 'notUnderstood: 3'])
  })
})

describe('parseVoiceLog — day and time', () => {
  it.each([
    ['coffee 2 at 8 pm', { hour: 20, minute: 0 }],
    ['coffee 2 at 8:30 am', { hour: 8, minute: 30 }],
    ['coffee 2 at 8 p.m.', { hour: 20, minute: 0 }],
    ['coffee 2 at 20:15', { hour: 20, minute: 15 }],
    ['coffee 2 at 12 am', { hour: 0, minute: 0 }],
    ['coffee 2 at 12 pm', { hour: 12, minute: 0 }],
    ['coffee 2 at noon', { hour: 12, minute: 0 }],
    ['coffee 2 at 7', { hour: 7, minute: 0 }],
    ["coffee 2 at 7 o'clock", { hour: 7, minute: 0 }],
    ['coffee 2 at around 7', { hour: 7, minute: 0 }],
    ['coffee 2, 9 pm', { hour: 21, minute: 0 }],
  ])('English: %s', (text, clock) => {
    const result = en(text)
    expect(result.when.clock).toEqual(clock)
    expect(brief(result.items)).toEqual(['coffee=2'])
  })

  it.each([
    ['café 2 à 20h', { hour: 20, minute: 0 }],
    ['café 2 à 20h30', { hour: 20, minute: 30 }],
    ['café 2 à 20 h 30', { hour: 20, minute: 30 }],
    ['café 2 à 8 heures et demie', { hour: 8, minute: 30 }],
    ['café 2 vers 21h', { hour: 21, minute: 0 }],
    ['café 2 à 20:15', { hour: 20, minute: 15 }],
    ['café 2 à midi', { hour: 12, minute: 0 }],
  ])('French: %s', (text, clock) => {
    const result = fr(text)
    expect(result.when.clock).toEqual(clock)
    expect(brief(result.items)).toEqual(['cafe=2'])
  })

  it('reads day words', () => {
    expect(en('coffee 2 yesterday').when).toEqual({ dayOffset: -1, clock: null })
    expect(en('yesterday at 9 pm coffee 2').when).toEqual({ dayOffset: -1, clock: { hour: 21, minute: 0 } })
    expect(en('the day before yesterday coffee 2').when.dayOffset).toBe(-2)
    expect(en('today coffee 2').when.dayOffset).toBe(0)
    expect(fr('hier café 2').when.dayOffset).toBe(-1)
    expect(fr('avant-hier café 2').when.dayOffset).toBe(-2)
    expect(fr("aujourd'hui café 2").when.dayOffset).toBe(0)
  })

  it('an invalid time is not a time', () => {
    const result = en('coffee 2 at 25')
    expect(result.when.clock).toBeNull()
    expect(brief(result.items)).toEqual(['unclearValue coffee: coffee 2 at 25'])
  })

  it('French "1h30" without "à" stays a duration, not a time', () => {
    const result = fr('lecture 1h30')
    expect(result.when.clock).toBeNull()
    expect(brief(result.items)).toEqual(['lecture=90 min'])
  })

  it('several times: the first is used and the others are reported', () => {
    const result = en('coffee 2 at 8 am, water 500 at 9 am')
    expect(result.when.clock).toEqual({ hour: 8, minute: 0 })
    expect(brief(result.items)).toEqual(['coffee=2', 'water=500', 'severalTimes: at 9 am'])
  })
})

describe('voiceLocalDateTime', () => {
  const now = new Date('2026-03-01T10:20:00.000Z')

  it('is null when nothing was said (= now)', () => {
    expect(voiceLocalDateTime({ dayOffset: 0, clock: null }, now, 'Europe/Paris')).toBeNull()
  })

  it('uses the local date of the timezone, not the UTC date', () => {
    // 10:20 UTC on 1 March = 23:20 on 1 March in Auckland (UTC+13).
    expect(voiceLocalDateTime({ dayOffset: 0, clock: { hour: 8, minute: 5 } }, now, 'Pacific/Auckland')).toBe(
      '2026-03-01T08:05',
    )
    const late = new Date('2026-03-01T12:00:00.000Z') // 2 March 01:00 in Auckland
    expect(voiceLocalDateTime({ dayOffset: 0, clock: { hour: 8, minute: 0 } }, late, 'Pacific/Auckland')).toBe(
      '2026-03-02T08:00',
    )
  })

  it('"yesterday" without a time keeps the current clock time, across month ends', () => {
    expect(voiceLocalDateTime({ dayOffset: -1, clock: null }, now, 'Europe/Paris')).toBe('2026-02-28T11:20')
    expect(
      voiceLocalDateTime({ dayOffset: -1, clock: null }, new Date('2027-01-01T08:00:00.000Z'), 'Europe/Paris'),
    ).toBe('2026-12-31T09:00')
  })

  it('"the day before yesterday at 21:30"', () => {
    expect(voiceLocalDateTime({ dayOffset: -2, clock: { hour: 21, minute: 30 } }, now, 'Europe/Paris')).toBe(
      '2026-02-27T21:30',
    )
  })
})

// Cases reported by the user on 2026-11-29 (habit names made up).
describe('parseVoiceLog — feedback from the first phone test', () => {
  it('a category habit with two moods said ("mood calm happy")', () => {
    const feeling = testHabitWithOptions('feeling', 'Feeling', ['calm', 'happy', 'tired'])
    expect(brief(en('Feeling calm happy', [feeling]).items)).toEqual(['feeling=calm', 'feeling=happy'])
  })

  it.each([
    ['study 16 hours 16 to 17 hours 13', '16:16-17:13 (57 min)'],
    ['study 16:16 to 17:13', '16:16-17:13 (57 min)'],
    ['study from 4 to 5 pm', '16:00-17:00 (60 min)'],
    ['study from 4:30 pm to 5:15 pm', '16:30-17:15 (45 min)'],
    ['study from 9 am until noon', '09:00-12:00 (180 min)'],
    ['study between 8 and 9 am', '08:00-09:00 (60 min)'],
    ['study 23:30 to 0:15', '23:30-00:15 (45 min)'],
  ])('English start and end times: %s', (text, expected) => {
    const study = testHabit('study', 'Study', 'stopwatch')
    const result = en(text, [study])
    expect(brief(result.items)).toEqual([`study=${expected}`])
    expect(result.when.clock).toBeNull()
  })

  it.each([
    ['étude de 16h16 à 17h13', '16:16-17:13 (57 min)'],
    ['étude 16 h 16 à 17 h 13', '16:16-17:13 (57 min)'],
    ["étude de 9h jusqu'à 10h30", '09:00-10:30 (90 min)'],
    ['étude entre 8h et 9h', '08:00-09:00 (60 min)'],
    ['étude de 23h30 à minuit', '23:30-00:00 (30 min)'],
  ])('French start and end times: %s', (text, expected) => {
    const etude = testHabit('etude', 'Étude', 'stopwatch')
    const result = fr(text, [etude])
    expect(brief(result.items)).toEqual([`etude=${expected}`])
    expect(result.when.clock).toBeNull()
  })

  it('start and end times work with a day said', () => {
    const study = testHabit('study', 'Study', 'stopwatch')
    const result = en('yesterday study 16:16 to 17:13', [study])
    expect(result.when).toEqual({ dayOffset: -1, clock: null })
    expect(brief(result.items)).toEqual(['study=16:16-17:13 (57 min)'])
  })

  it('a range plus a duration, two ranges, or the same start and end are unclear', () => {
    const study = testHabit('study', 'Study', 'stopwatch')
    expect(brief(en('study 30 minutes from 4 to 5 pm', [study]).items)[0]).toMatch(/^unclearValue study/)
    expect(brief(en('study 1:00 to 2:00 3:00 to 4:00', [study]).items)[0]).toMatch(/^unclearValue study/)
    expect(brief(en('study 4:00 to 4:00', [study]).items)[0]).toMatch(/^unclearValue study/)
  })

  it('numbers like "2 to 3" stay numbers', () => {
    expect(brief(en('coffee 2 to 3').items)).toEqual(['unclearValue coffee: coffee 2 to 3'])
  })

  it('a range said for a habit that is not a stopwatch is reported, not dropped', () => {
    expect(brief(en('coffee 2 from 4 to 5 pm').items)).toEqual(['coffee=2', 'notUnderstood: from 4 to 5 pm'])
  })

  it('a habit name cut into pieces by the recogniser ("duo lingo")', () => {
    const lingo = testHabit('lingo', 'Duolingo', 'number')
    expect(brief(en('I duo lingo 30 mg', [lingo]).items)).toEqual(['lingo=30'])
    expect(brief(en('do oh lingo 30', [lingo]).items)).toEqual(['notUnderstood: do oh lingo 30'])
  })

  it('two words joined by the recogniser ("studytime")', () => {
    const study = testHabit('studytime', 'Study time', 'stopwatch')
    expect(brief(en('studytime 45 minutes', [study]).items)).toEqual(['studytime=45 min'])
  })

  it('joined pieces must be about as long as the name', () => {
    const notebook = testHabit('notebook', 'Notebook', 'checkbox')
    // "no" + "te" = "note": too short for "Notebook".
    expect(brief(en('no te', [notebook]).items)).toEqual(['notUnderstood: no te'])
    expect(brief(en('note book', [notebook]).items)).toEqual(['notebook=true'])
  })
})

describe('parseVoiceLog — near-misses of the recogniser', () => {
  it('accepts one wrong letter from 6 letters on, two from 9 letters on', () => {
    expect(brief(en('medatation').items)).toEqual(['meditation=true'])
    const lingo = testHabit('lingo', 'Duolingo', 'number')
    expect(brief(en('duolinga 20', [lingo]).items)).toEqual(['lingo=20'])
    const journaling = testHabit('journaling', 'Journalling', 'checkbox')
    expect(brief(en('jurnaling', [journaling]).items)).toEqual(['journaling=true'])
  })

  it('needs the same first letter and refuses short words', () => {
    expect(brief(en('toffee 2').items)).toEqual(['notUnderstood: toffee 2'])
    expect(brief(en('later 500').items)).toEqual(['notUnderstood: later 500'])
  })
})

describe('parseVoiceLog — "because …" becomes the comment', () => {
  it('takes the reason up to the next habit name, "and" included', () => {
    expect(brief(en('coffee 2 because I was tired and cold, meditation').items)).toEqual([
      'coffee=2 [I was tired and cold]',
      'meditation=true',
    ])
  })

  it('a reason after a comma belongs to the habit just before', () => {
    expect(brief(en('coffee 2, because tired').items)).toEqual(['coffee=2 [tired]'])
  })

  it('French: "parce que" and "car"', () => {
    expect(brief(fr('café 2 parce que fatigué').items)).toEqual(['cafe=2 [fatigué]'])
    expect(brief(fr("café 2 parce qu'il pleut").items)).toEqual(['cafe=2 [il pleut]'])
    expect(brief(fr('sport car beau temps').items)).toEqual(['sport=true [beau temps]'])
  })

  it('every label entry, a text and a row without value keep the reason', () => {
    expect(brief(en('mood good bad because long day').items)).toEqual(['mood=good [long day]', 'mood=bad [long day]'])
    expect(brief(en('journal nice walk because sunny').items)).toEqual(['journal=nice walk [sunny]'])
    expect(brief(en('coffee because tired').items)).toEqual(['missingValue coffee: coffee [tired]'])
  })

  it('numbers in the reason are not read as values', () => {
    expect(brief(en('coffee 2 because I slept 5 hours').items)).toEqual(['coffee=2 [I slept 5 hours]'])
  })

  it('a reason without a habit is shown as not understood', () => {
    expect(brief(en('because I was tired').items)).toEqual(['notUnderstood: because I was tired'])
  })
})

describe('parseVoiceLog — other names (aliases)', () => {
  it('matches an alias like the habit name', () => {
    const result = parseVoiceLog('2 espressos, decaf 1', [coffee], 'en', { coffee: ['espresso', 'decaf'] })
    expect(brief(result.items)).toEqual(['coffee=2', 'coffee=1'])
  })

  it('a multi-word alias, and a name equal to an alias, count as one habit', () => {
    const result = parseVoiceLog('flat white 1, coffee 2', [coffee], 'en', { coffee: ['flat white', 'Coffee'] })
    expect(brief(result.items)).toEqual(['coffee=1', 'coffee=2'])
  })

  it('aliases of archived habits are ignored', () => {
    const old = testHabit('old', 'Tea', 'number', { archived: true })
    expect(brief(parseVoiceLog('chai 2', [old], 'en', { old: ['chai'] }).items)).toEqual(['notUnderstood: chai 2'])
  })
})

// Cases reported by the user after the second phone test, 2026-11-29 (habit names made up).
describe('parseVoiceLog — feedback from the second phone test', () => {
  const magnesium = habit('magnesium', 'Magnesium', 'number')

  it('"at 14 hours 48" is 14:48, and the minutes are not a second value', () => {
    const result = en('Mag ne sium 30 mg at 14 hours 48', [magnesium])
    expect(result.when.clock).toEqual({ hour: 14, minute: 48 })
    expect(brief(result.items)).toEqual(['magnesium=30'])
  })

  it.each([
    ['coffee 2 at 14 hours', { hour: 14, minute: 0 }],
    ['coffee 2 at 7 h 15 pm', { hour: 19, minute: 15 }],
    ['coffee 2 at half past 8:00 p.m.', { hour: 20, minute: 30 }],
    ['coffee 2 half past 8 pm', { hour: 20, minute: 30 }],
    ['coffee 2 at quarter past 9', { hour: 9, minute: 15 }],
    ['coffee 2 at a quarter to 9 pm', { hour: 20, minute: 45 }],
    ['coffee 2 at 20 past 7', { hour: 7, minute: 20 }],
    ['coffee 2 at 10 minutes to 8 am', { hour: 7, minute: 50 }],
    ['coffee 2 at quarter to 12 am', { hour: 23, minute: 45 }],
    ['coffee 2 at 7:00 p.m. 15', { hour: 19, minute: 15 }],
    ['coffee 2 at 7 pm 45', { hour: 19, minute: 45 }],
  ])('English time: %s', (text, clock) => {
    const result = en(text)
    expect(result.when.clock).toEqual(clock)
    expect(brief(result.items)).toEqual(['coffee=2'])
  })

  it.each([
    ['café 2 à 8 heures et quart', { hour: 8, minute: 15 }],
    ['café 2 à 9 heures moins le quart', { hour: 8, minute: 45 }],
    ['café 2 à 21h moins quart', { hour: 20, minute: 45 }],
  ])('French time: %s', (text, clock) => {
    const result = fr(text)
    expect(result.when.clock).toEqual(clock)
    expect(brief(result.items)).toEqual(['cafe=2'])
  })

  it('durations are not read as times of day', () => {
    expect(brief(en('reading around 2 hours').items)).toEqual(['reading=120 min'])
    expect(en('reading around 2 hours').when.clock).toBeNull()
    expect(brief(en('reading at 7 pm 30 minutes').items)).toEqual(['reading=30 min'])
    expect(en('reading at 7 pm 30 minutes').when.clock).toEqual({ hour: 19, minute: 0 })
    // A small number after am/pm is not minutes.
    expect(brief(en('at 8 pm coffee 2').items)).toEqual(['coffee=2'])
  })

  it('"half an hour" and "coffee and a half" are unchanged', () => {
    expect(brief(en('reading half an hour').items)).toEqual(['reading=30 min'])
    expect(brief(en('coffee 1 and a half').items)).toEqual(['coffee=1.5'])
  })

  it.each([
    ['mood good 30 minutes ago because I had a long day', 30],
    ['coffee 2 two hours ago', 120],
    ['coffee 2 an hour ago', 60],
    ['coffee 2 an hour and a half ago', 90],
    ['coffee 2 1 hour 15 ago', 75],
    ['coffee 2 half an hour ago', 30],
  ])('"ago": %s', (text, minutes) => {
    const result = en(text)
    expect(result.when).toEqual({ dayOffset: 0, clock: null, minutesAgo: minutes })
    expect(result.items.every((item) => item.kind === 'proposal')).toBe(true)
  })

  it('"ago" keeps the reason and the value', () => {
    expect(brief(parseVoiceLog('I feel good 30 minutes ago because I had a long day', EN_HABITS, 'en', { mood: ['feel'] }).items)).toEqual([
      'mood=good [I had a long day]',
    ])
  })

  it('French "il y a"', () => {
    expect(fr('café 2 il y a 20 minutes').when).toEqual({ dayOffset: 0, clock: null, minutesAgo: 20 })
    expect(fr('il y a une heure et demie café 2').when).toEqual({ dayOffset: 0, clock: null, minutesAgo: 90 })
    expect(brief(fr('café 2 il y a 20 minutes').items)).toEqual(['cafe=2'])
  })

  it('a day said with "ago" is reported as a second time', () => {
    const result = en('coffee 2 yesterday 2 hours ago')
    expect(result.when).toEqual({ dayOffset: 0, clock: null, minutesAgo: 120 })
    expect(brief(result.items)).toEqual(['coffee=2', 'severalTimes: yesterday'])
  })

  it('label options joined by "and" stay with the habit', () => {
    const moodHabit = testHabitWithOptions('mood', 'Mood', ['calm', 'happy', 'sad'])
    const result = en('My mood is happy and calm at half past 8:00 p.m.', [moodHabit, coffee])
    expect(brief(result.items)).toEqual(['mood=happy', 'mood=calm'])
    expect(result.when.clock).toEqual({ hour: 20, minute: 30 })
    // A following part with other words, or another habit, is not taken.
    expect(brief(en('mood happy and coffee 2', [moodHabit, coffee]).items)).toEqual(['mood=happy', 'coffee=2'])
    expect(brief(en('mood happy and calm walk', [moodHabit]).items)).toEqual([
      'mood=happy',
      'notUnderstood: calm walk',
    ])
  })

  it('"7 pm 15" is 19:15 (here a bedtime, see sleep below)', () => {
    const result = en('I went to bed at 7:00 p.m. 15 because the film ended late')
    expect(brief(result.items)).toEqual(['sleep 19:15-? [the film ended late]'])
    // A sleep time is not the time of the other entries.
    expect(result.when.clock).toBeNull()
  })
})

describe('voiceLocalDateTime — "minutes ago"', () => {
  it('subtracts elapsed time, across midnight and daylight-saving changes', () => {
    // 00:10 in Paris on 1 March: 30 minutes ago is 23:40 the day before.
    expect(voiceLocalDateTime({ dayOffset: 0, clock: null, minutesAgo: 30 }, new Date('2026-02-28T23:10:00.000Z'), 'Europe/Paris')).toBe(
      '2026-02-28T23:40',
    )
    // 29 March 2026, 03:30 in Paris (summer time began at 02:00 → 03:00): 1 hour ago was 01:30.
    expect(voiceLocalDateTime({ dayOffset: 0, clock: null, minutesAgo: 60 }, new Date('2026-03-29T01:30:00.000Z'), 'Europe/Paris')).toBe(
      '2026-03-29T01:30',
    )
  })
})

// Sleep by voice (user decision 2026-11-30).
describe('parseVoiceLog — sleep', () => {
  it.each([
    ['I went to bed at 11 pm and woke up at 7', 'sleep 23:00-07:00'],
    ['went to bed at 11 and woke up at 7', 'sleep 23:00-07:00'],
    ['slept from 23:15 to 6:40', 'sleep 23:15-06:40'],
    ['slept from 11 to 7', 'sleep 23:00-07:00'],
    ['I slept 11 pm to 7 am', 'sleep 23:00-07:00'],
    ['went to bed at 1 am, woke up at 9 am', 'sleep 01:00-09:00'],
    ['went to bed at 22:00, woke up at 5', 'sleep 22:00-05:00'],
    ['fell asleep around 12 and got up at 8', 'sleep 00:00-08:00'],
    ['bedtime 10:30 pm', 'sleep 22:30-?'],
    ['went to bed at 9', 'sleep 21:00-?'],
    ['went to bed at 1', 'sleep 01:00-?'],
    ['woke up at 6:30', 'sleep ?-06:30'],
    ['woke up at 8', 'sleep ?-08:00'],
    ['slept until 9', 'sleep ?-09:00'],
  ])('English: %s', (text, expected) => {
    expect(brief(en(text).items)).toEqual([expected])
  })

  it.each([
    ['je me suis couché à 23h et réveillé à 7h', 'sleep 23:00-07:00'],
    ['dormi de 23h30 à 6h', 'sleep 23:30-06:00'],
    ['couchée à 11h, levée à 7', 'sleep 23:00-07:00'],
    ['levé à 7h15', 'sleep ?-07:15'],
  ])('French: %s', (text, expected) => {
    expect(brief(fr(text).items)).toEqual([expected])
  })

  it('a reason becomes the comment; reasons of bedtime and wake time are joined', () => {
    expect(brief(en('went to bed at half past 10, got up at 7 because of the noise').items)).toEqual([
      'sleep 22:30-07:00 [of the noise]',
    ])
    expect(brief(en('went to bed at 11 pm because tired, woke up at 7 because of the alarm').items)).toEqual([
      'sleep 23:00-07:00 [tired; of the alarm]',
    ])
  })

  it('works with habits in the same recording; the sleep times are not their time', () => {
    const result = en('coffee 2 at 8 am, went to bed at 11 pm and woke up at 7, meditated')
    expect(brief(result.items)).toEqual(['coffee=2', 'sleep 23:00-07:00', 'meditation=true'])
    expect(result.when.clock).toEqual({ hour: 8, minute: 0 })
    expect(result.items.some((item) => item.kind === 'problem')).toBe(false)
  })

  it('sleep words without a time are not a night', () => {
    expect(brief(en('I slept well').items)).toEqual(['notUnderstood: I slept well'])
    expect(brief(en('reading 30 minutes before bed').items)).toEqual(['reading=30 min'])
  })

  it('two bedtimes stay two nights; a wake time first is not paired with a later bedtime', () => {
    expect(brief(en('woke up at 7, went to bed at 11 pm').items)).toEqual(['sleep ?-07:00', 'sleep 23:00-?'])
  })

  it("the user's own sleep words", () => {
    const aliases = { 'sleep.bed': ['hit the sack'], 'sleep.wake': ['alarm'] }
    expect(brief(parseVoiceLog('hit the sack at 11, alarm at 6:45', EN_HABITS, 'en', aliases).items)).toEqual([
      'sleep 23:00-06:45',
    ])
  })

  it('"yesterday" stays the day of the night (the check screen uses it)', () => {
    const result = en('yesterday went to bed at 11 pm and woke up at 7')
    expect(result.when.dayOffset).toBe(-1)
    expect(brief(result.items)).toEqual(['sleep 23:00-07:00'])
  })
})
