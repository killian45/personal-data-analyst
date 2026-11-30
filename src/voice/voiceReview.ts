/**
 * Voice logging, step 3 (docs/VOICE_LOGGING_PLAN.md): the check screen's
 * logic. Pure functions, no interface or database access.
 *
 * - startReview: what was heard → editable rows (one per habit named) and
 *   notes (what cannot become a row: words not understood, start/stop...).
 *   A habit named without a clear value still gets a row, left empty for
 *   the user to fill in.
 * - buildVoiceEntries: the confirmed rows → createEntries inputs. Nothing
 *   is saved unless every row is valid (createEntries is all or nothing).
 */

import { messages } from '../i18n'
import type { CreateEntryInput } from '../database/entries'
import type { EntryValue, Habit } from '../database/types'
import { parseNumberInput } from '../logging/buildEntryInput'
import { cleanComment } from '../logging/commentTemplate'
import { parseTime24, splitLocalDateTime } from '../logging/dateTimeInput'
import { localDateTimeToUtc, utcToLocalDateTime } from '../time/time'
import type { ManualSleepInput } from '../database/sleepSessions'
import { buildSleepInput } from '../sleep/buildSleepInput'
import { parseVoiceLog, voiceLocalDateTime, type Clock, type VoiceLanguage, type VoiceProblem, type VoiceSleep } from './parseVoiceLog'
import type { VoiceAliases } from './voiceAliases'

export interface ReviewRow {
  key: string
  habit: Habit
  /**
   * The value as edited on the check screen. number/text: typed text;
   * checkbox: "true" or "false"; label: the option ("" = none chosen);
   * stopwatch: the duration in minutes (unused when range is set).
   */
  raw: string
  /**
   * Stopwatch session said as start and end times ("HH:mm", editable), or
   * null. The date is the check screen's date; an end earlier than the
   * start is on the next day.
   */
  range: { start: string; end: string } | null
  /** The entry's comment (the reason said after "because"), editable; "" for none. */
  comment: string
  /** Why the row needs attention, or null. */
  flag: 'missingValue' | 'unclearValue' | null
  heard: string
}

/**
 * A night said by voice, as the "Log sleep" form's fields (dd/mm/yyyy
 * dates, HH:mm times; a time not said is "" for the user to fill in).
 */
export interface SleepRow {
  key: string
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  comment: string
  heard: string
}

/** Problems that are shown as notes rather than rows. */
export type ReviewNote = Extract<
  VoiceProblem,
  { problem: 'notUnderstood' | 'severalHabits' | 'stopwatchStartStop' | 'severalTimes' }
>

export interface VoiceReview {
  transcript: string
  rows: ReviewRow[]
  sleep: SleepRow[]
  notes: ReviewNote[]
  /** "YYYY-MM-DDTHH:mm" in the entry timezone, or null for "now". */
  localDateTime: string | null
  /** A time was said ("at 8 pm", "30 minutes ago"): stopwatch sessions start then (otherwise they end then). */
  startsAtTime: boolean
}

function clockText(clock: Clock): string {
  return `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`
}

function minutesText(durationMs: number): string {
  return String(Math.round((durationMs / 60_000) * 100) / 100)
}

export function startReview(
  transcript: string,
  habits: readonly Habit[],
  language: VoiceLanguage,
  now: Date,
  timezone: string,
  aliases: VoiceAliases = {},
): VoiceReview {
  const result = parseVoiceLog(transcript, habits, language, aliases)
  const byId = new Map(habits.map((habit) => [habit.id, habit]))
  const rows: ReviewRow[] = []
  const sleep: SleepRow[] = []
  const notes: ReviewNote[] = []

  result.items.forEach((item, index) => {
    const key = `row-${index}`
    if (item.kind === 'sleep') {
      sleep.push(sleepRow(key, item, result.when.dayOffset, now, timezone))
      return
    }
    if (item.kind === 'proposal') {
      const habit = byId.get(item.habitId)
      if (!habit) return
      if (item.habitType === 'stopwatch') {
        const range = item.range ? { start: clockText(item.range.start), end: clockText(item.range.end) } : null
        rows.push({ key, habit, raw: minutesText(item.durationMs), range, comment: item.comment ?? '', flag: null, heard: item.heard })
      } else {
        rows.push({ key, habit, raw: String(item.value), range: null, comment: item.comment ?? '', flag: null, heard: item.heard })
      }
      return
    }
    if (item.problem === 'missingValue' || item.problem === 'unclearValue') {
      const habit = byId.get(item.habitId)
      if (habit) rows.push({ key, habit, raw: '', range: null, comment: item.comment ?? '', flag: item.problem, heard: item.heard })
      return
    }
    notes.push(item)
  })

  return {
    transcript,
    rows,
    sleep,
    notes,
    localDateTime: voiceLocalDateTime(result.when, now, timezone),
    startsAtTime: result.when.clock !== null || result.when.minutesAgo !== undefined,
  }
}

