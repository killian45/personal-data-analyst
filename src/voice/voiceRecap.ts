/**
 * The check screen read aloud (hands-free voice logging, handsFree.ts):
 * each line's habit, type, value and comment, the night, the time, and
 * what was not understood, then the question. Pure function: the text
 * follows what the screen shows at that moment (edits included).
 */

import { messages, messagesFor, type Messages } from '../i18n'
import type { VoiceLanguage } from './parseVoiceLog'
import type { ReviewNote, ReviewRow, SleepRow } from './voiceReview'

type VoiceTexts = Messages['voice']

/** A note of the check screen as text ("Not understood: …"). */
export function noteText(note: ReviewNote, t: VoiceTexts = messages().voice): string {
  switch (note.problem) {
    case 'notUnderstood':
      return t.notUnderstood(note.heard)
    case 'severalHabits':
      return t.severalHabits(note.heard)
    case 'stopwatchStartStop':
      return t.stopwatchStartStop(note.heard)
    case 'severalTimes':
      return t.severalTimes(note.heard)
  }
}

/** "07:00" → "7:00" (English), "7 h" / "7 h 15" (French), as voices read them best. */
export function spokenClock(hhmm: string, language: VoiceLanguage): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match) return hhmm
  const hour = Number(match[1])
  if (language === 'fr') return match[2] === '00' ? `${hour} h` : `${hour} h ${match[2]}`
  return `${hour}:${match[2]}`
}

function rowValue(row: ReviewRow, t: VoiceTexts['handsFree'], language: VoiceLanguage): string {
  if (row.flag === 'missingValue' && row.raw.trim() === '') return t.noValue
  if (row.flag === 'unclearValue' && row.raw.trim() === '') return t.unclear
  if (row.raw.trim() === '' && !(row.habit.type === 'stopwatch' && row.range)) return t.noValue
  switch (row.habit.type) {
    case 'number':
      return row.habit.unit ? `${row.raw} ${row.habit.unit}` : row.raw
    case 'checkbox':
      return row.raw === 'false' ? t.notDone : t.done
    case 'stopwatch':
      return row.range
        ? t.range(spokenClock(row.range.start, language), spokenClock(row.range.end, language))
        : t.minutes(row.raw)
    default:
      return row.raw
  }
}

export interface RecapInput {
  rows: readonly ReviewRow[]
  sleep: readonly SleepRow[]
  notes: readonly ReviewNote[]
  /** "YYYY-MM-DDTHH:mm" of the entries, or null for now. */
  localDateTime: string | null
  /** Today's local date, "YYYY-MM-DD". */
  today: string
}

function shiftDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

function dayText(isoDate: string, today: string, t: VoiceTexts['handsFree'], language: VoiceLanguage): string {
  if (isoDate === today) return t.today
  if (isoDate === shiftDate(today, -1)) return t.yesterday
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    Date.UTC(year, month - 1, day),
  )
}

/** The whole recap, ending with the question. In the speech language. */
export function spokenRecap(input: RecapInput, language: VoiceLanguage): string {
  const voice = messagesFor(language).voice
  const t = voice.handsFree
  const parts: string[] = []
  const count = input.rows.length + input.sleep.length

  parts.push(count === 0 ? t.nothing : t.intro(count))
  for (const row of input.rows) {
    parts.push(t.item(row.habit.name, t.types[row.habit.type], rowValue(row, t, language)))
    if (row.comment.trim() !== '') parts.push(t.comment(row.comment.trim()))
  }
  for (const night of input.sleep) {
    const bed = night.startTime.trim() ? spokenClock(night.startTime, language) : t.notSaid
    const wake = night.endTime.trim() ? spokenClock(night.endTime, language) : t.notSaid
    parts.push(t.sleep(bed, wake))
    if (night.comment.trim() !== '') parts.push(t.comment(night.comment.trim()))
  }
  if (input.rows.length > 0) {
    parts.push(
      input.localDateTime === null
        ? t.timeNow
        : t.timeAt(dayText(input.localDateTime.slice(0, 10), input.today, t, language), spokenClock(input.localDateTime.slice(11, 16), language)),
    )
  }
  for (const note of input.notes) parts.push(noteText(note, voice))
  parts.push(t.question)
  return parts.join(' ')
}
