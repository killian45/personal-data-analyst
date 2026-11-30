/**
 * Voice logging, step 1 (docs/VOICE_LOGGING_PLAN.md): turns the text of a
 * voice recording into proposed entries.
 *
 * - Pure functions: no database, no interface, no network, no AI. Simple
 *   rules only, so nothing the user says leaves the device.
 * - Nothing here is saved. The check screen (step 3) shows every proposal
 *   and every problem; the user corrects, removes or confirms each one.
 * - Nothing is silently discarded: words that match no habit come back as
 *   "notUnderstood" problems (except filler words such as "I had").
 *
 * How a sentence is read:
 * 1. Time words are taken out first: "yesterday", "at 8 pm", "à 20h30".
 *    One time applies to the whole recording.
 * 2. Habit names are found (longest name first, plural and simple word
 *    endings tolerated: "coffees" = "Coffee", "meditated" = "Meditation").
 * 3. The sentence is cut into parts at commas, full stops, "and", "then"
 *    ("et", "puis"...) and before each further habit name.
 * 4. Each part is read according to its habit's type: a number, yes/no,
 *    one or more of the label options, free text, or a duration or a
 *    start–end time (stopwatch).
 *
 * Start–end times ("16:16 to 17:13", "de 16h16 à 17h13") are found with
 * the time words and belong to the part they are said in. A habit name
 * cut up or joined by the recogniser ("duo lingo" = "Duolingo") is still
 * found by comparing the words without their spaces.
 */

import type { Habit } from '../database/types'
import { utcToLocalDateTime } from '../time/time'

export type VoiceLanguage = 'en' | 'fr'

export interface Clock {
  hour: number
  minute: number
}

/**
 * What was understood for one habit (shown on the check screen, never
 * saved directly). A label habit with several options heard ("mood
 * calm happy") gives one proposal per option, like logging several
 * labels from the habit's card.
 */
export type VoiceProposal = {
  kind: 'proposal'
  habitId: string
  heard: string
  /** The reason said after "because" / "parce que", for the entry's comment. */
  comment?: string
} & (
  | { habitType: 'number'; value: number }
  | { habitType: 'checkbox'; value: boolean }
  | { habitType: 'label'; value: string }
  | { habitType: 'text'; value: string }
  /**
   * A past session (the stopwatch itself is never started): a duration
   * ("30 minutes"), or a start and end time ("16:16 to 17:13"; range is
   * then set and durationMs is the time between them, past midnight if the
   * end is earlier than the start).
   */
  | { habitType: 'stopwatch'; durationMs: number; range: { start: Clock; end: Clock } | null }
)

export type VoiceProblem = { kind: 'problem'; heard: string } & (
  /** Words that match no habit. */
  | { problem: 'notUnderstood' }
  /** Several habits have this name. */
  | { problem: 'severalHabits'; habitIds: string[] }
  /** The habit was named but no value was heard (e.g. "coffee" for a number habit). */
  | { problem: 'missingValue'; habitId: string; comment?: string }
  /** Several possible values (e.g. "coffee 2 3"), or a number without minutes/hours for a stopwatch. */
  | { problem: 'unclearValue'; habitId: string; comment?: string }
  /** "Start/stop reading": not supported by voice; use the stopwatch. */
  | { problem: 'stopwatchStartStop'; habitId: string }
  /** More than one time or day was said; the first one is used. */
  | { problem: 'severalTimes' }
)

/**
 * A night said by voice ("went to bed at 11 pm and woke up at 7"): bedtime
 * and/or wake time as clock times (the check screen adds the dates). A
 * time said without am/pm is already guessed for a plausible night.
 */
export interface VoiceSleep {
  kind: 'sleep'
  bed: Clock | null
  wake: Clock | null
  heard: string
  comment?: string
}

export type VoiceItem = VoiceProposal | VoiceProblem | VoiceSleep

/** Keys of the user's own sleep words in the voice aliases ("other names"). */
export const SLEEP_BED_ALIAS_KEY = 'sleep.bed'
export const SLEEP_WAKE_ALIAS_KEY = 'sleep.wake'

/**
 * When the entries happened, as said in the recording.
 * dayOffset: 0 today, -1 yesterday, -2 the day before yesterday.
 * clock: null when no time of day was said.
 * minutesAgo: set when the time was said as "30 minutes ago" / "il y a
 * 30 minutes" (then dayOffset is 0 and clock null).
 */
export interface VoiceWhen {
  dayOffset: number
  clock: { hour: number; minute: number } | null
  minutesAgo?: number
}

export interface VoiceParseResult {
  /** Proposals and problems, in the order they were said. */
  items: VoiceItem[]
  when: VoiceWhen
}

// ---------------------------------------------------------------------------
// Words

interface LanguageWords {
  numbers: Record<string, number>
  separators: string[]
  negations: string[]
  startStop: string[]
  hourUnits: string[]
  minuteUnits: string[]
  /** Words after which a habit name counts as "one" ("a coffee"). */
  oneArticles: string[]
  /** Words that alone mean nothing to log ("I had", "yes"). */
  fillers: string[]
  /** Word sequences merged into one token before anything else. */
  merges: { words: string[]; into: string }[]
  /** Day words, longest first. */
  days: { words: string[]; offset: number }[]
  /** Words that introduce a time of day ("at", "à"). */
  clockTriggers: string[]
  /** Words that are a time of day on their own. */
  clockWords: Record<string, number>
  /** Words that start a reason, saved as the entry's comment ("because …"). */
  reasons: string[][]
  /**
   * Words for minutes before or after the hour said ("half past 8",
   * "quarter to 9"). "20 past 8" is read separately (English).
   */
  pastTo: { words: string[]; minutes: number }[]
  /** "<duration> ago" (after) or "il y a <duration>" (before). */
  ago: { words: string[]; position: 'before' | 'after' }
  /**
   * Sleep words, followed by a time: bed ("went to bed at 11 pm"), wake
   * ("woke up at 7"), range ("slept from 23:15 to 6:40").
   */
  sleep: { bed: string[][]; wake: string[][]; range: string[][] }
}

const HALF = '+half'
const HALF_HOUR = '+halfhour'
/** French "et quart" (+15 minutes) and "moins le quart" (-15 minutes) after an hour. */
const QUARTER_PAST = '+quarterpast'
const QUARTER_TO = '+quarterto'

