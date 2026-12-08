import { describe, expect, it } from 'vitest'

import { setLanguage } from '../i18n'

import { commentTemplate, cleanComment, commentForEditing } from './commentTemplate'

describe('commentTemplate()', () => {
  it('offers only "Why:" (owner decision 2026-12-07)', () => {
    expect(commentTemplate()).toBe('Why: ')
  })

  it('offers only "Pourquoi :" in French', () => {
    setLanguage('fr')
    try {
      expect(commentTemplate()).toBe('Pourquoi : ')
    } finally {
      setLanguage('en')
    }
  })
})

describe('cleanComment', () => {
  it('an untouched template becomes an empty comment', () => {
    expect(cleanComment(commentTemplate())).toBe('')
    expect(cleanComment('Why:')).toBe('')
  })

  it('still cleans the former prompts left empty (old boxes, both languages)', () => {
    expect(cleanComment('Why: \nIncreased: \nDecreased: \nNext experiment: ')).toBe('')
    expect(cleanComment('Pourquoi : \nEn hausse : \nEn baisse : \nProchaine expérience : ')).toBe('')
    expect(cleanComment('Increased:')).toBe('')
  })

  it('keeps former prompt words that have text after them, unchanged', () => {
    expect(cleanComment('Why: tired\nIncreased: coffee\nNext experiment: walk')).toBe(
      'Why: tired\nIncreased: coffee\nNext experiment: walk',
    )
  })

  it('keeps filled prompts and removes empty ones', () => {
    const text = 'Why: bad sleep\nIncreased: \nDecreased: coffee\nNext experiment: '
    expect(cleanComment(text)).toBe('Why: bad sleep\nDecreased: coffee')
  })

  it('removes empty prompts with extra spaces, any case, Windows line ends', () => {
    expect(cleanComment('  why:   \r\nINCREASED:\r\nNext experiment: walk')).toBe(
      'Next experiment: walk',
    )
  })

  it('keeps free text written outside the prompts', () => {
    expect(cleanComment('Why: \nJust a normal day\nDecreased: ')).toBe('Just a normal day')
  })

  it('leaves a comment without prompts unchanged apart from trimming', () => {
    expect(cleanComment('  great run  ')).toBe('great run')
    expect(cleanComment('')).toBe('')
  })
})

describe('commentForEditing', () => {
  it('shows the prompts when there is no comment', () => {
    expect(commentForEditing(null)).toBe(commentTemplate())
    expect(commentForEditing('')).toBe(commentTemplate())
  })

  it('shows an existing comment unchanged, old prompt words included', () => {
    expect(commentForEditing('old note')).toBe('old note')
    expect(commentForEditing('Decreased: sugar\nNext experiment: tea')).toBe('Decreased: sugar\nNext experiment: tea')
  })
})
