/**
 * Hands-free voice logging (user request 2026-11-30: log "without having
 * to look at the screen, or the least possible"):
 * - a recording can end with "that's all" / "c'est tout" instead of a tap;
 * - the check screen is read aloud (voiceRecap.ts) and answered by voice:
 *   save, again, repeat or cancel.
 * Pure functions plus a per-device switch (on by default).
 */

import type { VoiceLanguage } from './parseVoiceLog'

export const HANDS_FREE_STORAGE_KEY = 'pda.voiceHandsFree'

/** On unless turned off on this device. */
export function handsFreeOn(): boolean {
  try {
    return globalThis.localStorage?.getItem(HANDS_FREE_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function saveHandsFree(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(HANDS_FREE_STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // Not kept: the switch works until the app restarts.
  }
}

function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
}

/** Phrases that end a recording when said last (compared without accents or apostrophes). */
const STOP_PHRASES: Record<VoiceLanguage, string[][]> = {
  en: [['that', 's', 'all'], ['that', 'is', 'all'], ['i', 'm', 'done'], ['i', 'am', 'done']],
  fr: [['c', 'est', 'tout'], ['j', 'ai', 'fini'], ['j', 'ai', 'termine']],
}

/** The number of words of the stop phrase the text ends with, or 0. */
function stopPhraseLength(text: string, language: VoiceLanguage): number {
  const list = words(text)
  for (const phrase of STOP_PHRASES[language]) {
    if (list.length >= phrase.length && phrase.every((w, k) => list[list.length - phrase.length + k] === w)) {
      return phrase.length
    }
  }
  return 0
}

/** Whether the text heard so far ends with "that's all" (then the recording stops). */
export function endsWithStopPhrase(text: string, language: VoiceLanguage): boolean {
  return stopPhraseLength(text, language) > 0
}

/** The transcript without the final "that's all" (and the punctuation before it). */
export function withoutStopPhrase(text: string, language: VoiceLanguage): string {
  let remaining = stopPhraseLength(text, language)
  if (remaining === 0) return text
  // Remove that many words from the end of the original text.
  let end = text.length
  const wordPattern = /[\p{L}\p{N}]+/gu
  const positions = [...text.matchAll(wordPattern)].map((m) => ({ start: m.index, text: m[0] }))
  for (let k = positions.length - 1; k >= 0 && remaining > 0; k -= 1) {
    end = positions[k].start
    // "that's" is two words for the comparison ("that", "s").
    remaining -= words(positions[k].text).length
  }
  return text.slice(0, end).replace(/[\s,.;:!?'’-]+$/u, '').trim()
}

export type VoiceAnswer = 'save' | 'again' | 'repeat' | 'cancel'

const ANSWERS: Record<VoiceLanguage, Record<VoiceAnswer, string[][]>> = {
  en: {
    cancel: [['cancel'], ['stop'], ['forget', 'it'], ['never', 'mind'], ['nevermind']],
    again: [['again'], ['record', 'again'], ['redo'], ['restart'], ['retry'], ['start', 'over'], ['no']],
    repeat: [['repeat'], ['read', 'again'], ['say', 'again'], ['pardon'], ['what']],
    save: [['save'], ['yes'], ['yeah'], ['yep'], ['ok'], ['okay'], ['confirm'], ['correct'], ['validate'], ['right']],
  },
  fr: {
    cancel: [['annuler'], ['annule'], ['stop'], ['arrete'], ['laisse', 'tomber']],
    again: [['recommencer'], ['recommence'], ['encore'], ['refaire'], ['non']],
    repeat: [['repete'], ['repeter'], ['relis'], ['relire'], ['pardon'], ['quoi']],
    save: [['enregistrer'], ['enregistre'], ['oui'], ['ok'], ['okay'], ['valider'], ['valide'], ['d', 'accord'], ['confirme'], ['confirmer']],
  },
}

/**
 * What a short spoken answer asks for, or null when it is not clear.
 * Safest first: "no, cancel" cancels; "yes, again" records again;
 * "read again" repeats the check.
 */
export function readVoiceAnswer(text: string, language: VoiceLanguage): VoiceAnswer | null {
  const list = words(text)
  const has = (phrase: string[]) =>
    list.some((_, i) => phrase.every((w, k) => list[i + k] === w))
  // "repeat" before "again": "read again" asks to hear the check again.
  for (const answer of ['cancel', 'repeat', 'again', 'save'] as const) {
    if (ANSWERS[language][answer].some(has)) return answer
  }
  return null
}