const EN: LanguageWords = {
  numbers: {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
    seventy: 70, eighty: 80, ninety: 90,
  },
  separators: ['and', 'then', 'also', 'plus'],
  negations: ['no', 'not', 'didn', 'don', 'doesn', 'wasn', 'haven', 'hasn', 'skipped', 'without', 'never', 'none'],
  startStop: ['start', 'started', 'starting', 'begin', 'began', 'stop', 'stopped', 'stopping', 'pause', 'paused', 'finish', 'finished'],
  hourUnits: ['hour', 'hours', 'hr', 'hrs', 'h'],
  minuteUnits: ['minute', 'minutes', 'min', 'mins'],
  oneArticles: ['a', 'an'],
  fillers: [
    'i', 'm', 've', 'had', 'have', 'has', 'drank', 'drink', 'ate', 'eat', 'did', 'do',
    'done', 'my', 'the', 'a', 'an', 'of', 'some', 'for', 'about', 'around', 'just',
    'ok', 'okay', 'so', 'um', 'uh', 'yes', 'yeah', 'cup', 'cups', 'glass', 'glasses',
    'times', 'this', 'last', 'morning', 'evening', 'night', 'tonight', 't', 'that', 'was',
  ],
  merges: [
    { words: ['and', 'a', 'half'], into: HALF },
    { words: ['a', 'half', 'hour'], into: HALF_HOUR },
    { words: ['half', 'an', 'hour'], into: HALF_HOUR },
    { words: ['half', 'hour'], into: HALF_HOUR },
  ],
  days: [
    { words: ['the', 'day', 'before', 'yesterday'], offset: -2 },
    { words: ['day', 'before', 'yesterday'], offset: -2 },
    { words: ['yesterday'], offset: -1 },
    { words: ['today'], offset: 0 },
  ],
  clockTriggers: ['at', 'around'],
  clockWords: { noon: 12, midnight: 0 },
  reasons: [['because']],
  pastTo: [
    { words: ['a', 'quarter', 'past'], minutes: 15 },
    { words: ['quarter', 'past'], minutes: 15 },
    { words: ['half', 'past'], minutes: 30 },
    { words: ['a', 'quarter', 'to'], minutes: -15 },
    { words: ['quarter', 'to'], minutes: -15 },
  ],
  ago: { words: ['ago'], position: 'after' },
  sleep: {
    bed: [
      ['went', 'to', 'bed'], ['go', 'to', 'bed'], ['going', 'to', 'bed'], ['gone', 'to', 'bed'],
      ['got', 'to', 'bed'], ['get', 'to', 'bed'], ['to', 'bed'], ['bedtime'], ['bed', 'time'],
      ['fell', 'asleep'], ['fall', 'asleep'], ['asleep'],
    ],
    wake: [
      ['woke', 'up'], ['woken', 'up'], ['wake', 'up'], ['waking', 'up'], ['woke'], ['got', 'up'],
      ['get', 'up'], ['slept', 'until'], ['slept', 'till'], ['sleep', 'until'],
    ],
    range: [['slept'], ['sleep'], ['sleeping']],
  },
}

const FR: LanguageWords = {
  numbers: {
    zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6,
    sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13,
    quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40,
    cinquante: 50, soixante: 60,
  },
  separators: ['et', 'puis', 'ensuite', 'aussi'],
  negations: ['pas', 'non', 'sans', 'jamais', 'aucun', 'aucune', 'rien'],
  startStop: ['commence', 'commencer', 'demarre', 'demarrer', 'lance', 'lancer', 'arrete', 'arreter', 'stop', 'pause', 'termine', 'terminer', 'fini', 'finir'],
  hourUnits: ['heure', 'heures', 'h'],
  minuteUnits: ['minute', 'minutes', 'min', 'mn'],
  oneArticles: [],
  fillers: [
    'je', 'j', 'ai', 'bu', 'mange', 'fait', 'fais', 'mon', 'ma', 'mes', 'le', 'la',
    'les', 'l', 'de', 'du', 'des', 'd', 'pour', 'environ', 'oui', 'euh', 'alors',
    'ok', 'tasse', 'tasses', 'verre', 'verres', 'fois', 'ce', 'cet', 'cette', 'c',
    'est', 'matin', 'soir', 'nuit', 'en', 'pendant',
  ],
  merges: [
    { words: ['et', 'demie'], into: HALF },
    { words: ['et', 'demi'], into: HALF },
    { words: ['et', 'quart'], into: QUARTER_PAST },
    { words: ['moins', 'le', 'quart'], into: QUARTER_TO },
    { words: ['moins', 'quart'], into: QUARTER_TO },
    { words: ['une', 'demi', 'heure'], into: HALF_HOUR },
    { words: ['une', 'demie', 'heure'], into: HALF_HOUR },
    { words: ['demi', 'heure'], into: HALF_HOUR },
    { words: ['demie', 'heure'], into: HALF_HOUR },
  ],
  days: [
    { words: ['avant', 'hier'], offset: -2 },
    { words: ['hier'], offset: -1 },
    { words: ['aujourd', 'hui'], offset: 0 },
  ],
  clockTriggers: ['a', 'vers'],
  clockWords: { midi: 12, minuit: 0 },
  reasons: [['parce', 'que'], ['parce', 'qu'], ['car']],
  pastTo: [],
  ago: { words: ['il', 'y', 'a'], position: 'before' },
  sleep: {
    bed: [['couche'], ['couchee'], ['couches'], ['couchees'], ['endormi'], ['endormie'], ['au', 'lit']],
    wake: [['reveille'], ['reveillee'], ['leve'], ['levee'], ['dormi', 'jusqu', 'a']],
    range: [['dormi']],
  },
}

const WORDS: Record<VoiceLanguage, LanguageWords> = { en: EN, fr: FR }

// ---------------------------------------------------------------------------
// Tokens

interface Token {
  /** Lower case, without accents. */
  text: string
  /** The value when the token is a number (digits or a number word). */
  number: number | null
  /** "8:30" written by the recogniser. */
  clock: { hour: number; minute: number } | null
  punctuation: boolean
  /** Position in the transcript (to quote what was heard). */
  start: number
  end: number
}

const TOKEN_PATTERN = /\d+:\d{2}|\d+(?:[.,]\d+)?|\p{L}+|[,.;!?]/gu

function normalise(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Splits a text into words, numbers and punctuation. Exported for tests. */
export function tokenise(text: string, language: VoiceLanguage): Token[] {
  const words = WORDS[language]
  const raw: Token[] = []

  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const original = match[0]
    const start = match.index
    const token: Token = {
      text: normalise(original),
      number: null,
      clock: null,
      punctuation: /^[,.;!?]$/.test(original),
      start,
      end: start + original.length,
    }

    const clock = /^(\d+):(\d{2})$/.exec(original)
    if (clock) {
      token.clock = { hour: Number(clock[1]), minute: Number(clock[2]) }
    } else if (/^\d/.test(original)) {
      token.number = Number(original.replace(',', '.'))
    } else if (token.text in words.numbers) {
      token.number = words.numbers[token.text]
    }

    raw.push(token)
  }

  // "twenty five" / "vingt-cinq" → 25 (number words only).
  const tokens: Token[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const token = raw[i]
    const next = raw[i + 1]
    const isTens = (t: Token) =>
      t.number !== null && t.number >= 20 && t.number % 10 === 0 && !/^\d/.test(t.text)
    const isUnit = (t: Token | undefined) =>
      t !== undefined && t.number !== null && t.number >= 1 && t.number <= 9 && !/^\d/.test(t.text)

    if (isTens(token) && isUnit(next)) {
      tokens.push({ ...token, number: token.number! + next.number!, end: next.end, text: `${token.text} ${next.text}` })
      i += 1
    } else {
      tokens.push(token)
    }
  }

  return mergeSpecialTokens(mergeAmPm(tokens), words)
}

