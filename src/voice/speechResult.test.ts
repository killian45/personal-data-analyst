import { describe, expect, it } from 'vitest'

import { MAX_TRANSCRIPT_LENGTH, MAX_SPEECH_HINTS, readSpeechResult, readSpeechStatus, speechErrorCode, speechHints } from './speechResult'
import { testHabit, testHabitWithOptions } from './testHabits'

describe('readSpeechStatus', () => {
  it('reads a valid status', () => {
    expect(readSpeechStatus({ onDevice: true, language: 'installed' })).toEqual({ onDevice: true, language: 'installed' })
    expect(readSpeechStatus({ onDevice: true, language: 'downloadable' })).toEqual({ onDevice: true, language: 'downloadable' })
  })

  it('treats anything unexpected as not available', () => {
    expect(readSpeechStatus(null)).toEqual({ onDevice: false, language: 'unknown' })
    expect(readSpeechStatus({ onDevice: 'yes', language: 'installed' })).toEqual({ onDevice: false, language: 'installed' })
    expect(readSpeechStatus({ onDevice: true, language: 'maybe' })).toEqual({ onDevice: true, language: 'unknown' })
  })
})

describe('readSpeechResult', () => {
  it('trims the text and keeps text alternatives only', () => {
    expect(readSpeechResult({ text: ' coffee 2 ', alternatives: ['coffee 2', ' coffee to ', 3, '', null] })).toEqual({
      text: 'coffee 2',
      alternatives: ['coffee 2', 'coffee to'],
    })
  })

  it('accepts a missing alternatives list', () => {
    expect(readSpeechResult({ text: 'coffee 2' })).toEqual({ text: 'coffee 2', alternatives: [] })
  })

  it('refuses no text, empty text or another shape', () => {
    expect(() => readSpeechResult(undefined)).toThrow()
    expect(() => readSpeechResult({ text: '   ' })).toThrow()
    expect(() => readSpeechResult({ text: 42 })).toThrow()
  })

  it('cuts an unreasonably long text', () => {
    expect(readSpeechResult({ text: 'a'.repeat(MAX_TRANSCRIPT_LENGTH + 10) }).text).toHaveLength(MAX_TRANSCRIPT_LENGTH)
  })
})

describe('speechErrorCode', () => {
  it('reads known codes and falls back to "failed"', () => {
    expect(speechErrorCode({ code: 'languageUnavailable', message: 'x' })).toBe('languageUnavailable')
    expect(speechErrorCode({ code: 'cancelled' })).toBe('cancelled')
    expect(speechErrorCode({ code: 'somethingNew' })).toBe('failed')
    expect(speechErrorCode(new Error('boom'))).toBe('failed')
    expect(speechErrorCode(null)).toBe('failed')
  })
})

describe('speechHints', () => {
  it('lists habit names and label options once, active habits only', () => {
    const habits = [
      testHabit('a', 'Coffee', 'number'),
      testHabitWithOptions('b', 'Feeling', ['calm', 'Coffee', ' tired ']),
      testHabit('c', 'Old habit', 'checkbox', { archived: true }),
      testHabit('d', 'Gone', 'checkbox', { deletedAt: '2026-01-02T00:00:00.000Z' }),
    ]
    expect(speechHints(habits)).toEqual(['Coffee', 'Feeling', 'calm', 'tired'])
  })

  it('keeps at most the limit', () => {
    const habits = Array.from({ length: MAX_SPEECH_HINTS + 20 }, (_, i) => testHabit(`h${i}`, `Habit ${i}`, 'checkbox'))
    expect(speechHints(habits)).toHaveLength(MAX_SPEECH_HINTS)
  })
})
