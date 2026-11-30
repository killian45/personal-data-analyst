import { describe, expect, it } from 'vitest'

import { endsWithStopPhrase, readVoiceAnswer, withoutStopPhrase } from './handsFree'

describe('"that\'s all" ends a recording', () => {
  it('is recognised at the end only, with or without apostrophe and punctuation', () => {
    expect(endsWithStopPhrase("coffee 2, meditated, that's all", 'en')).toBe(true)
    expect(endsWithStopPhrase('coffee 2 that is all.', 'en')).toBe(true)
    expect(endsWithStopPhrase("coffee 2 I'm done", 'en')).toBe(true)
    expect(endsWithStopPhrase("that's all I had, coffee 2", 'en')).toBe(false)
    expect(endsWithStopPhrase('meditation done', 'en')).toBe(false)
    expect(endsWithStopPhrase("café 2, c'est tout", 'fr')).toBe(true)
    expect(endsWithStopPhrase('café 2 j’ai fini', 'fr')).toBe(true)
    expect(endsWithStopPhrase('café 2 c’est tout', 'en')).toBe(false)
  })

  it('is removed from the transcript', () => {
    expect(withoutStopPhrase("coffee 2, meditated, that's all", 'en')).toBe('coffee 2, meditated')
    expect(withoutStopPhrase('coffee 2 that is all.', 'en')).toBe('coffee 2')
    expect(withoutStopPhrase("café 2 parce que fatigué, c'est tout", 'fr')).toBe('café 2 parce que fatigué')
    expect(withoutStopPhrase("that's all", 'en')).toBe('')
    expect(withoutStopPhrase('coffee 2', 'en')).toBe('coffee 2')
  })
})

describe('readVoiceAnswer', () => {
  it.each([
    ['Save', 'save'],
    ['yes please', 'save'],
    ['OK', 'save'],
    ['again', 'again'],
    ['no', 'again'],
    ['record again', 'again'],
    ['repeat', 'repeat'],
    ['can you read again', 'repeat'],
    ['cancel', 'cancel'],
    ['no, cancel', 'cancel'],
    ['yes, again', 'again'],
    ['banana', null],
    ['', null],
  ])('English "%s" → %s', (text, answer) => {
    expect(readVoiceAnswer(text, 'en')).toBe(answer)
  })

  it.each([
    ['Enregistrer', 'save'],
    ['oui', 'save'],
    ["d'accord", 'save'],
    ['recommence', 'again'],
    ['non', 'again'],
    ['répète', 'repeat'],
    ['annuler', 'cancel'],
    ['non, annule', 'cancel'],
  ])('French "%s" → %s', (text, answer) => {
    expect(readVoiceAnswer(text, 'fr')).toBe(answer)
  })
})