/** "p.m." / "a.m." → one token "pm" / "am". */
function mergeAmPm(tokens: Token[]): Token[] {
  const result: Token[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]
    if ((t.text === 'a' || t.text === 'p') && tokens[i + 1]?.text === '.' && tokens[i + 2]?.text === 'm') {
      let last = i + 2
      if (tokens[i + 3]?.text === '.') last = i + 3
      result.push({ ...t, text: `${t.text}m`, end: tokens[last].end })
      i = last
    } else {
      result.push(t)
    }
  }
  return result
}

function sequenceAt(tokens: Token[], i: number, words: string[]): boolean {
  return words.every((word, k) => tokens[i + k]?.text === word)
}

function mergeSpecialTokens(tokens: Token[], words: LanguageWords): Token[] {
  const result: Token[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const merge = words.merges.find((m) => sequenceAt(tokens, i, m.words))
    if (merge) {
      const last = tokens[i + merge.words.length - 1]
      result.push({ text: merge.into, number: null, clock: null, punctuation: false, start: tokens[i].start, end: last.end })
      i += merge.words.length - 1
    } else {
      result.push(tokens[i])
    }
  }
  return result
}

// ---------------------------------------------------------------------------
// Matching words of habit names

function variants(word: string): string[] {
  const list = [word]
  for (const ending of ['es', 's', 'x']) {
    if (word.endsWith(ending) && word.length - ending.length >= 2) {
      list.push(word.slice(0, -ending.length))
    }
  }
  return list
}

/**
 * Same word, a plural ("coffees", "cafés"), or the same stem
 * ("meditated" / "meditation", "reading" / "read"): words of at least 4
 * letters sharing their first letters up to the last 2 of the shorter word.
 */
function wordsMatch(a: Token, b: Token): boolean {
  if (a.number !== null || b.number !== null) return a.number === b.number
  if (a.clock || b.clock) return a.text === b.text

  const va = variants(a.text)
  if (variants(b.text).some((v) => va.includes(v))) return true

  const shorter = Math.min(a.text.length, b.text.length)
  if (shorter < 4) return false
  let prefix = 0
  while (prefix < shorter && a.text[prefix] === b.text[prefix]) prefix += 1
  if (prefix >= Math.max(4, shorter - 2)) return true

  // A near-miss of the recogniser ("magnezium" for "magnesium"): same first
  // letter, 1 letter different from 6 letters on, 2 from 9 letters on.
  if (shorter < 6 || a.text[0] !== b.text[0]) return false
  return editDistance(a.text, b.text, shorter >= 9 ? 2 : 1) !== null
}

/** Levenshtein distance when at most `max`, otherwise null. */
function editDistance(a: string, b: string, max: number): number | null {
  if (Math.abs(a.length - b.length) > max) return null
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j += 1) {
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      current.push(value)
      rowMin = Math.min(rowMin, value)
    }
    if (rowMin > max) return null
    previous = current
  }
  return previous[b.length] <= max ? previous[b.length] : null
}

/** Whether the words of `phrase` appear at position i (none used for a time). */
function phraseAt(tokens: Token[], used: boolean[], i: number, phrase: Token[]): boolean {
  if (phrase.length === 0) return false
  return phrase.every((word, k) => {
    const token = tokens[i + k]
    return token !== undefined && !token.punctuation && !used[i + k] && wordsMatch(token, word)
  })
}

// ---------------------------------------------------------------------------
// Time words

interface TimeRange {
  start: Clock
  end: Clock
  /** Each end said with am/pm, or as a 24-hour time (13–23 or 0), so not to be guessed. */
  startSure: boolean
  endSure: boolean
  /** Token positions of the whole phrase ("from 4 to 5 pm"). */
  from: number
  to: number
}

interface TimeReading {
  when: VoiceWhen
  /** Tokens that belong to a time phrase (not read as habit values). */
  used: boolean[]
  /** Token ranges of time phrases after the first day or the first time. */
  extra: { from: number; to: number }[]
  /** Start–end times ("16:16 to 17:13"), each belonging to the part it is said in. */
  ranges: TimeRange[]
}

const RANGE_WORDS: Record<VoiceLanguage, { openers: string[]; connectors: string[][] }> = {
  en: { openers: ['from', 'between'], connectors: [['to'], ['until'], ['till'], ['and']] },
  fr: { openers: ['de', 'entre'], connectors: [['jusqu', 'a'], ['a'], ['et']] },
}

/**
 * One end of a time range: "16:16", "16 hours 16", "16h16", "4 pm",
 * "8 heures et demie", "noon"/"midi", or a bare hour ("4" in "4 to 5 pm").
 * explicit: written as a time (not a bare number).
 */
function readRangeEnd(
  tokens: Token[],
  j: number,
  words: LanguageWords,
): { hour: number; minute: number; suffix: 'am' | 'pm' | null; explicit: boolean; next: number } | null {
  const token = tokens[j]
  if (!token) return null
  if (token.text in words.clockWords) {
    return { hour: words.clockWords[token.text], minute: 0, suffix: null, explicit: true, next: j + 1 }
  }

  let hour: number
  let minute = 0
  let explicit = false
  let next = j + 1

  if (token.clock) {
    hour = token.clock.hour
    minute = token.clock.minute
    explicit = true
  } else if (token.number !== null && Number.isInteger(token.number)) {
    hour = token.number
    if (words.hourUnits.includes(tokens[next]?.text ?? '')) {
      explicit = true
      next += 1
      const after = tokens[next]
      if (after?.text === HALF) {
        minute = 30
        next += 1
      } else if (after && after.number !== null && Number.isInteger(after.number) && after.number < 60) {
        minute = after.number
        next += 1
        if (words.minuteUnits.includes(tokens[next]?.text ?? '')) next += 1
      }
    }
  } else {
    return null
  }

  let suffix: 'am' | 'pm' | null = null
  const after = tokens[next]?.text
  if (after === 'am' || after === 'pm') {
    suffix = after
    explicit = true
    next += 1
  }
  return { hour, minute, suffix, explicit, next }
}

function toClock(hour: number, minute: number, suffix: 'am' | 'pm' | null): Clock | null {
  let h = hour
  if (suffix) {
    if (h < 1 || h > 12) return null
    h = (h % 12) + (suffix === 'pm' ? 12 : 0)
  }
  if (h < 0 || h > 23 || minute < 0 || minute > 59) return null
  return { hour: h, minute }
}

/**
 * A start–end time at token i: "16:16 to 17:13", "from 4 to 5 pm",
 * "16 hours 16 to 17 hours 13", "de 16h16 à 17h13", "entre 8h et 9h".
 * At least one end must be written as a time, so "2 to 3" stays numbers.
 */
