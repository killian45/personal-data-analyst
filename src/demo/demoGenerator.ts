import { lastFullQuarter, quarterOf } from '../review/reviewPeriod'
import { addDays } from '../stats/subjects'
import { localDateTimeToUtc } from '../time/time'

/**
 * Made-up demo data (Phase 4, spec "Starter habits and demo data",
 * 2026-12-04). Pure and deterministic: the same `today` and timezone give
 * exactly the same data, so tests can check it and every demo looks alike.
 *
 * From the start of the quarter before the last full quarter until
 * yesterday (about 6 to 9 months: the review sheet then shows a quarter and
 * its comparison; user decision 2026-12-04), about 15 % of days missing for
 * each habit (and
 * 10 % of nights), with mild links so the Dashboard and the Analysis have
 * something to show: more sleep and exercise go with a better mood. From
 * the last full quarter on, two more glasses of water a day, so the review
 * sheet that the demo opens on shows a "shift above your usual level"
 * (batch 2026-12-07; it uses no extra random numbers, so every other
 * value is unchanged). All
 * times are local times in `timezone` chosen away from 02:00–03:00, so a
 * clock change never makes one impossible.
 */

/** First day of the demo data: the start of the quarter before the last full quarter. */
export function demoFirstDay(today: string): string {
  return quarterOf(addDays(lastFullQuarter(today).start, -1)).start
}

export type DemoHabitKey = 'mood' | 'water' | 'exercise' | 'meditated'

export interface DemoEntry {
  habit: DemoHabitKey
  /** Number, true/false, or null for a stopwatch session (start–end). */
  value: number | boolean | null
  occurredStart: string
  occurredEnd: string | null
}

export interface DemoNight {
  startUtc: string
  endUtc: string
}

export interface DemoData {
  entries: DemoEntry[]
  nights: DemoNight[]
}

/** Small seeded random generator (mulberry32): the same numbers every time. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function at(date: string, minutesAfterMidnight: number, timezone: string): string {
  const day = addDays(date, Math.floor(minutesAfterMidnight / 1440))
  const minutes = ((minutesAfterMidnight % 1440) + 1440) % 1440
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0')
  const mm = String(minutes % 60).padStart(2, '0')
  return localDateTimeToUtc(`${day}T${hh}:${mm}`, timezone).utc
}

export function generateDemoData(today: string, timezone: string): DemoData {
  const next = random(20261204)
  const moreWaterFrom = lastFullQuarter(today).start
  const entries: DemoEntry[] = []
  const nights: DemoNight[] = []
  for (let date = demoFirstDay(today); date < today; date = addDays(date, 1)) {

    // The night starting the evening before this day: bed 22:30–00:45, 6 h–8 h 30.
    let sleepHours: number | null = null
    if (next() >= 0.1) {
      const bed = 22 * 60 + 30 + Math.round(next() * 135)
      sleepHours = 6 + Math.round(next() * 10) / 4
      const evening = addDays(date, -1)
      nights.push({ startUtc: at(evening, bed, timezone), endUtc: at(evening, bed + Math.round(sleepHours * 60), timezone) })
    }

    // Exercise on about half of the days, 20–60 min at 18:00.
    const exercised = next() < 0.5
    if (exercised) {
      const minutes = 20 + Math.round(next() * 8) * 5
      entries.push({ habit: 'exercise', value: null, occurredStart: at(date, 18 * 60, timezone), occurredEnd: at(date, 18 * 60 + minutes, timezone) })
    }

    // Meditated at 07:30: done, not done, or nothing logged (15 %).
    const meditation = next()
    if (meditation >= 0.15) entries.push({ habit: 'meditated', value: meditation >= 0.4, occurredStart: at(date, 7 * 60 + 30, timezone), occurredEnd: null })

    // Water: 3 to 6 glasses of 250 or 500 ml between 09:00 and 18:00.
    if (next() >= 0.15) {
      const glasses = 3 + Math.floor(next() * 4) + (date >= moreWaterFrom ? 2 : 0)
      for (let glass = 0; glass < glasses; glass++) {
        entries.push({ habit: 'water', value: next() < 0.6 ? 250 : 500, occurredStart: at(date, 9 * 60 + glass * 100, timezone), occurredEnd: null })
      }
    }

    // Mood 1–5 at 21:00: better after exercise and a longer night.
    if (next() >= 0.15) {
      const raw = 3 + (exercised ? 0.6 : 0) + (sleepHours === null ? 0 : (sleepHours - 7) * 0.5) + (next() - 0.5) * 1.6
      entries.push({ habit: 'mood', value: Math.min(5, Math.max(1, Math.round(raw))), occurredStart: at(date, 21 * 60, timezone), occurredEnd: null })
    }
  }

  return { entries, nights }
}
