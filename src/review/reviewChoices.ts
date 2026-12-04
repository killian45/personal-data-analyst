/**
 * What the user ticked for the review sheet, remembered on this device
 * (user decision 2026-12-04): next quarter the same sheet takes seconds.
 * localStorage, like the Dashboard view: not synced, not in backups.
 * The period is not remembered (it starts on the last full quarter).
 */

export const REVIEW_CHOICES_STORAGE_KEY = 'pda.review'

export interface ReviewChoices {
  measureIds: string[]
  goalIds: string[]
  /** Off by default: the sheet may be shared. */
  includeComments: boolean
}

export const DEFAULT_REVIEW_CHOICES: ReviewChoices = { measureIds: [], goalIds: [], includeComments: false }

const MAX_IDS = 1000

function ids(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))].slice(0, MAX_IDS) : []
}

export function parseReviewChoices(text: string | null): ReviewChoices {
  if (text === null) return DEFAULT_REVIEW_CHOICES
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return DEFAULT_REVIEW_CHOICES
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_REVIEW_CHOICES
  const stored = value as Record<string, unknown>
  return { measureIds: ids(stored.measureIds), goalIds: ids(stored.goalIds), includeComments: stored.includeComments === true }
}

export function loadReviewChoices(): ReviewChoices {
  try {
    return parseReviewChoices(localStorage.getItem(REVIEW_CHOICES_STORAGE_KEY))
  } catch {
    return DEFAULT_REVIEW_CHOICES
  }
}

export function saveReviewChoices(choices: ReviewChoices): void {
  try {
    localStorage.setItem(REVIEW_CHOICES_STORAGE_KEY, JSON.stringify(choices))
  } catch {
    // Storage full or blocked: the ticks are simply not remembered.
  }
}
