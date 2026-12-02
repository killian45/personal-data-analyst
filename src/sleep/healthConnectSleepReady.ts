import { Capacitor } from '@capacitor/core'

import { isDeviceImportOn } from '../settings/deviceImports'

/**
 * True when this device gets its sleep from Health Connect (user request
 * 2026-12-02): the Android app, Health Connect import on for this device
 * ("What this device imports"), Health Connect available and allowed to
 * read sleep. The Log page then hides its sleep logger; logging a night by
 * hand stays possible in the Health Connect sleep panel (Settings & Data).
 *
 * Only checks, never asks for permission. Any problem counts as false, so
 * the sleep logger stays on the Log page.
 */
export async function isHealthConnectSleepReady(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false
  if (!isDeviceImportOn('healthConnect')) return false
  try {
    const plugin = await import('../import/healthConnectPlugin')
    if ((await plugin.healthConnectStatus()) !== 'available') return false
    return (await plugin.checkSleepPermission()).sleep
  } catch (error) {
    console.error('Could not check Health Connect sleep access:', error)
    return false
  }
}