function readRangeAt(
  tokens: Token[],
  i: number,
  words: LanguageWords,
  language: VoiceLanguage,
  /** Sleep: "slept from 11 to 7" is a range even with two bare hours. */
  bareAfterOpener = false,
): TimeRange | null {
  const { openers, connectors } = RANGE_WORDS[language]
  let j = i
  const opened = openers.includes(tokens[j]?.text ?? '')
  if (opened) j += 1

  const first = readRangeEnd(tokens, j, words)
  if (!first) return null
  // Without "from"/"de"/"entre", the first end must be written as a time,
  // so that "café 2 à 20h" stays "2 coffees at 20:00".
  if (!opened && !first.explicit) return null
  const connector = connectors.find((c) => sequenceAt(tokens, first.next, c))
  if (!connector) return null
  const second = readRangeEnd(tokens, first.next + connector.length, words)
  if (!second || !(first.explicit || second.explicit || (opened && bareAfterOpener))) return null

  // "from 4 to 5 pm": the second end's am/pm also applies to a first end of 1–12 without one.
  const carried = first.suffix === null && first.hour >= 1 && first.hour <= 12 ? second.suffix : null
  const start = toClock(first.hour, first.minute, first.suffix ?? carried)
  const end = toClock(second.hour, second.minute, second.suffix)
  if (!start || !end) return null
  const sure = (hour: number, suffix: 'am' | 'pm' | null) => suffix !== null || hour === 0 || hour > 12
  return {
    start,
    end,
    startSure: sure(first.hour, first.suffix ?? carried),
    endSure: sure(second.hour, second.suffix),
    from: i,
    to: second.next - 1,
  }
}

/**
 * A time of day starting at token j: "8 pm", "8:30", "noon" (after "at"),
 * "at 14 hours 48", "half past 8 pm", "quarter to 9", "20 past 8",
 * "7 pm 15" (= 19:15, as the recogniser may write "7:00 p.m. 15"),
 * "20h30", "8 heures et demie", "9 heures moins le quart", "midi" (after
 * "à"/"vers"). Without "at", English needs am/pm; French always needs "à"
 * or "vers" (so that "1h30" stays a duration). trigger: the word before
 * ("at", "around", "à"...), or null.
 */
