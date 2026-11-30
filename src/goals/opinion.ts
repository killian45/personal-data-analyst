/**
 * The AI's opinion of a goal's likelihood was removed on 2026-11-26 (user
 * request). Opinions written before then may still be in this computer's
 * localStorage; nothing shows them any more. "Delete all data" still
 * removes them, so nothing is left behind on this device.
 */

export const GOAL_OPINIONS_KEY = 'pda.goalOpinions'

export function clearOpinions(): void {
  try {
    localStorage.removeItem(GOAL_OPINIONS_KEY)
  } catch {
    // Storage unavailable: nothing stored.
  }
}
