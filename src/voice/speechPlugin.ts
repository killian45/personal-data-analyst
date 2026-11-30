/**
 * Thin wrapper around this app's own Android plugin "SpeechInput"
 * (android/app/src/main/java/com/personaldataanalyst/app/SpeechInputPlugin.java).
 * Android app only. Speech is turned into text on the phone; no audio is
 * stored and nothing is sent anywhere (docs/VOICE_LOGGING_PLAN.md).
 */

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

import type { VoiceLanguage } from './parseVoiceLog'
import {
  readSpeechResult,
  readSpeechStatus,
  SPEECH_LANGUAGE_TAGS,
  type SpeechResult,
  type SpeechStatus,
} from './speechResult'

export type MicrophonePermission = 'granted' | 'denied' | 'prompt'

interface SpeechInputPluginApi {
  checkPermission(): Promise<{ state: MicrophonePermission }>
  requestPermission(): Promise<{ state: MicrophonePermission }>
  getStatus(options: { language: string }): Promise<unknown>
  downloadLanguage(options: { language: string }): Promise<void>
  listen(options: { language: string; hints: string[]; continuous: boolean }): Promise<unknown>
  stop(): Promise<void>
  cancel(): Promise<void>
  addListener(event: 'partial', handler: (data: { text?: unknown }) => void): Promise<PluginListenerHandle>
  addListener(event: 'state', handler: (data: { state?: unknown }) => void): Promise<PluginListenerHandle>
  takeShortcut(): Promise<{ voiceLog?: unknown }>
  addListener(event: 'shortcut', handler: () => void): Promise<PluginListenerHandle>
}

const SpeechInput = registerPlugin<SpeechInputPluginApi>('SpeechInput')

export async function checkMicrophonePermission(): Promise<MicrophonePermission> {
  return (await SpeechInput.checkPermission()).state
}

/** Shows Android's "Allow microphone?" prompt when it may still be shown. */
export async function requestMicrophonePermission(): Promise<MicrophonePermission> {
  return (await SpeechInput.requestPermission()).state
}

export async function getSpeechStatus(language: VoiceLanguage): Promise<SpeechStatus> {
  return readSpeechStatus(await SpeechInput.getStatus({ language: SPEECH_LANGUAGE_TAGS[language] }))
}

/** Asks Android to download the language's offline speech pack (Android 13+). */
export async function downloadSpeechLanguage(language: VoiceLanguage): Promise<void> {
  await SpeechInput.downloadLanguage({ language: SPEECH_LANGUAGE_TAGS[language] })
}

export interface ListenCallbacks {
  /** Text heard so far, while the person speaks. */
  onPartial?: (text: string) => void
  /** "listening" once the microphone is on, "processing" after the speech ends. */
  onState?: (state: 'listening' | 'processing') => void
  /** Words the recogniser should favour (speechHints()). */
  hints?: string[]
  /**
   * true (default): records through pauses until stopListening().
   * false: a short answer ("save"): ends at the first silence.
   */
  continuous?: boolean
}

/**
 * Records until the person stops speaking (or stopListening()), then
 * resolves with the text. Rejects with a plugin error; read its code with
 * speechErrorCode().
 */
export async function listen(language: VoiceLanguage, callbacks: ListenCallbacks = {}): Promise<SpeechResult> {
  const handles = await Promise.all([
    SpeechInput.addListener('partial', (data) => {
      if (typeof data.text === 'string') callbacks.onPartial?.(data.text)
    }),
    SpeechInput.addListener('state', (data) => {
      if (data.state === 'listening' || data.state === 'processing') callbacks.onState?.(data.state)
    }),
  ])
  try {
    return readSpeechResult(
      await SpeechInput.listen({
        language: SPEECH_LANGUAGE_TAGS[language],
        hints: callbacks.hints ?? [],
        continuous: callbacks.continuous ?? true,
      }),
    )
  } finally {
    await Promise.all(handles.map((handle) => handle.remove()))
  }
}

/** Ends the recording now; listen() resolves with what was heard. */
export async function stopListening(): Promise<void> {
  await SpeechInput.stop()
}

/** Abandons the recording; listen() rejects with code "cancelled". */
export async function cancelListening(): Promise<void> {
  await SpeechInput.cancel()
}

/** Whether the app was opened by the "Log by voice" shortcut (true only once). */
export async function voiceShortcutUsed(): Promise<boolean> {
  return (await SpeechInput.takeShortcut()).voiceLog === true
}

/** Calls handler when the shortcut is used while the app is open. */
export function onVoiceShortcut(handler: () => void): Promise<PluginListenerHandle> {
  return SpeechInput.addListener('shortcut', handler)
}