function readClockAt(
  tokens: Token[],
  j: number,
  words: LanguageWords,
  language: VoiceLanguage,
  trigger: string | null,
): { hour: number; minute: number; next: number } | null {
  const token = tokens[j]
  if (!token) return null
  const triggered = trigger !== null

  if (token.text in words.clockWords) {
    return triggered ? { hour: words.clockWords[token.text], minute: 0, next: j + 1 } : null
  }

  let hour: number
  let minute = 0
  /** Minutes before (-) or after (+) the hour ("quarter to 9"). */
  let offset = 0
  let next = j + 1

  // "half past 8", "quarter to 9", "20 past 8", "10 minutes to 9" (English).
  let hourAt: number | null = null
  const fixed = words.pastTo.find((p) => sequenceAt(tokens, j, p.words))
  if (fixed) {
    offset = fixed.minutes
    hourAt = j + fixed.words.length
  } else if (language === 'en' && token.number !== null && Number.isInteger(token.number) && token.number >= 1 && token.number <= 59) {
    let k = j + 1
    const withUnit = words.minuteUnits.includes(tokens[k]?.text ?? '')
    if (withUnit) k += 1
    const direction = tokens[k]?.text
    if (direction === 'past' || (withUnit && direction === 'to')) {
      offset = direction === 'past' ? token.number : -token.number
      hourAt = k + 1
    }
  }

  if (hourAt !== null) {
    const h = tokens[hourAt]
    // The recogniser may write the hour as "8:00".
    if (h?.clock && h.clock.minute === 0) hour = h.clock.hour
    else if (h && h.number !== null && Number.isInteger(h.number)) hour = h.number
    else return null
    next = hourAt + 1
  } else if (token.clock) {
    hour = token.clock.hour
    minute = token.clock.minute
  } else if (token.number !== null && Number.isInteger(token.number)) {
    hour = token.number
    const unit = words.hourUnits.includes(tokens[next]?.text ?? '')
    if (language === 'en') {
      // "30 minutes", "around 2 hours": durations, not times of day.
      if (words.minuteUnits.includes(tokens[next]?.text ?? '')) return null
      if (unit && trigger !== 'at') return null
    }
    if (language === 'fr' || unit) {
      if (!unit) return null
      next += 1
      const after = tokens[next]
      if (after?.text === HALF) {
        minute = 30
        next += 1
      } else if (after?.text === QUARTER_PAST) {
        minute = 15
        next += 1
      } else if (after?.text === QUARTER_TO) {
        offset = -15
        next += 1
      } else if (after && after.number !== null && Number.isInteger(after.number) && after.number < 60) {
        minute = after.number
        next += 1
        if (words.minuteUnits.includes(tokens[next]?.text ?? '')) next += 1
      }
    }
  } else {
    return null
  }

  if (language === 'en') {
    const suffix = tokens[next]?.text
    if (suffix === 'am' || suffix === 'pm') {
      if (hour < 1 || hour > 12) return null
      hour = (hour % 12) + (suffix === 'pm' ? 12 : 0)
      next += 1
      // "7 pm 15": the minutes said after am/pm (not "7 pm 15 minutes of ...").
      const after = tokens[next]
      const unitAfter = tokens[next + 1]?.text ?? ''
      if (
        minute === 0 && offset === 0 && hourAt === null &&
        after && after.number !== null && Number.isInteger(after.number) && after.number >= 10 && after.number <= 59 &&
        !words.hourUnits.includes(unitAfter) && !words.minuteUnits.includes(unitAfter) && unitAfter !== HALF
      ) {
        minute = after.number
        next += 1
      }
    } else if (!triggered) {
      return null
    }
    if (sequenceAt(tokens, next, ['o', 'clock'])) next += 2
  } else if (!triggered) {
    return null
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  if (offset !== 0) {
    const total = (((hour * 60 + minute + offset) % (24 * 60)) + 24 * 60) % (24 * 60)
    return { hour: Math.floor(total / 60), minute: total % 60, next }
  }
  return { hour, minute, next }
}

/**
 * "30 minutes ago", "2 hours ago", "an hour and a half ago", "half an hour
 * ago", "il y a 20 minutes", "il y a une heure et demie": the minutes
 * before now, and the token positions of the phrase.
 */
function readAgoAt(tokens: Token[], i: number, words: LanguageWords): { minutes: number; to: number } | null {
  const { words: agoWords, position } = words.ago
  let j = i
  if (position === 'before') {
    if (!sequenceAt(tokens, i, agoWords)) return null
    j += agoWords.length
  }

  let minutes: number | null = null
  const t = tokens[j]
  if (!t) return null
  if (t.text === HALF_HOUR) {
    minutes = 30
    j += 1
  } else {
    const amount = t.number ?? (words.oneArticles.includes(t.text) && words.hourUnits.includes(tokens[j + 1]?.text ?? '') ? 1 : null)
    if (amount === null || amount <= 0) return null
    if (words.hourUnits.includes(tokens[j + 1]?.text ?? '')) {
      minutes = amount * 60
      j += 2
      const after = tokens[j]
      if (after?.text === HALF) {
        minutes += 30
        j += 1
      } else if (after && after.number !== null && Number.isInteger(after.number) && after.number < 60) {
        minutes += after.number
        j += 1
        if (words.minuteUnits.includes(tokens[j]?.text ?? '')) j += 1
      }
    } else if (words.minuteUnits.includes(tokens[j + 1]?.text ?? '')) {
      minutes = amount
      j += 2
    } else {
      return null
    }
  }

  if (position === 'after') {
    if (!sequenceAt(tokens, j, agoWords)) return null
    j += agoWords.length
  }
  return { minutes: Math.round(minutes), to: j - 1 }
}

// ---------------------------------------------------------------------------
// Sleep ("went to bed at 11 pm", "woke up at 7", "slept from 23:15 to 6:40")

/** A time said for sleep; sure: with am/pm or as a 24-hour time, so not guessed. */
interface SleepClock extends Clock {
  sure: boolean
}

/** Sleep words and the time said with them (token positions). */
interface SleepPiece {
  from: number
  /** Last token of the sleep words. */
  wordsTo: number
  /** Last token of the time. */
  to: number
  bed: SleepClock | null
  wake: SleepClock | null
}

/**
 * The time right after sleep words: "at 11 pm", "around 7", "6:40",
 * "à 23h", "à 7". A bare hour counts here ("woke up at 7", "levé à 7").
 */
function readSleepClockAt(tokens: Token[], j: number, words: LanguageWords, language: VoiceLanguage): (SleepClock & { next: number }) | null {
  let k = j
  let trigger: string | null = null
  if (words.clockTriggers.includes(tokens[k]?.text ?? '')) {
    trigger = tokens[k].text
    k += 1
  }
  if (language === 'en' && ['around', 'about'].includes(tokens[k]?.text ?? '')) k += 1

  const clock = readClockAt(tokens, k, words, language, trigger ?? words.clockTriggers[0])
  if (clock) {
    let saidAmPm = false
    for (let m = k; m < clock.next; m += 1) {
      if (['am', 'pm'].includes(tokens[m].text) || tokens[m].text in words.clockWords) saidAmPm = true
    }
    return { hour: clock.hour, minute: clock.minute, sure: saidAmPm || clock.hour === 0 || clock.hour > 12, next: clock.next }
  }

  // French "levé à 7" (no "h").
  const t = tokens[k]
  const unitAfter = tokens[k + 1]?.text ?? ''
  if (
    t && t.number !== null && Number.isInteger(t.number) && t.number >= 0 && t.number <= 23 &&
    !words.hourUnits.includes(unitAfter) && !words.minuteUnits.includes(unitAfter)
  ) {
    return { hour: t.number, minute: 0, sure: t.number === 0 || t.number > 12, next: k + 1 }
  }
  return null
}

/**
 * Sleep words followed by a time. Words without a time are not sleep
 * ("I slept well" stays words). own: the user's own sleep words.
 */
function readSleepPieces(
  tokens: Token[],
  words: LanguageWords,
  language: VoiceLanguage,
  own: { bed: string[][]; wake: string[][] },
): SleepPiece[] {
  const phrases = [
    ...[...words.sleep.bed, ...own.bed].map((p) => ({ words: p, kind: 'bed' as const })),
    ...[...words.sleep.wake, ...own.wake].map((p) => ({ words: p, kind: 'wake' as const })),
    ...words.sleep.range.map((p) => ({ words: p, kind: 'range' as const })),
  ].sort((a, b) => b.words.length - a.words.length)

  const pieces: SleepPiece[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    for (const phrase of phrases.filter((p) => sequenceAt(tokens, i, p.words))) {
      const after = i + phrase.words.length
      const wordsTo = after - 1
      if (phrase.kind === 'range') {
        const range = readRangeAt(tokens, after, words, language, true)
        if (!range) continue
        pieces.push({
          from: i,
          wordsTo,
          to: range.to,
          bed: { ...range.start, sure: range.startSure },
          wake: { ...range.end, sure: range.endSure },
        })
        i = range.to
        break
      }
      const clock = readSleepClockAt(tokens, after, words, language)
      if (!clock) continue
      const time: SleepClock = { hour: clock.hour, minute: clock.minute, sure: clock.sure }
      pieces.push({ from: i, wordsTo, to: clock.next - 1, bed: phrase.kind === 'bed' ? time : null, wake: phrase.kind === 'wake' ? time : null })
      i = clock.next - 1
      break
    }
  }
  return pieces
}

const DAY_MINUTES = 24 * 60

/**
 * Times said without am/pm ("bed at 11, up at 7") are read as the most
 * plausible night: of the 12-hour readings, the one lasting 3 to 14 hours
 * closest to 8 hours (then the bedtime nearest 23:00 and wake time
 * nearest 7:00). Alone, a bedtime is read closest to 23:00 and a
 * wake time closest to 7:00. The check screen shows the result.
 */
function guessNight(bed: SleepClock | null, wake: SleepClock | null): { bed: Clock | null; wake: Clock | null } {
  const readings = (c: SleepClock): Clock[] =>
    c.sure || c.hour > 12 ? [c] : [c, { hour: (c.hour % 12) + (c.hour === 12 ? 0 : 12), minute: c.minute }]
  const minutes = (c: Clock) => c.hour * 60 + c.minute
  const circular = (a: number, b: number) => Math.min(Math.abs(a - b), DAY_MINUTES - Math.abs(a - b))
  const plain = (c: Clock | null): Clock | null => (c ? { hour: c.hour, minute: c.minute } : null)

  if (bed && wake) {
    let best: { bed: Clock; wake: Clock; score: number } | null = null
    for (const b of readings(bed)) {
      for (const w of readings(wake)) {
        const length = (minutes(w) - minutes(b) + DAY_MINUTES) % DAY_MINUTES
        if (length < 3 * 60 || length > 14 * 60) continue
        // Equal lengths ("11 to 7": 11:00–19:00 or 23:00–07:00): the usual night wins.
        const score = Math.abs(length - 8 * 60) * DAY_MINUTES + circular(minutes(b), 23 * 60) + circular(minutes(w), 7 * 60)
        if (!best || score < best.score) best = { bed: b, wake: w, score }
      }
    }
    return best ? { bed: plain(best.bed), wake: plain(best.wake) } : { bed: plain(bed), wake: plain(wake) }
  }
  const closest = (c: SleepClock, target: number) =>
    readings(c).reduce((a, b) => (circular(minutes(b), target) < circular(minutes(a), target) ? b : a))
  return {
    bed: bed ? plain(closest(bed, 23 * 60)) : null,
    wake: wake ? plain(closest(wake, 7 * 60)) : null,
  }
}

function readTimeWords(
  tokens: Token[],
  words: LanguageWords,
  language: VoiceLanguage,
  /** Tokens already read as sleep times. */
  taken: boolean[],
): TimeReading {
  const used = [...taken]
  const free = (from: number, to: number) => {
    for (let k = from; k <= to; k += 1) if (taken[k]) return false
    return true
  }
  const days: { offset: number; from: number; to: number }[] = []
  /** Times of day, and "30 minutes ago" (minutesAgo set). */
  const clocks: { hour: number; minute: number; minutesAgo?: number; from: number; to: number }[] = []
  const ranges: TimeRange[] = []

  for (let i = 0; i < tokens.length; i += 1) {
    if (taken[i]) continue
    // Ranges first, so that "à 17h13" in "de 16h16 à 17h13" is not read as the entries' time.
    const range = readRangeAt(tokens, i, words, language)
    if (range && free(range.from, range.to)) {
      ranges.push(range)
      i = range.to
      continue
    }

    const ago = readAgoAt(tokens, i, words)
    if (ago && free(i, ago.to)) {
      clocks.push({ hour: 0, minute: 0, minutesAgo: ago.minutes, from: i, to: ago.to })
      i = ago.to
      continue
    }

    const day = words.days.find((d) => sequenceAt(tokens, i, d.words))
    if (day) {
      const last = i + day.words.length - 1
      days.push({ offset: day.offset, from: i, to: last })
      i = last
      continue
    }

    const trigger = words.clockTriggers.includes(tokens[i].text) ? tokens[i].text : null
    let start = trigger !== null ? i + 1 : i
    // "at around 8"
    if (trigger !== null && language === 'en' && ['around', 'about'].includes(tokens[start]?.text ?? '')) start += 1

    const clock = readClockAt(tokens, start, words, language, trigger)
    if (clock && free(i, clock.next - 1)) {
      clocks.push({ hour: clock.hour, minute: clock.minute, from: i, to: clock.next - 1 })
      i = clock.next - 1
    }
  }

  for (const span of [...days, ...clocks, ...ranges]) {
    for (let k = span.from; k <= span.to; k += 1) used[k] = true
  }

  const firstTime = clocks[0]
  if (firstTime?.minutesAgo !== undefined) {
    // "30 minutes ago" already says the day: any day said is one time too many.
    return {
      when: { dayOffset: 0, clock: null, minutesAgo: firstTime.minutesAgo },
      used,
      extra: [...days, ...clocks.slice(1)].sort((a, b) => a.from - b.from),
      ranges,
    }
  }
  return {
    when: {
      dayOffset: days[0]?.offset ?? 0,
      clock: firstTime ? { hour: firstTime.hour, minute: firstTime.minute } : null,
    },
    used,
    extra: [...days.slice(1), ...clocks.slice(1)].sort((a, b) => a.from - b.from),
    ranges,
  }
}

// ---------------------------------------------------------------------------
// Parsing

interface Mention {
  start: number
  length: number
  habits: Habit[]
  /** Sleep words instead of a habit name (habits is then empty). */
  sleep?: SleepPiece
}

interface Part {
  /** Words of the part, without those of time phrases and the reason. */
  tokens: number[]
  mention: Mention | null
  /** Start–end times said in this part. */
  ranges: TimeRange[]
  /** The reason said for this habit ("because …"), or null. */
  comment: string | null
}

/** Adds the reason to what will become a check-screen row. */
function withComment(item: VoiceItem, comment: string | null): VoiceItem {
  if (!comment) return item
  if (item.kind === 'proposal' || item.kind === 'sleep') return { ...item, comment }
  if (item.problem === 'missingValue' || item.problem === 'unclearValue') return { ...item, comment }
  return item
}

/**
 * Habit names matching the words at position i once spaces are ignored
 * (1 to 4 words, letters only): "mag ne sium" = "Magnesium",
 * "studytime" = "Study time". Same tolerance as wordsMatch (plurals,
 * stems), applied to the joined words.
 */
function joinedMatches(
  tokens: Token[],
  used: boolean[],
  i: number,
  candidates: { habit: Habit; name: Token[] }[],
): { habit: Habit; length: number }[] {
  const matches: { habit: Habit; length: number }[] = []
  for (const candidate of candidates) {
    const name = candidate.name.map((t) => t.text).join('')
    if (candidate.name.some((t) => t.number !== null) || name.length < 4) continue
    let joined = ''
    for (let m = 1; m <= 4; m += 1) {
      const token = tokens[i + m - 1]
      if (!token || token.punctuation || token.number !== null || token.clock || used[i + m - 1] || token.text.startsWith('+')) break
      joined += token.text
      if (joined.length > name.length + 2) break
      const asToken = (text: string): Token => ({ text, number: null, clock: null, punctuation: false, start: 0, end: 0 })
      if (joined.length >= name.length - 2 && wordsMatch(asToken(joined), asToken(name))) {
        matches.push({ habit: candidate.habit, length: m })
        break
      }
    }
  }
  return matches
}

/**
 * Reads a transcript and proposes entries for the given habits.
 * Archived and deleted habits are ignored. aliases: other names of a
 * habit, by habit id ("espresso" for "Coffee"), matched like its name.
 */
export function parseVoiceLog(
  transcript: string,
  habits: readonly Habit[],
  language: VoiceLanguage,
  aliases: Readonly<Record<string, readonly string[]>> = {},
): VoiceParseResult {
  const words = WORDS[language]
  const tokens = tokenise(transcript, language)
  const ownWords = (key: string) =>
    (aliases[key] ?? []).map((name) => tokenise(name, language).filter((t) => !t.punctuation).map((t) => t.text)).filter((p) => p.length > 0)
  const sleepPieces = readSleepPieces(tokens, words, language, { bed: ownWords(SLEEP_BED_ALIAS_KEY), wake: ownWords(SLEEP_WAKE_ALIAS_KEY) })
  // The sleep times are not the entries' time.
  const sleepTimes = tokens.map(() => false)
  for (const piece of sleepPieces) for (let k = piece.wordsTo + 1; k <= piece.to; k += 1) sleepTimes[k] = true
  const time = readTimeWords(tokens, words, language, sleepTimes)
  const used = time.used
  const quote = (from: number, to: number) => transcript.slice(tokens[from].start, tokens[to].end).trim()

  const timeProblems: VoiceProblem[] = time.extra.map((span) => ({
    kind: 'problem',
    problem: 'severalTimes',
    heard: quote(span.from, span.to),
  }))

  // 1. Habit names, longest first.
  const candidates = habits
    .filter((h) => !h.archived && h.deletedAt === null)
    .flatMap((habit) =>
      [habit.name, ...(aliases[habit.id] ?? [])].map((name) => ({
        habit,
        name: tokenise(name, language).filter((t) => !t.punctuation),
      })),
    )
    .filter((c) => c.name.length > 0)
    .sort((a, b) => b.name.length - a.name.length)

  const mentionAt = new Map<number, Mention>()
  const inMention = tokens.map(() => false)
  const sleepAt = new Map(sleepPieces.map((piece) => [piece.from, piece]))
  for (let i = 0; i < tokens.length; i += 1) {
    const piece = sleepAt.get(i)
    if (piece) {
      const length = piece.wordsTo - piece.from + 1
      mentionAt.set(i, { start: i, length, habits: [], sleep: piece })
      for (let k = i; k < i + length; k += 1) inMention[k] = true
      i = piece.to
      continue
    }
    let matches = candidates
      .filter((c) => phraseAt(tokens, used, i, c.name))
      .map((c) => ({ habit: c.habit, length: c.name.length }))
    // The recogniser may cut a word up or join words ("mag ne sium",
    // "studytime"): compare the words without their spaces.
    if (matches.length === 0) matches = joinedMatches(tokens, used, i, candidates)
    if (matches.length === 0) continue
    const length = Math.max(...matches.map((m) => m.length))
    // A habit matched by its name and an alias of the same length counts once.
    const habitsFound = new Map(matches.filter((m) => m.length === length).map((m) => [m.habit.id, m.habit]))
    const mention: Mention = { start: i, length, habits: [...habitsFound.values()] }
    mentionAt.set(i, mention)
    for (let k = i; k < i + length; k += 1) inMention[k] = true
    i += length - 1
  }

  // 2. Cut into parts at separators and before each further habit name.
  const isSeparator = (i: number): boolean => {
    const t = tokens[i]
    // "and" inside "between 8 and 9" belongs to the time range.
    if (inMention[i] || used[i]) return false
    if (t.punctuation) return true
    if (!words.separators.includes(t.text)) return false
    // "1 hour and 30 minutes" stays together.
    const before = tokens[i - 1]
    const after = tokens[i + 1]
    const unitAfter = tokens[i + 2]
    if (
      before && words.hourUnits.includes(before.text) &&
      after?.number !== null && after?.number !== undefined &&
      unitAfter && words.minuteUnits.includes(unitAfter.text)
    ) return false
    return true
  }

  // Reasons: from "because" / "parce que" up to the next habit name.
  const reasonAt = new Map<number, { end: number; comment: string }>()
  for (let i = 0; i < tokens.length; i += 1) {
    if (used[i] || inMention[i]) continue
    const keyword = words.reasons.find((r) => sequenceAt(tokens, i, r))
    if (!keyword) continue
    let end = i + keyword.length - 1
    while (end + 1 < tokens.length && !mentionAt.has(end + 1)) end += 1
    const comment = transcript
      .slice(tokens[i + keyword.length - 1].end, tokens[end].end)
      .replace(/^[\s:,.;!?'’-]+/, '')
      .replace(/[\s,.;!?-]+$/, '')
      .trim()
    reasonAt.set(i, { end, comment })
    i = end
  }

  const rangeAt = new Map(time.ranges.map((range) => [range.from, range]))
  const parts: Part[] = []
  let current: Part = { tokens: [], mention: null, ranges: [], comment: null }
  const close = () => {
    if (current.tokens.length > 0 || current.ranges.length > 0) parts.push(current)
    current = { tokens: [], mention: null, ranges: [], comment: null }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const reason = reasonAt.get(i)
    if (reason) {
      // The reason belongs to the habit of the current part, or of the part
      // just before ("coffee 2, because …"). Without a habit, its words stay
      // in the part and are shown as not understood.
      const previous = parts[parts.length - 1]
      const target = current.mention
        ? current
        : current.tokens.length === 0 && current.ranges.length === 0 && previous?.mention
          ? previous
          : null
      if (target) {
        if (reason.comment) target.comment = reason.comment
        i = reason.end
        continue
      }
    }
    if (isSeparator(i)) {
      close()
      continue
    }
    const mention = mentionAt.get(i)
    if (mention && current.mention) close()
    if (mention) current.mention = mention
    const range = rangeAt.get(i)
    if (range) current.ranges.push(range)
    if (!used[i]) current.tokens.push(i)
  }
  close()

  // "mood happy and calm": a part that only names options of the label
  // habit just before (with filler words) belongs to it.
  for (let p = 1; p < parts.length; p += 1) {
    const previous = parts[p - 1]
    const part = parts[p]
    const habit = previous.mention?.habits.length === 1 ? previous.mention.habits[0] : null
    if (!habit || habit.type !== 'label' || part.mention || part.ranges.length > 0) continue
    const options = labelOptionsAt(habit, part.tokens, tokens, language)
    const covered = (i: number) => options.some((o) => i >= o.from && i <= o.to)
    if (options.length === 0 || !part.tokens.every((i) => covered(i) || words.fillers.includes(tokens[i].text))) continue
    previous.tokens.push(...part.tokens)
    previous.comment ??= part.comment
    parts.splice(p, 1)
    p -= 1
  }

  // 3. Read each part. A text habit takes the following parts that name no habit.
  const items: VoiceItem[] = []
  for (let p = 0; p < parts.length; p += 1) {
    const part = parts[p]
    // What was heard: the part's words and any time range said in it.
    const first = Math.min(...part.tokens, ...part.ranges.map((r) => r.from))
    let last = Math.max(...part.tokens, ...part.ranges.map((r) => r.to))
    const mention = part.mention

    if (mention && mention.habits.length === 1 && mention.habits[0].type === 'text') {
      while (p + 1 < parts.length && parts[p + 1].mention === null) {
        p += 1
        last = Math.max(...parts[p].tokens, ...parts[p].ranges.map((r) => r.to))
      }
      const nameEnd = tokens[mention.start + mention.length - 1].end
      const value = transcript.slice(nameEnd, tokens[last].end).replace(/^[\s:,.;!?-]+/, '').trim()
      const habitId = mention.habits[0].id
      const heard = quote(first, last)
      items.push(
        withComment(
          value.length > 0
            ? { kind: 'proposal', habitId, habitType: 'text', value, heard }
            : { kind: 'problem', problem: 'missingValue', habitId, heard },
          part.comment,
        ),
      )
      continue
    }

    const heard = quote(first, last)

    if (mention?.sleep) {
      // The time is outside the part's words (it is a time phrase): quote up to it.
      const sleep: VoiceSleep = { kind: 'sleep', bed: mention.sleep.bed, wake: mention.sleep.wake, heard: quote(first, Math.max(last, mention.sleep.to)) }
      items.push(withComment(sleep, part.comment))
      continue
    }

    if (!mention) {
      const meaningful =
        part.ranges.length > 0 ||
        part.tokens.some((i) => tokens[i].number !== null || !words.fillers.includes(tokens[i].text))
      if (meaningful) items.push({ kind: 'problem', problem: 'notUnderstood', heard })
      continue
    }

    if (mention.habits.length > 1) {
      items.push({ kind: 'problem', problem: 'severalHabits', habitIds: mention.habits.map((h) => h.id), heard })
      continue
    }

    const habit = mention.habits[0]
    const others = part.tokens.filter((i) => i < mention.start || i >= mention.start + mention.length)
    items.push(
      ...readValue(habit, mention, others, part.ranges, tokens, language, heard).map((item) => withComment(item, part.comment)),
    )
    // A start–end time only means something for a stopwatch habit: never dropped silently.
    if (habit.type !== 'stopwatch') {
      for (const range of part.ranges) {
        items.push({ kind: 'problem', problem: 'notUnderstood', heard: quote(range.from, range.to) })
      }
    }
  }

  return { items: [...pairNights(items), ...timeProblems], when: time.when }
}

/**
 * A bedtime followed by a wake time make one night ("went to bed at 11,
 * woke up at 7"); then times without am/pm are guessed (guessNight).
 */
function pairNights(items: VoiceItem[]): VoiceItem[] {
  const result: VoiceItem[] = []
  for (const item of items) {
    const previous = result[result.length - 1]
    if (item.kind === 'sleep' && previous?.kind === 'sleep' && previous.bed && !previous.wake && item.wake && !item.bed) {
      const comments = [previous.comment, item.comment].filter((c): c is string => Boolean(c))
      result[result.length - 1] = {
        kind: 'sleep',
        bed: previous.bed,
        wake: item.wake,
        heard: `${previous.heard}, ${item.heard}`,
        ...(comments.length > 0 ? { comment: comments.join('; ') } : {}),
      }
    } else {
      result.push(item)
    }
  }
  return result.map((item) => (item.kind === 'sleep' ? { ...item, ...guessNight(item.bed as SleepClock | null, item.wake as SleepClock | null) } : item))
}

function readValue(
  habit: Habit,
  mention: Mention,
  others: number[],
  ranges: TimeRange[],
  tokens: Token[],
  language: VoiceLanguage,
  heard: string,
): VoiceItem[] {
  const words = WORDS[language]
  const habitId = habit.id
  const missing: VoiceItem[] = [{ kind: 'problem', problem: 'missingValue', habitId, heard }]
  const unclear: VoiceItem[] = [{ kind: 'problem', problem: 'unclearValue', habitId, heard }]
  const other = others.map((i) => tokens[i])

  switch (habit.type) {
    case 'number': {
      const values: number[] = []
      other.forEach((t, k) => {
        if (t.number === null) return
        values.push(other[k + 1]?.text === HALF ? t.number + 0.5 : t.number)
      })
      if (values.length === 0) {
        const before = tokens[mention.start - 1]
        if (before && others.includes(mention.start - 1) && words.oneArticles.includes(before.text)) {
          return [{ kind: 'proposal', habitId, habitType: 'number', value: 1, heard }]
        }
        return missing
      }
      if (values.length > 1) return unclear
      return [{ kind: 'proposal', habitId, habitType: 'number', value: values[0], heard }]
    }

    case 'checkbox': {
      const negative = other.some((t) => words.negations.includes(t.text))
      return [{ kind: 'proposal', habitId, habitType: 'checkbox', value: !negative, heard }]
    }

    case 'label': {
      // Several options: one entry each, in the order said (like logging several labels from the card).
      const options = [...new Set(labelOptionsAt(habit, others, tokens, language).map((f) => f.option))]
      if (options.length === 0) return missing
      return options.map((value) => ({ kind: 'proposal', habitId, habitType: 'label', value, heard }))
    }

    case 'stopwatch': {
      const durations = readDurations(other, words)
      if (ranges.length === 1 && durations.length === 0) {
        const { start, end } = ranges[0]
        const minutes = (end.hour * 60 + end.minute - (start.hour * 60 + start.minute) + 24 * 60) % (24 * 60)
        if (minutes === 0) return unclear
        return [{
          kind: 'proposal',
          habitId,
          habitType: 'stopwatch',
          durationMs: minutes * MINUTE_MS,
          range: { start, end },
          heard,
        }]
      }
      if (ranges.length > 0) return unclear
      if (durations.length === 1 && durations[0] > 0) {
        return [{ kind: 'proposal', habitId, habitType: 'stopwatch', durationMs: durations[0], range: null, heard }]
      }
      if (durations.length > 1 || other.some((t) => t.number !== null)) return unclear
      if (other.some((t) => words.startStop.includes(t.text))) {
        return [{ kind: 'problem', problem: 'stopwatchStartStop', habitId, heard }]
      }
      return missing
    }

    case 'text':
      // Handled by the caller (text takes the following parts).
      return missing
  }
}

/**
 * The options of a label habit said among the given tokens, in the order
 * said. A longer option ("very good") wins over one inside it ("good").
 */
function labelOptionsAt(
  habit: Habit,
  positions: number[],
  tokens: Token[],
  language: VoiceLanguage,
): { option: string; from: number; to: number }[] {
  if (habit.type !== 'label') return []
  const found: { option: string; from: number; to: number }[] = []
  const used = tokens.map(() => true)
  for (const i of positions) used[i] = false
  for (const option of habit.labelOptions) {
    const phrase = tokenise(option, language).filter((t) => !t.punctuation)
    for (const i of positions) {
      if (phraseAt(tokens, used, i, phrase)) found.push({ option, from: i, to: i + phrase.length - 1 })
    }
  }
  return found
    .filter((f) => !found.some((g) => g !== f && g.from <= f.from && g.to >= f.to && g.to - g.from > f.to - f.from))
    .sort((a, b) => a.from - b.from)
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/**
 * Durations said in a part: "30 minutes", "1 hour 30", "1h30",
 * "an hour and a half", "half an hour", "une heure et demie".
 */
function readDurations(other: Token[], words: LanguageWords): number[] {
  const durations: number[] = []
  const isHour = (t: Token | undefined) => t !== undefined && words.hourUnits.includes(t.text)
  const isMinute = (t: Token | undefined) => t !== undefined && words.minuteUnits.includes(t.text)

  for (let k = 0; k < other.length; k += 1) {
    const t = other[k]

    if (t.text === HALF_HOUR) {
      durations.push(30 * MINUTE_MS)
      continue
    }

    // "an hour" (English article instead of a number)
    const hours = t.number ?? (words.oneArticles.includes(t.text) && isHour(other[k + 1]) ? 1 : null)
    if (hours === null) continue

    if (isHour(other[k + 1])) {
      let ms = hours * HOUR_MS
      k += 1
      if (other[k + 1]?.text === HALF) {
        ms += 30 * MINUTE_MS
        k += 1
      } else {
        // "1 hour and 30 minutes": the "and" was kept in this part.
        const skipAnd = words.separators.includes(other[k + 1]?.text ?? '') ? 1 : 0
        const minutes = other[k + 1 + skipAnd]
        if (minutes?.number !== null && minutes?.number !== undefined && Number.isInteger(minutes.number) && minutes.number < 60) {
          ms += minutes.number * MINUTE_MS
          k += 1 + skipAnd
          if (isMinute(other[k + 1])) k += 1
        }
      }
      durations.push(Math.round(ms))
    } else if (isMinute(other[k + 1])) {
      durations.push(Math.round(hours * MINUTE_MS))
      k += 1
    }
  }

  return durations
}

// ---------------------------------------------------------------------------
// Time of the entries

/**
 * The wall-clock date and time of the entries ("YYYY-MM-DDTHH:mm" in the
 * given timezone), or null when no day or time was said (= now).
 *
 * - "yesterday" without a time: yesterday at the current clock time.
 * - "at 8 pm" without a day: today at 20:00, even if that is later than
 *   now (the check screen shows the time).
 * Conversion to UTC (and daylight-saving checks) happens when saving,
 * with localDateTimeToUtc, like the manual logging form.
 */
export function voiceLocalDateTime(when: VoiceWhen, now: Date, timezone: string): string | null {
  if (when.minutesAgo !== undefined) {
    // Elapsed time: subtracted from the UTC instant, then shown as local time.
    return utcToLocalDateTime(new Date(now.getTime() - when.minutesAgo * 60_000).toISOString(), timezone).slice(0, 16)
  }
  if (when.dayOffset === 0 && when.clock === null) return null

  const local = utcToLocalDateTime(now.toISOString(), timezone)
  const [year, month, day] = local.slice(0, 10).split('-').map(Number)
  const shifted = new Date(Date.UTC(year, month - 1, day + when.dayOffset))
  const date = shifted.toISOString().slice(0, 10)
  const pad = (n: number) => String(n).padStart(2, '0')
  const clock = when.clock ? `${pad(when.clock.hour)}:${pad(when.clock.minute)}` : local.slice(11, 16)
  return `${date}T${clock}`
}
