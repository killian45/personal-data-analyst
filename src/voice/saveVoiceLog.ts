import { db } from '../database/db'
import { createEntries, type CreateEntryInput } from '../database/entries'
import { createManualSleepSession, type ManualSleepInput } from '../database/sleepSessions'

/**
 * Saves what was confirmed on the voice check screen: the habit entries
 * and the nights, in one transaction (all or nothing), with the same
 * checks as the manual forms.
 */
export async function saveVoiceLog(entries: readonly CreateEntryInput[], nights: readonly ManualSleepInput[]): Promise<void> {
  await db.transaction('rw', db.habits, db.entries, db.sleepSessions, async () => {
    for (const night of nights) await createManualSleepSession(night)
    if (entries.length > 0) await createEntries([...entries])
  })
}
