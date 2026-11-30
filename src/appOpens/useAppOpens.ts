import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'

import { db } from '../database/db'
import { isFeatureOn } from '../settings/features'
import type { SyncController } from '../sync/syncController'
import { getDeviceTimezone } from '../time/time'

import { createReturnTracker, flushOpenings, noteOpening, type FlushResult } from './appOpens'

// Once per page load (React may run the effect twice in development).
let loadNoted = false
const tracker = createReturnTracker()

/** Tests only: start as a fresh page load. */
export function resetAppOpensForTests(): void {
  loadNoted = false
  tracker.visible()
}

/**
 * App usage log (src/appOpens/appOpens.ts), Android app and browser.
 *
 * - ready: false while the welcome screen is shown (nothing is noted
 *   before the person has chosen their features).
 * - Notes an opening at page load and when the app comes back after 5
 *   minutes away, if the feature is on.
 * - Writes the noted openings at once on a device without sync, and on a
 *   synchronised device after a successful sync round (like the automatic
 *   imports), then syncs so the other devices see the habit.
 */
export function useAppOpens(options: {
  ready: boolean
  controller: SyncController | null
  syncConfigured: boolean
  onSaved: (result: FlushResult) => void
}): void {
  const { ready, controller, syncConfigured } = options
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })

  useEffect(() => {
    if (!ready) return
    let active = true
    const device = Capacitor.getPlatform() === 'android' ? 'android' : 'web'

    function note() {
      if (!isFeatureOn('appOpens')) return
      noteOpening({ id: crypto.randomUUID(), at: new Date().toISOString(), timezone: getDeviceTimezone(), device })
    }

    async function linked(): Promise<boolean> {
      return Boolean((await db.syncState.get('current'))?.userId)
    }

    async function mayWrite(): Promise<boolean> {
      if (!syncConfigured) return true
      if (!controller) return false
      if (!(await linked())) return true
      const snapshot = controller.getSnapshot()
      return !snapshot.running && snapshot.lastResult?.status === 'ok'
    }

    function write() {
      if (!isFeatureOn('appOpens')) return
      mayWrite()
        .then((allowed) => (allowed ? flushOpenings() : null))
        .then(async (result) => {
          if (!active || !result || (result.saved === 0 && !result.createdHabit)) return
          latest.current.onSaved(result)
          if (controller && (await linked())) void controller.syncNow()
        })
        .catch((caught: unknown) => console.error('App usage log could not be saved:', caught))
    }

    if (!loadNoted) {
      loadNoted = true
      note()
    }
    write()

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        tracker.hidden()
      } else if (tracker.visible()) {
        note()
        write()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    const stopListening = controller ? controller.subscribe(write) : () => {}
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisibility)
      stopListening()
    }
  }, [ready, controller, syncConfigured])
}
