import { sleepSessionZone } from '../database/sleepSessions'
import { createAutoImporter } from '../screenTime/autoImport'
import { nightDateFor } from '../sleep/engine/localTime'

import type { SleepImportPlan } from './sleepImport'

/**
 * Automatic Health Connect sleep import on the phone (user request
 * 2026-12-02). Same rules as screen time and activity (src/screenTime/
 * autoImport.ts): when the app opens or comes back to the screen, at most
 * once an hour (or again on a new day), only after a successful sync on a
 * device linked to sync, one run at a time, on/off and last result kept on
 * this device only.
 *
 * It saves only what "Check Health Connect for sleep" + "Import" would
 * add: nights not in the app yet. Nights changed in Health Connect, nights
 * deleted in this app and nights no longer in Health Connect are never
 * touched; the manual check still lists them. It never asks for
 * permission (the manual check does).
 */
export const SLEEP_AUTO_IMPORT_STORAGE_KEY = 'pda.sleepAutoImport'

/** Night dates (the evening the night starts, §7.2) of the sessions the plan adds. */
export function plannedNightDates(plan: SleepImportPlan): string[] {
  return plan.toAdd.map((session) => nightDateFor(session.startUtc, sleepSessionZone(session)))
}

export const sleepImporter = createAutoImporter<SleepImportPlan>(SLEEP_AUTO_IMPORT_STORAGE_KEY, plannedNightDates, 'Health Connect sleep')
