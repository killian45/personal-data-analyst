import { getSettingValue, putSetting } from '../database/settings'

/**
 * Other names of habits for voice logging (user decision 2026-11-29), e.g.
 * "espresso" for "Coffee". A setting, so it is synchronised between
 * devices and included in backups, like the Dashboard choices.
 *
 * Value: JSON object { "<habit id>": ["name", ...] }. Names of habits that
 * no longer exist are ignored. Anything unreadable counts as no aliases.
 */

export const VOICE_ALIASES_KEY = 'voice.aliases'
export const MAX_ALIASES_PER_HABIT = 20
export const MAX_ALIAS_LENGTH = 100
const MAX_HABITS = 1000

export type VoiceAliases = Readonly<Record<string, readonly string[]>>

/** Splits what was typed ("espresso, latte") into clean, distinct names. */
export function parseAliasInput(text: string): string[] {
  const seen = new Set<string>()
  const names: string[] = []
  for (const part of text.split(/[,;\n]/)) {
    const name = part.trim().replace(/\s+/g, ' ')
    if (name.length === 0 || name.length > MAX_ALIAS_LENGTH || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    names.push(name)
  }
  return names.slice(0, MAX_ALIASES_PER_HABIT)
}

export function parseVoiceAliases(text: string | null): VoiceAliases {
  if (text === null) return {}
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return {}
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const result: Record<string, string[]> = {}
  for (const [habitId, names] of Object.entries(value).slice(0, MAX_HABITS)) {
    if (!Array.isArray(names)) continue
    const clean = parseAliasInput(names.filter((n): n is string => typeof n === 'string').join(','))
    if (clean.length > 0) result[habitId] = clean
  }
  return result
}

export async function loadVoiceAliases(): Promise<VoiceAliases> {
  return parseVoiceAliases(await getSettingValue(VOICE_ALIASES_KEY))
}

/** Saves the names of one habit (an empty list removes them). Returns all aliases. */
export async function saveHabitAliases(habitId: string, names: readonly string[]): Promise<VoiceAliases> {
  const current = { ...(await loadVoiceAliases()) } as Record<string, readonly string[]>
  const clean = parseAliasInput(names.join(','))
  if (clean.length > 0) current[habitId] = clean
  else delete current[habitId]
  const sorted = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)))
  await putSetting(VOICE_ALIASES_KEY, JSON.stringify(sorted))
  return sorted
}
