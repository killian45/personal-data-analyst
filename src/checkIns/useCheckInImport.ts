import { Capacitor } from '@capacitor/core'
import { useEffect, useRef } from 'react'

import { importCheckIns, type CheckInImportResult } from './importCheckIns'

/**
 * Android app: saves the check-ins tapped in notifications as entries when
 * the app starts and each time it comes back to the screen (Phase 2).
 * Nothing on the web or the computer.
 */
export function useCheckInImport(ready: boolean, onSaved: (result: CheckInImportResult) => void): void {
  const latest = useRef(onSaved)
  useEffect(() => {
    latest.current = onSaved
  })

  useEffect(() => {
    if (!ready || Capacitor.getPlatform() !== 'android') return
    let active = true
    function trigger() {
      importCheckIns()
        .then((result) => {
          if (active && result.saved > 0) latest.current(result)
        })
        .catch((error: unknown) => console.error('Check-ins could not be saved:', error))
    }
    trigger()
    const onVisible = () => {
      if (document.visibilityState === 'visible') trigger()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ready])
}
