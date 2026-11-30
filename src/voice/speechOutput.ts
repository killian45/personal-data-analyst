/**
 * Thin wrapper around this app's own Android plugin "SpeechOutput"
 * (android/app/src/main/java/com/personaldataanalyst/app/SpeechOutputPlugin.java):
 * reads a text aloud with a voice installed on the phone (never an online
 * voice), for the hands-free check screen of voice logging.
 */

import { registerPlugin } from '@capacitor/core'

import type { VoiceLanguage } from './parseVoiceLog'
import { SPEECH_LANGUAGE_TAGS } from './speechResult'

interface SpeechOutputPluginApi {
  speak(options: { text: string; language: string }): Promise<{ completed?: unknown }>
  stop(): Promise<void>
}

const SpeechOutput = registerPlugin<SpeechOutputPluginApi>('SpeechOutput')

/**
 * Reads the text aloud; resolves true when it was read to the end, false
 * when it was stopped. Rejects with a plugin error (codes "noOfflineVoice",
 * "unavailable", "failed"; read with speechErrorCode()).
 */
export async function speak(text: string, language: VoiceLanguage): Promise<boolean> {
  const result = await SpeechOutput.speak({ text, language: SPEECH_LANGUAGE_TAGS[language] })
  return result.completed === true
}

/** Stops the reading in progress (speak() then resolves false). */
export async function stopSpeaking(): Promise<void> {
  await SpeechOutput.stop()
}