/**
 * The dates of a night said by voice (local dates in the timezone):
 * - The night ends at the most recent wake time that is not in the future
 *   (today, or yesterday if that time has not come yet); "yesterday" moves
 *   it back one day.
 * - A bedtime later on the clock than the wake time is the evening before.
 * - Bedtime only: the most recent such time; the wake date is then the
 *   next day for a bedtime from 12:00, the same day before 12:00.
 * - Wake time only: the bedtime date is the day before.
 */
function sleepRow(key: string, item: VoiceSleep, dayOffset: number, now: Date, timezone: string): SleepRow {
  const local = utcToLocalDateTime(now.toISOString(), timezone)
  const today = local.slice(0, 10)
  const nowClock = local.slice(11, 16)
  const day = (clock: string) => shiftDate(today, dayOffset + (dayOffset === 0 && clock > nowClock ? -1 : 0))
  const field = (date: string, clock: string) => splitLocalDateTime(`${date}T${clock}`)

  const bed = item.bed ? clockText(item.bed) : null
  const wake = item.wake ? clockText(item.wake) : null
  let startDate: string
  let endDate: string
  if (wake) {
    endDate = day(wake)
    startDate = bed && bed < wake ? endDate : shiftDate(endDate, -1)
  } else {
    startDate = day(bed ?? '00:00')
    endDate = bed && bed >= '12:00' ? shiftDate(startDate, 1) : startDate
  }
  const start = field(startDate, bed ?? '00:00')
  const end = field(endDate, wake ?? '00:00')
  return {
    key,
    startDate: start.date,
    startTime: bed ? start.time : '',
    endDate: end.date,
    endTime: wake ? end.time : '',
    comment: item.comment ?? '',
    heard: item.heard,
  }
}

export type BuiltVoiceSleep =
  | { ok: true; inputs: ManualSleepInput[]; ambiguousTime: boolean }
  | { ok: false; rowErrors: Record<string, string> }

/** The nights as createManualSleepSession inputs, with the "Log sleep" form's checks. */
export function buildVoiceSleep(rows: readonly SleepRow[], timezone: string): BuiltVoiceSleep {
  const rowErrors: Record<string, string> = {}
  const inputs: ManualSleepInput[] = []
  let ambiguousTime = false
  for (const row of rows) {
    try {
      const built = buildSleepInput({ ...row, timezone })
      inputs.push(built.input)
      ambiguousTime ||= built.ambiguousTime
    } catch (caught) {
      rowErrors[row.key] = caught instanceof Error ? caught.message : String(caught)
    }
  }
  return Object.keys(rowErrors).length > 0 ? { ok: false, rowErrors } : { ok: true, inputs, ambiguousTime }
}

export interface VoiceTiming {
  /** null: now. */
  localDateTime: string | null
  startsAtTime: boolean
}

export type BuiltVoiceEntries =
  | { ok: true; inputs: CreateEntryInput[]; ambiguousTime: boolean }
  | { ok: false; rowErrors: Record<string, string>; error: string | null }

function rowValue(row: ReviewRow): EntryValue | { durationMs: number } {
  const t = messages()
  const habit = row.habit
  switch (habit.type) {
    case 'number':
      return parseNumberInput(row.raw)
    case 'checkbox':
      if (row.raw !== 'true' && row.raw !== 'false') throw new Error(t.inputText.chooseDone)
      return row.raw === 'true'
    case 'label':
      if (!habit.labelOptions.includes(row.raw)) throw new Error(t.inputText.chooseOption)
      return row.raw
    case 'text': {
      const text = row.raw.trim()
      if (text.length === 0) throw new Error(t.inputText.enterText)
      return text
    }
    case 'stopwatch': {
      const minutes = parseNumberInput(row.raw)
      if (!(minutes > 0)) throw new Error(t.voice.durationPositive)
      return { durationMs: Math.round(minutes * 60_000) }
    }
  }
}

