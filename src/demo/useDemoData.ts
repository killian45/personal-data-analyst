import { useEffect, useState } from 'react'

import type { PersonalDataDatabase } from '../database/db'

import { hasDemoData } from './demoData'

/** Sent when demo data is created or removed, so every screen showing it re-checks. */
export const DEMO_CHANGED_EVENT = 'pda:demo-changed'

export function notifyDemoChanged(): void {
  window.dispatchEvent(new Event(DEMO_CHANGED_EVENT))
}

/** Whether this device holds demo data (undefined while checking). */
export function useHasDemoData(database: PersonalDataDatabase, recheck: unknown = null): boolean | undefined {
  const [demo, setDemo] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    let active = true
    const check = () => {
      void hasDemoData(database)
        .then((found) => {
          if (active) setDemo(found)
        })
        .catch(() => {
          if (active) setDemo(false)
        })
    }
    check()
    window.addEventListener(DEMO_CHANGED_EVENT, check)
    return () => {
      active = false
      window.removeEventListener(DEMO_CHANGED_EVENT, check)
    }
  }, [database, recheck])
  return demo
}
