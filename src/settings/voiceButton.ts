/**
 * "Show the voice button" (user request 2026-12-03): a per-device switch,
 * on by default. When off, the voice panel is not shown on the Log page
 * while idle; the "Log by voice" shortcut (long-press on the app icon)
 * still starts a recording, and the panel appears for it.
 *
 * Stored in this device's localStorage (not synced, not in backups), like
 * the hands-free switch.
 */

export const VOICE_BUTTON_STORAGE_KEY = 'pda.voiceButton'

const listeners = new Set<() => void>()

/** Shown unless turned off on this device. */
export function voiceButtonShown(): boolean {
  try {
    return globalThis.localStorage?.getItem(VOICE_BUTTON_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setVoiceButtonShown(shown: boolean): void {
  try {
    globalThis.localStorage?.setItem(VOICE_BUTTON_STORAGE_KEY, shown ? 'on' : 'off')
  } catch {
    // Not kept: nothing changes.
  }
  for (const listener of listeners) listener()
}

export function subscribeVoiceButton(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
