import { afterEach, describe, expect, it } from 'vitest'

import { setLanguage } from '../i18n'
import { bedtime, input, meditated, mood, steps } from './reviewFixtures.test-helpers'
import { buildReviewSheet } from './reviewSheet'
import { reviewMarkdown, reviewText } from './reviewText'

const full = () =>
  reviewText(buildReviewSheet(input({ measureIds: [mood.id, meditated.id, bedtime.id, steps.id], goalIds: ['g1'], includeComments: true })), '2026-12-04')

afterEach(() => setLanguage('en'))

describe('review sheet text and Markdown (same rows as the screen)', () => {
  it('English Markdown: every figure hand-checked (see reviewFixtures.test-helpers.ts)', () => {
    expect(reviewMarkdown(full())).toBe(`# Review: 01/07/2026 – 10/07/2026

Made on 04/12/2026 on this device, without AI. Period of 10 days. Values are averages per day (or night) with data; days without data are left out, never counted as zero. With fewer than 5 days with data, no value or change is shown.

## Measures

### Mood

- **This period**: 4 per day on average · 6 of 10 days with data
- **Previous period (21/06/2026 – 30/06/2026)**: 3 per day on average · 5 of 10 days with data · this period: 1 higher (+33%)
- **Usual range**: Not enough data for this check

### Meditated

- **This period**: done on 75% of the days with data · 8 of 10 days with data
- **Previous period (21/06/2026 – 30/06/2026)**: done on 40% of the days with data · 5 of 10 days with data · this period: 35 points higher
- **One year earlier (01/07/2025 – 10/07/2025)**: not enough data · 2 of 10 days with data · not enough data to compare

### Bedtime

- **This period**: 00:00 on average · 5 of 10 nights with data
- **Previous period (21/06/2026 – 30/06/2026)**: 23:30 on average · 5 of 10 nights with data · this period: 30 min later
- **Usual range**: Not enough data for this check

### Steps

- **This period**: not enough data · 4 of 10 days with data
- **Previous period (21/06/2026 – 30/06/2026)**: not enough data · 0 of 10 days with data · not enough data to compare
- **Usual range**: Not enough data for this check

*Usual range: compares this period with the compared period (individuals chart: the usual average ± 2.66 × the average change from one day to the next, counted only between two days in a row that both have data). A shift means 8 or more days with data in a row on the same side of the usual average. It needs at least 20 days with data in the compared period (10 of them pairs of days in a row) and 8 in this period; done / not done habits are not checked. It describes the figures and does not say why they changed. When a value depends on the day before (for example habits that come in streaks), such signals appear more often than they should.*

## Goals

### Better mood

- **Goal dates**: 01/07/2026 – 10/07/2026
- **Target**: Mood: average per day at least 3
- **So far**: Reached · 4 · 6 of 10 days with data

## My comments

### Mood

- 01/07/2026: Started a new job
- 05/07/2026: Long walk \\*with\\* friends
`)
  })

  it('French: same figures, French wording and number format', () => {
    setLanguage('fr')
    const markdown = reviewMarkdown(full())
    expect(markdown).toContain('# Bilan : 01/07/2026 – 10/07/2026')
    expect(markdown).toContain('- **Période précédente (21/06/2026 – 30/06/2026)** : 3 par jour en moyenne · 5 jours sur 10 avec données · cette période : 1 de plus (+33 %)')
    expect(markdown).toContain('- **Cette période** : fait 75 % des jours avec données · 8 jours sur 10 avec données')
    expect(markdown).toContain('- **Période précédente (21/06/2026 – 30/06/2026)** : 23:30 en moyenne · 5 nuits sur 10 avec données · cette période : 30 min plus tard')
    expect(markdown).toContain('pas assez de données · 0 jour sur 10 avec données · pas assez de données pour comparer')
    expect(markdown).toContain('- **Jusqu\'ici** : Atteint · 4 · 6 jours sur 10 avec données')
    expect(markdown).toContain('- 01/07/2026 : Started a new job')
  })

  it('a decimal change uses the language\'s number format', () => {
    const half = { ...mood, daily: mood.daily.map((o) => (o.date === '2026-07-07' && o.value === 9 ? { ...o, value: 9.5 } : o)) }
    const sheet = buildReviewSheet(input({ measures: [half], measureIds: [mood.id] }))
    // (24.5 / 6) − 3 = 1.0833… → shown with at most 2 decimals.
    expect(reviewText(sheet, '2026-12-04').measures[0].rows[1].text).toContain('this period: 1.08 higher (+36%)')
    setLanguage('fr')
    expect(reviewText(sheet, '2026-12-04').measures[0].rows[1].text).toContain('cette période : 1,08 de plus (+36 %)')
  })

  it('user text cannot change the Markdown layout', () => {
    const named = { ...mood, label: '# Mood | [link](x)' }
    const markdown = reviewMarkdown(reviewText(buildReviewSheet(input({ measures: [named], measureIds: [mood.id] })), '2026-12-04'))
    expect(markdown).toContain('### \\# Mood \\| \\[link\\](x)')
  })
})
