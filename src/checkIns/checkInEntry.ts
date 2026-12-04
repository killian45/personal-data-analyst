/** Entries saved from a check-in notification (Phase 2): source "app", externalId "checkin:<tap id>". */

export const CHECK_IN_EXTERNAL_PREFIX = 'checkin:'

export function externalIdFor(tapId: string): string {
  return CHECK_IN_EXTERNAL_PREFIX + tapId
}

export function isCheckInEntry(entry: { source: string; externalId: string | null }): boolean {
  return entry.source === 'app' && entry.externalId !== null && entry.externalId.startsWith(CHECK_IN_EXTERNAL_PREFIX)
}
