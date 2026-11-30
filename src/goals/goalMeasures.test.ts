import { describe, expect, it } from 'vitest'

import { transactionSample } from '../ynab/ynabImport'
import { spendingForCategories } from '../ynab/ynabDaily'

import { buildGoalMeasures, withoutUnusedCategories } from './goalMeasures'
import type { Goal } from './goals'

const options = { budgetId: 'b1', currency: 'EUR', zone: 'Europe/Paris', importedAt: '2026-11-10T08:00:00.000Z', newId: () => crypto.randomUUID() }
const tx = (id: string, date: string, amount: number, categoryName: string) => transactionSample({
  id, date, amount, memo: null, cleared: null, approved: true, flagColor: null, accountName: 'A', payeeName: null,
  categoryName, transferAccountId: null, deleted: false, subtransactions: [],
}, options)
const ynab = [tx('a', '2026-11-08', -12500, 'Groceries'), tx('b', '2026-11-10', -2000, 'Other'), tx('c', '2026-11-10', -1500, 'Groceries')]
const data = {
  habits: [], entries: [], sleep: { nights: [], naps: [], excluded: [] }, screenTime: [], location: [], placeNames: {},
  displayTimezone: 'event', ynab,
} as unknown as Parameters<typeof buildGoalMeasures>[0]

describe('buildGoalMeasures', () => {
  it('adds one measure per YNAB category after total spending (0 on days without spending in it)', () => {
    const measures = buildGoalMeasures(data, '2026-11-10').filter((measure) => measure.id.startsWith('ynab:'))
    expect(measures.map(({ id, label, unit }) => [id, label, unit])).toEqual([
      ['ynab:spending', 'Spending', 'EUR'],
      ['ynab:category:Groceries', 'Spending: Groceries', 'EUR'],
      ['ynab:category:Other', 'Spending: Other', 'EUR'],
    ])
    expect(measures[1].daily).toEqual([
      { date: '2026-11-08', value: 12.5 }, { date: '2026-11-09', value: 0 }, { date: '2026-11-10', value: 1.5 },
    ])
  })

  it('a YNAB category really called "Other" keeps its own amounts', () => {
    expect(spendingForCategories(ynab, '2026-11-10', ['Other'])[0].daily.map((o) => o.value)).toEqual([0, 0, 2])
  })

  it('without YNAB data there are no spending measures', () => {
    expect(buildGoalMeasures({ ...data, ynab: [] }, '2026-11-10').some((measure) => measure.id.startsWith('ynab:'))).toBe(false)
  })

  it('the AI only gets the categories used by a goal', () => {
    const goal = { progressMeasure: 'ynab:spending', success: { measure: 'ynab:category:Groceries' } } as Goal
    const ids = withoutUnusedCategories(buildGoalMeasures(data, '2026-11-10'), [goal]).map((measure) => measure.id)
    expect(ids).toContain('ynab:category:Groceries')
    expect(ids).toContain('ynab:spending')
    expect(ids).not.toContain('ynab:category:Other')
  })
})
