import { describe, expect, it } from 'vitest'

import type { Entry, Habit } from '../database/types'
import { locationSamples } from '../location/testLocation'
import { screenTimeSample } from '../screenTime/testScreenTime'
import { processSleep } from '../sleep/engine/processSleep'

import { buildMeasures, labelMeasureId } from './measures'

const T = '2026-11-01T00:00:00.000Z'
const base = { color: '#2563eb', archived: false, sortOrder: 0, syncStatus: 'pending', revision: 1, syncedRevision: null, createdAt: T, updatedAt: T, deletedAt: null } as const

const water = { ...base, id: 'water', name: 'Water', type: 'number', unit: 'ml', dailyAggregation: 'sum', target: null } as unknown as Habit
const gym = { ...base, id: 'gym', name: 'Gym', type: 'checkbox' } as unknown as Habit
const mood = { ...base, id: 'mood', name: 'Mood', type: 'label', labelOptions: ['Good'] } as unknown as Habit

const entry = (habitId: string, habitType: string, value: unknown, day: number): Entry => ({
  id: `${habitId}-${day}`, habitId, habitType, occurredStart: `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`, occurredEnd: null,
  timezone: 'Europe/Paris', value, comment: null, source: 'manual', externalId: null, ...base,
}) as unknown as Entry

function data(changes: Record<string, unknown> = {}) {
  return {
    habits: [water, gym, mood],
    entries: [entry('water', 'number', 500, 9), entry('water', 'number', 250, 9), entry('gym', 'checkbox', true, 9)],
    sleep: processSleep([]),
    screenTime: [screenTimeSample('st', '2026-11-09')],
    location: locationSamples(),
    placeNames: {},
    displayTimezone: 'event' as const,
    emptyDayRules: {},
    ...changes,
  }
}

