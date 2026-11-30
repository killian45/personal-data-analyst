/**
 * Checks what the Android speech plugin returns (voice logging step 2,
 * docs/VOICE_LOGGING_PLAN.md). Pure functions, tested without a phone.
 */

import type { Habit } from '../database/types'
import type { VoiceLanguage } from './parseVoiceLog'

/** Language tags given to Android's recogniser. */
export const SPEECH_LANGUAGE_TAGS: Record<VoiceLanguage, string> = { en: 'en-US', fr: 'fr-FR' }

/** Longest transcript accepted (a recording of several minutes is far shorter). */
export const MAX_TRANSCRIPT_LENGTH = 2000

export type SpeechLanguageState = 'installed' | 'downloading' | 'downloadable' | 'unsupported' | 'unknown'

export interface SpeechStatus {
  /** Whether the phone has an on-device recogniser (Android 12+). */
  onDevice: boolean
  language: SpeechLanguageState
}

export interface SpeechResult {
  text: string
  alternatives: string[]
}

export type SpeechErrorCode =
  | 'permission'
  | 'onDeviceUnavailable'
  | 'languageUnavailable'
  | 'languageNotSupported'
  | 'noSpeech'
  | 'noMatch'
  | 'audio'
  | 'busy'
  | 'cancelled'
  | 'failed'
  /** Reading aloud (SpeechOutput): no voice for the language is installed on the phone. */
  | 'noOfflineVoice'
  /** Reading aloud: no text-to-speech on the phone. */
  | 'unavailable'

const LANGUAGE_STATES: readonly SpeechLanguageState[] = ['installed', 'downloading', 'downloadable', 'unsupported', 'unknown']
const ERROR_CODES: readonly SpeechErrorCode[] = [
  'permission', 'onDeviceUnavailable', 'languageUnavailable', 'languageNotSupported',
  'noSpeech', 'noMatch', 'audio', 'busy', 'cancelled', 'failed', 'noOfflineVoice', 'unavailable',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Anything unexpected counts as "not available" (never as available). */
export function readSpeechStatus(value: unknown): SpeechStatus {
  if (!isRecord(value)) return { onDevice: false, language: 'unknown' }
  const language = LANGUAGE_STATES.find((state) => state === value.language) ?? 'unknown'
  return { onDevice: value.onDevice === true, language }
}

/** Throws when the plugin returned no usable text (the caller shows an error). */
export function readSpeechResult(value: unknown): SpeechResult {
  if (!isRecord(value) || typeof value.text !== 'string') {
    throw new Error('Unexpected answer from speech recognition.')
  }
  const text = value.text.trim()
  if (text.length === 0) throw new Error('Unexpected answer from speech recognition.')
  const alternatives = Array.isArray(value.alternatives)
    ? value.alternatives.filter((a): a is string => typeof a === 'string').map((a) => a.trim()).filter((a) => a.length > 0)
    : []
  return {
    text: text.slice(0, MAX_TRANSCRIPT_LENGTH),
    alternatives: alternatives.map((a) => a.slice(0, MAX_TRANSCRIPT_LENGTH)),
  }
}

/** The error code of a rejected plugin call ("failed" when unknown). */
export function speechErrorCode(error: unknown): SpeechErrorCode {
  const code = isRecord(error) ? error.code : undefined
  return ERROR_CODES.find((c) => c === code) ?? 'failed'
}

/** Most words given to the recogniser as hints (the Android plugin applies the same limits). */
export const MAX_SPEECH_HINTS = 100
export const MAX_SPEECH_HINT_LENGTH = 100

/**
 * Words the recogniser should favour: the names, other names (aliases)
 * and label options of the active habits, without duplicates (Android 13+ may use them; they stay
 * on the phone like the speech itself).
 */
export function speechHints(habits: readonly Habit[], aliases: Readonly<Record<string, readonly string[]>> = {}): string[] {
  const hints = new Map<string, string>()
  for (const habit of habits) {
    if (habit.archived || habit.deletedAt !== null) continue
    for (const word of [habit.name, ...(aliases[habit.id] ?? []), ...(habit.labelOptions ?? [])]) {
      const hint = word.trim()
      if (hint.length > 0 && hint.length <= MAX_SPEECH_HINT_LENGTH && !hints.has(hint.toLowerCase())) {
        hints.set(hint.toLowerCase(), hint)
      }
    }
  }
  return [...hints.values()].slice(0, MAX_SPEECH_HINTS)
}
