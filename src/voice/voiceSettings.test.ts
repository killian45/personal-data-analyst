import { afterEach, describe, expect, it } from 'vitest'

import { db } from '../database/db'
import { getSettingValue } from '../database/settings'
import { setLanguage } from '../i18n'
import {
  loadVoiceAliases,
  MAX_ALIASES_PER_HABIT,
  parseAliasInput,
  parseVoiceAliases,
  saveHabitAliases,
  VOICE_ALIASES_KEY,
} from './voiceAliases'
import { saveVoiceLanguage, savedVoiceLanguage, VOICE_LANGUAGE_STORAGE_KEY, voiceLanguage } from './voiceLanguage'

afterEach(async () => {
  localStorage.removeItem(VOICE_LANGUAGE_STORAGE_KEY)
  setLanguage('en')
  await db.settings.clear()
})

describe('speech language', () => {
  it('follows the app language until another one is chosen', () => {
    expect(savedVoiceLanguage()).toBeNull()
    expect(voiceLanguage()).toBe('en')
    saveVoiceLanguage('fr')
    expect(voiceLanguage()).toBe('fr')
    saveVoiceLanguage(null)
    expect(localStorage.getItem(VOICE_LANGUAGE_STORAGE_KEY)).toBeNull()
    expect(voiceLanguage()).toBe('en')
  })

  it('ignores an unknown stored value', () => {
    localStorage.setItem(VOICE_LANGUAGE_STORAGE_KEY, 'xx')
    expect(savedVoiceLanguage()).toBeNull()
  })
})

describe('other names (aliases)', () => {
  it('splits typed names, removing blanks and duplicates', () => {
    expect(parseAliasInput(' espresso, Latte ;  flat   white,,espresso\nLATTE')).toEqual(['espresso', 'Latte', 'flat white'])
    expect(parseAliasInput(Array.from({ length: 30 }, (_, i) => `n${i}`).join(','))).toHaveLength(MAX_ALIASES_PER_HABIT)
  })

  it('reads the stored value defensively', () => {
    expect(parseVoiceAliases(null)).toEqual({})
    expect(parseVoiceAliases('not json')).toEqual({})
    expect(parseVoiceAliases('["a"]')).toEqual({})
    expect(parseVoiceAliases('{"h1":["a", 2, " b "],"h2":"x","h3":[]}')).toEqual({ h1: ['a', 'b'] })
  })

  it('saves per habit in a synchronised setting; an empty list removes them', async () => {
    await saveHabitAliases('h2', ['latte'])
    await saveHabitAliases('h1', ['espresso', ' espresso '])
    expect(await loadVoiceAliases()).toEqual({ h1: ['espresso'], h2: ['latte'] })
    expect((await db.settings.get(VOICE_ALIASES_KEY))?.syncStatus).toBe('pending')

    await saveHabitAliases('h2', [])
    expect(JSON.parse((await getSettingValue(VOICE_ALIASES_KEY)) ?? '{}')).toEqual({ h1: ['espresso'] })
  })
})