describe('buildMeasures', () => {
  it('gives each label of a label habit its own measure: times chosen per day, missing on days without the habit', () => {
    const feelings = { ...base, id: 'feel', name: 'Feeling', type: 'label', labelOptions: ['Calm', 'Stressed', 'Tired'] } as unknown as Habit
    const entries = [
      entry('feel', 'label', 'Calm', 3),
      entry('feel', 'label', 'Stressed', 4),
      { ...entry('feel', 'label', 'Stressed', 4), id: 'feel-4b', occurredStart: '2026-11-04T18:00:00.000Z' },
      entry('feel', 'label', 'Old label', 6), // no longer in the options
      // No entry of Feeling on the 5th: missing, not 0.
    ]
    const measures = buildMeasures(data({ habits: [feelings], entries })).filter((m) => m.id.startsWith('label:'))
    expect(measures.map((m) => m.label)).toEqual([
      'Feeling: Calm (times a day)', 'Feeling: Stressed (times a day)', 'Feeling: Tired (times a day)', 'Feeling: Old label (times a day)',
    ])
    expect(measures.map((m) => [m.group, m.kind, m.unit, m.per])).toEqual(Array(4).fill(['Habits', 'number', null, 'day']))
    const daily = (label: string) => measures.find((m) => m.id === labelMeasureId('feel', label))?.daily
    expect(daily('Calm')).toEqual([{ date: '2026-11-03', value: 1 }, { date: '2026-11-04', value: 0 }, { date: '2026-11-06', value: 0 }])
    expect(daily('Stressed')).toEqual([{ date: '2026-11-03', value: 0 }, { date: '2026-11-04', value: 2 }, { date: '2026-11-06', value: 0 }])
    expect(daily('Tired')).toEqual([{ date: '2026-11-03', value: 0 }, { date: '2026-11-04', value: 0 }, { date: '2026-11-06', value: 0 }])
    expect(daily('Old label')).toEqual([{ date: '2026-11-03', value: 0 }, { date: '2026-11-04', value: 0 }, { date: '2026-11-06', value: 1 }])
  })

  it('label measure ids accept any text and fit what formulas accept', () => {
    const id = labelMeasureId('3f2a-uuid', 'Très fatigué·e / l’après-midi')
    expect(id.startsWith('label:3f2a-uuid:')).toBe(true)
    expect(id).toMatch(/^[A-Za-z0-9:_\-.,@ ]{1,300}$/)
    expect(labelMeasureId('h', 'a')).not.toBe(labelMeasureId('h', 'b'))
    expect(labelMeasureId('h', 'Calm')).toBe(labelMeasureId('h', 'Calm'))
  })

  it('lists sleep, habits (each label of a label habit, no text habits), screen time and location', () => {
    const measures = buildMeasures(data())
    expect(measures.map((m) => [m.id, m.group, m.kind, m.per])).toEqual([
      ['sleep:duration', 'Sleep', 'duration', 'night'],
      ['sleep:timeInBed', 'Sleep', 'duration', 'night'],
      ['sleep:bedtime', 'Sleep', 'clock', 'night'],
      ['sleep:wakeTime', 'Sleep', 'clock', 'night'],
      ['habit:water', 'Habits', 'number', 'day'],
      ['habit:gym', 'Habits', 'binary', 'day'],
      ['label:mood:R29vZA', 'Habits', 'number', 'day'], // "Good" in base64url; no entry yet
      ['screenTime', 'Screen time', 'duration', 'day'],
      ['location:distance', 'Location', 'number', 'day'],
      ['location:active', 'Location', 'duration', 'day'],
      ['location:places', 'Location', 'number', 'day'],
      // The test location data has a Home visit.
      ['location:away:home', 'Location', 'duration', 'day'],
      ['location:in:home', 'Location', 'duration', 'day'],
    ])
    // Same daily values as the Dashboard: water is the day's total.
    expect(measures.find((m) => m.id === 'habit:water')?.daily).toEqual([{ date: '2026-11-09', value: 750 }])
    expect(measures.find((m) => m.id === 'habit:water')?.unit).toBe('ml')
  })

  it('adds "time in" for home, named places and places visited on 3+ days, telling unnamed ones apart', () => {
    const [visit] = locationSamples()
    const day = (n: number, key: string, type = 'UNKNOWN') => ({
      ...visit,
      id: `v-${key}-${n}`,
      dedupeKey: `k-${key}-${n}`,
      startUtc: `2026-11-0${n}T08:00:00.000Z`,
      endUtc: `2026-11-0${n}T10:00:00.000Z`,
      metadata: { ...visit.metadata, placeId: key, semanticType: type },
    })
    const location = [day(1, 'HOME_ID', 'HOME'), day(1, 'GYM'), day(2, 'GYM'), day(3, 'GYM'), day(4, 'RARE'), day(5, 'NAMED')]
    const labels = buildMeasures(data({ location, placeNames: { NAMED: 'Parents' } })).filter((m) => m.id.startsWith('location:in:')).map((m) => m.label)
    expect(labels).toEqual(['Time in Place (3 days, 6 h)', 'Time in Home', 'Time in Parents'])
  })

  it('leaves out screen time and location when there is none', () => {
    const ids = buildMeasures(data({ screenTime: [], location: [] })).map((m) => m.id)
    expect(ids.some((m) => m.startsWith('location') || m === 'screenTime')).toBe(false)
  })

  it('adds formulas last (group "My formulas"), skipping ones whose measures no longer exist', () => {
    const formulas = [
      { id: 'f_double001', name: 'Double water', unit: 'ml', display: 'number' as const, expression: '{habit:water} * 2' },
      { id: 'f_broken001', name: 'Broken', unit: null, display: 'number' as const, expression: '{habit:deleted} + 1' },
    ]
    const measures = buildMeasures(data({ formulas }))
    const last = measures.at(-1)!
    expect([last.id, last.label, last.group, last.kind, last.unit]).toEqual(['formula:f_double001', 'Double water', 'My formulas', 'number', 'ml'])
    expect(last.daily).toEqual([{ date: '2026-11-09', value: 1500 }])
    // The measures it is made from (the all-relations ranking leaves those pairs out).
    expect(last.uses).toEqual(['habit:water'])
    expect(measures.some((m) => m.id === 'formula:f_broken001')).toBe(false)
  })
})
