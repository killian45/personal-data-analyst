/**
 * The language spoken for voice logging (user decision 2026-11-29): by
 * default the app's language, or another one chosen on the voice panel
 * (e.g. speaking French while the app is in English). Kept in this
 * device's localStorage like the app language: not synced, not in
 * backups.
 */

import { getLanguage, LANGUAGES, type Language } from '../i18n'
import type { VoiceLanguage } from './parseVoiceLog'

export const VOICE_LANGUAGE_STORAGE_KEY = 'pda.voiceLanguage'

function isVoiceLanguage(value: unknown): value is VoiceLanguage {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

/** The language chosen for speaking, or null to follow the app's language. */
export function savedVoiceLanguage(): VoiceLanguage | null {
  try {
    const value = globalThis.localStorage?.getItem(VOICE_LANGUAGE_STORAGE_KEY)
    return isVoiceLanguage(value) ? value : null
  } catch {
    return null
  }
}

export function saveVoiceLanguage(language: VoiceLanguage | null): void {
  try {
    if (language === null) globalThis.localStorage?.removeItem(VOICE_LANGUAGE_STORAGE_KEY)
    else globalThis.localStorage?.setItem(VOICE_LANGUAGE_STORAGE_KEY, language)
  } catch (caught) {
    console.error('Could not save the speech language:', caught)
  }
}

/** The language to listen and read in. */
export function voiceLanguage(): VoiceLanguage {
  const language: Language = getLanguage()
  return savedVoiceLanguage() ?? language
}
