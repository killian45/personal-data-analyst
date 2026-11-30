import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'

import { onVoiceShortcut, voiceShortcutUsed } from './speechPlugin'

/**
 * The "Log by voice" shortcut (long-press on the app icon, Android): calls
 * onRequest when the app was opened by it, or when it is used while the
 * app is open. enabled: voice logging is on and the welcome screen is done.
 */
export function useVoiceShortcut(enabled: boolean, onRequest: () => void): void {
  const latest = useRef(onRequest)
  useEffect(() => {
    latest.current = onRequest
  })

  useEffect(() => {
    if (!enabled || Capacitor.getPlatform() !== 'android') return
    let active = true
    let remove: (() => void) | null = null
    voiceShortcutUsed()
      .then((used) => {
        if (active && used) latest.current()
      })
      .catch((caught: unknown) => console.error('Could not read the voice shortcut:', caught))
    onVoiceShortcut(() => {
      if (active) latest.current()
    })
      .then((handle) => {
        if (active) remove = () => void handle.remove()
        else void handle.remove()
      })
      .catch((caught: unknown) => console.error('Could not listen for the voice shortcut:', caught))
    return () => {
      active = false
      remove?.()
    }
  }, [enabled])
}
