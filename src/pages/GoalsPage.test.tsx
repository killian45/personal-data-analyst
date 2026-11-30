import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '../database/db'
import { createEntry } from '../database/entries'
import { createHabit } from '../database/habits'
import type { Goal } from '../goals/goals'
import { loadGoals, loadProfile, saveGoal } from '../goals/goalsStore'
import { transactionSample } from '../ynab/ynabImport'

import GoalsPage from './GoalsPage'

// Test timezone: America/New_York. "Today" = 10 Nov 2026.
const NOW = Date.parse('2026-11-10T17:00:00.000Z')

describe('GoalsPage', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    vi.useRealTimers()
    db.close()
    await db.delete()
  })

  it('saves the AI set-up (every field optional)', async () => {
    const user = userEvent.setup()
    render(<GoalsPage />)
    await user.click(await screen.findByRole('button', { name: 'Set up AI' }))
    await user.click(screen.getByRole('button', { name: 'Add an epoch' }))
    await user.type(screen.getByLabelText('Epoch 1: name'), 'University')
    await user.type(screen.getByLabelText("AI's style"), 'Direct and challenging')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('AI set-up saved.')).toBeInTheDocument()
    expect(await loadProfile()).toMatchObject({ epochs: [{ title: 'University', text: '' }], aiStyle: 'Direct and challenging', virtues: '' })
  })

  it('adds a goal (every field required), shows its progress and data figure, edits and deletes it', async () => {
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    // Before the goal: 1 of 2 days at 2000 ml or more. During: 2500 and 1500 ml.
    for (const [date, value] of [['2026-10-30', 2100], ['2026-10-31', 1000], ['2026-11-08', 2500], ['2026-11-09', 1500]] as const) {
      await createEntry({ habitId: water.id, value, occurredStart: `${date}T16:00:00.000Z`, timezone: 'America/New_York' })
    }
    const user = userEvent.setup()
    render(<GoalsPage />)
    await user.click(await screen.findByRole('button', { name: 'Add a goal' }))

    // First: what to have thought through and written down.
    const preparation = screen.getByRole('region', { name: 'Before you add a goal' })
    const steps = within(preparation).getAllByRole('listitem').map((item) => item.textContent)
    expect(steps).toHaveLength(4)
    expect(steps[0]).toBe('Your intention.')
    expect(steps[1]).toContain('Specific, Measurable, Ambitious but Realistic, and Time-bound')
    expect(steps[2]).toContain('reading 10 pages per day')
    expect(steps[3]).toContain('grades determine the success')
    await user.click(within(preparation).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Add a goal' }))
    await user.click(screen.getByRole('button', { name: 'I have written this down: continue' }))
    expect(screen.queryByText(/How ambitious|How realistic/)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('What is your intention?'), 'Have more energy')
    await user.type(screen.getByLabelText('What is your specific goal?'), 'Drink 2 litres a day')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whether the goal is ambitious yet realistic (yes or no).')
    await user.click(screen.getByRole('radio', { name: 'Yes' }))
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/^Finish:/)
    const startDate = screen.getByLabelText('Start: date (dd/mm/yyyy)')
    await user.clear(startDate)
    await user.type(startDate, '08/11/2026')
    await user.clear(screen.getByLabelText('Start: time (24-hour)'))
    await user.type(screen.getByLabelText('Start: time (24-hour)'), '08:00')
    await user.type(screen.getByLabelText('Finish: date (dd/mm/yyyy)'), '21/11/2026')
    await user.type(screen.getByLabelText('Finish: time (24-hour)'), '20:00')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whether the goal is a process or an outcome.')
    expect(screen.queryByLabelText('Progress measure')).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: /Process/ }))
    expect(screen.queryByLabelText('Outcome measure')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Progress measure'), 'Water')
    await user.selectOptions(screen.getByLabelText('Success means'), 'Average per day at least')
    await user.type(screen.getByLabelText('Target'), '2000')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))

    expect(await screen.findByText('Goal added.')).toBeInTheDocument()
    const card = screen.getByRole('article', { name: 'Drink 2 litres a day' })
    expect(card).toHaveTextContent('Process · 08/11/2026 08:00 → 21/11/2026 20:00 (America/New_York)')
    expect(card).toHaveTextContent('Success: Water: average per day at least 2,000 ml')
    // (2500 + 1500) / 2 = 2000 → on track; 3 of 14 days elapsed, 2 with data.
    expect(card).toHaveTextContent('So far2,000 mlOn track')
    expect(card).toHaveTextContent('Days3 of 142 with data')
    expect(card).toHaveTextContent('Intention: Have more energy')
    expect(card).toHaveTextContent('Ambitious yet realisticYes')
    expect(card).toHaveTextContent('in the 90 days before the start, water was at least 2,000 ml on 50 % of days (2 days with data)')
    const [stored] = await loadGoals()
    expect(stored).toMatchObject({ intention: 'Have more energy', ambitiousRealistic: true, kind: 'process', progressMeasure: `habit:${water.id}`, success: { rule: 'mean-at-least', target: 2000, share: null }, startUtc: '2026-11-08T13:00:00.000Z' })

    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    await user.clear(screen.getByLabelText('Target'))
    await user.type(screen.getByLabelText('Target'), '2200')
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(await screen.findByText('Goal saved.')).toBeInTheDocument()
    expect(screen.getByRole('article', { name: 'Drink 2 litres a day' })).toHaveTextContent('Not on track yet')

    await user.click(within(screen.getByRole('article', { name: 'Drink 2 litres a day' })).getByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(await screen.findByText('Goal "Drink 2 litres a day" deleted.')).toBeInTheDocument()
    expect(await loadGoals()).toEqual([])
  })

  /** Intention, goal, yes/no and dates: the first half of the form. */
  async function startGoal(user: ReturnType<typeof userEvent.setup>, title: string) {
    await user.click(await screen.findByRole('button', { name: 'Add a goal' }))
    await user.click(screen.getByRole('button', { name: 'I have written this down: continue' }))
    await user.type(screen.getByLabelText('What is your intention?'), 'Why')
    await user.type(screen.getByLabelText('What is your specific goal?'), title)
    await user.click(screen.getByRole('radio', { name: 'No' }))
    await user.type(screen.getByLabelText('Finish: date (dd/mm/yyyy)'), '30/11/2026')
    await user.type(screen.getByLabelText('Finish: time (24-hour)'), '20:00')
  }

  it('an outcome goal asks for a progress measure with its own target, and an outcome measure with the success target', async () => {
    const study = await createHabit({ name: 'Study', type: 'number', unit: 'min' })
    const grade = await createHabit({ name: 'Grade', type: 'number', unit: 'pts' })
    const user = userEvent.setup()
    render(<GoalsPage />)
    await startGoal(user, 'Pass the exam')
    await user.click(screen.getByRole('radio', { name: /Outcome/ }))
    await user.selectOptions(screen.getByLabelText('Progress measure'), 'Study')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose what the progress measure’s target means.')
    const processBox = screen.getByRole('group', { name: 'Target of the progress measure' })
    await user.selectOptions(within(processBox).getByLabelText('Progress target: reaching it means'), 'Average per day at least')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the target as')
    await user.type(within(processBox).getByLabelText('Target'), '45')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose the outcome measure.')
    await user.selectOptions(screen.getByLabelText('Outcome measure'), 'Grade')
    const successBox = screen.getByRole('group', { name: 'Target for success' })
    await user.selectOptions(within(successBox).getByLabelText('Success means'), 'Average per day at least')
    await user.type(within(successBox).getByLabelText('Target'), '14')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(await screen.findByText('Goal added.')).toBeInTheDocument()
    const [stored] = await loadGoals()
    expect(stored).toMatchObject({
      kind: 'outcome', ambitiousRealistic: false, progressMeasure: `habit:${study.id}`,
      progressTarget: { rule: 'mean-at-least', target: 45, share: null },
      success: { measure: `habit:${grade.id}`, rule: 'mean-at-least', target: 14 },
    })
    expect(screen.getByRole('article', { name: 'Pass the exam' })).toHaveTextContent('Progress target: Study: average per day at least 45 min.')

    // Switching to a process goal drops the process target.
    await user.click(within(screen.getByRole('article', { name: 'Pass the exam' })).getByRole('button', { name: 'Edit' }))
    expect(within(screen.getByRole('group', { name: 'Target of the progress measure' })).getByLabelText('Target')).toHaveValue('45')
    await user.click(screen.getByRole('radio', { name: /Process/ }))
    await user.selectOptions(screen.getByLabelText('Success means'), 'Average per day at least')
    await user.type(screen.getByLabelText('Target'), '30')
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(await screen.findByText('Goal saved.')).toBeInTheDocument()
    const [edited] = await loadGoals()
    expect(edited.kind).toBe('process')
    expect(edited).not.toHaveProperty('progressTarget')
  })

  it('a goal can target one YNAB spending category', async () => {
    const options = { budgetId: 'b1', currency: 'EUR', zone: 'Europe/Paris', importedAt: '2026-11-10T08:00:00.000Z', newId: () => crypto.randomUUID() }
    await db.externalSamples.add(transactionSample({
      id: 'a', date: '2026-11-09', amount: -12500, memo: null, cleared: null, approved: true, flagColor: null, accountName: 'A', payeeName: null,
      categoryName: 'Restaurants', transferAccountId: null, deleted: false, subtransactions: [],
    }, options))
    const user = userEvent.setup()
    render(<GoalsPage />)
    await startGoal(user, 'Eat out less')
    await user.click(screen.getByRole('radio', { name: /Process/ }))
    await user.selectOptions(screen.getByLabelText('Progress measure'), 'Spending: Restaurants')
    await user.selectOptions(screen.getByLabelText('Success means'), 'Total at most')
    await user.type(screen.getByLabelText('Target'), '100')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(await screen.findByText('Goal added.')).toBeInTheDocument()
    expect((await loadGoals())[0].success).toEqual({ measure: 'ynab:category:Restaurants', rule: 'total-at-most', target: 100, share: null })
    expect(screen.getByRole('article', { name: 'Eat out less' })).toHaveTextContent('Spending: Restaurants: total at most 100 EUR')
  })

  it('editing an older goal asks for what is new and keeps its ratings', async () => {
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    const steps = await createHabit({ name: 'Steps', type: 'number', unit: 'steps' })
    const old: Goal = {
      id: 'old', title: 'Old goal', kind: 'process', progressMeasure: `habit:${steps.id}`,
      success: { measure: `habit:${water.id}`, rule: 'mean-at-least', target: 2000, share: null }, ambition: 6, realism: 7,
      startUtc: '2026-11-01T13:00:00.000Z', endUtc: '2026-11-30T13:00:00.000Z', timezone: 'America/New_York',
      createdAt: '2026-10-31T10:00:00.000Z', updatedAt: '2026-10-31T10:00:00.000Z',
    }
    await saveGoal(old)
    const user = userEvent.setup()
    render(<GoalsPage />)
    const card = await screen.findByRole('article', { name: 'Old goal' })
    expect(card).toHaveTextContent('Not answered')
    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    expect(screen.queryByRole('region', { name: 'Before you add a goal' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Write your intention')
    await user.type(screen.getByLabelText('What is your intention?'), 'Energy')
    await user.click(screen.getByRole('radio', { name: 'Yes' }))
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(await screen.findByText('Goal saved.')).toBeInTheDocument()
    const [stored] = await loadGoals()
    expect(stored).toEqual({ ...old, intention: 'Energy', ambitiousRealistic: true, updatedAt: stored.updatedAt })
  })
})