/** The UTC instant of the entries ("now" when no time is set). Throws for a time that does not exist. */
function rowComment(row: ReviewRow): string | null {
  const comment = cleanComment(row.comment)
  return comment.length > 0 ? comment : null
}

function occurredUtc(timing: VoiceTiming, timezone: string, now: Date): { utc: string; ambiguous: boolean } {
  if (timing.localDateTime === null) return { utc: now.toISOString(), ambiguous: false }
  return localDateTimeToUtc(timing.localDateTime, timezone)
}

export function buildVoiceEntries(
  rows: readonly ReviewRow[],
  timing: VoiceTiming,
  timezone: string,
  now: Date,
): BuiltVoiceEntries {
  if (rows.length === 0) return { ok: false, rowErrors: {}, error: messages().dbText.nothingToSave }

  let occurred: { utc: string; ambiguous: boolean }
  try {
    occurred = occurredUtc(timing, timezone, now)
  } catch (caught) {
    return { ok: false, rowErrors: {}, error: caught instanceof Error ? caught.message : String(caught) }
  }

  const rowErrors: Record<string, string> = {}
  const inputs: CreateEntryInput[] = []

  let ambiguousTime = occurred.ambiguous
  for (const row of rows) {
    if (row.habit.type === 'stopwatch' && row.range) {
      try {
        const session = rangeSession(row.range, timing, timezone, now)
        ambiguousTime ||= session.ambiguous
        inputs.push({
          habitId: row.habit.id,
          value: null,
          occurredStart: session.start,
          occurredEnd: session.end,
          timezone,
          comment: rowComment(row),
        })
      } catch (caught) {
        rowErrors[row.key] = caught instanceof Error ? caught.message : String(caught)
      }
      continue
    }

    let value: EntryValue | { durationMs: number }
    try {
      value = rowValue(row)
    } catch (caught) {
      rowErrors[row.key] = caught instanceof Error ? caught.message : String(caught)
      continue
    }

    if (typeof value === 'object' && value !== null && 'durationMs' in value) {
      // Elapsed time between UTC instants (correct across clock changes).
      const at = Date.parse(occurred.utc)
      const startsAt = timing.startsAtTime && timing.localDateTime !== null
      const start = startsAt ? at : at - value.durationMs
      const end = startsAt ? at + value.durationMs : at
      inputs.push({
        habitId: row.habit.id,
        value: null,
        occurredStart: new Date(start).toISOString(),
        occurredEnd: new Date(end).toISOString(),
        timezone,
        comment: rowComment(row),
      })
    } else {
      inputs.push({ habitId: row.habit.id, value, occurredStart: occurred.utc, timezone, comment: rowComment(row) })
    }
  }

  if (Object.keys(rowErrors).length > 0) return { ok: false, rowErrors, error: null }
  return { ok: true, inputs, ambiguousTime }
}

function shiftDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/**
 * A session said as start and end times, on the check screen's date
 * (today when "now"). An end earlier than the start is on the next day
 * ("23:30 to 00:15"). Each end is converted to UTC on its own, so the
 * duration is the real elapsed time even across a clock change.
 */
function rangeSession(
  range: { start: string; end: string },
  timing: VoiceTiming,
  timezone: string,
  now: Date,
): { start: string; end: string; ambiguous: boolean } {
  const t = messages()
  const start = parseTime24(range.start)
  const end = parseTime24(range.end)
  if (start === null || end === null) throw new Error(t.inputText.invalidDateTime)
  if (start === end) throw new Error(t.voice.durationPositive)

  const date = (timing.localDateTime ?? utcToLocalDateTime(now.toISOString(), timezone)).slice(0, 10)
  const endDate = end < start ? shiftDate(date, 1) : date
  const startUtc = localDateTimeToUtc(`${date}T${start}`, timezone)
  const endUtc = localDateTimeToUtc(`${endDate}T${end}`, timezone)
  return { start: startUtc.utc, end: endUtc.utc, ambiguous: startUtc.ambiguous || endUtc.ambiguous }
}

/** Whether the chosen time is later than now (shown as a warning, not refused, like manual logging). */
export function isLaterThanNow(timing: VoiceTiming, timezone: string, now: Date): boolean {
  if (timing.localDateTime === null) return false
  try {
    return Date.parse(localDateTimeToUtc(timing.localDateTime, timezone).utc) > now.getTime()
  } catch {
    return false
  }
}
