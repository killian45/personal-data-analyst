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

    // One step at a time, each explaining what it asks (no "write it down first" screen).
    const next = () => user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.queryByRole('region', { name: 'Before you add a goal' })).not.toBeInTheDocument()
    expect(screen.getByText('Step 1 of 7')).toBeInTheDocument()
    expect(screen.getByText(/^Start with why/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add the goal' })).not.toBeInTheDocument()
    await next()
    expect(screen.getByRole('alert')).toHaveTextContent('Write your intention')
    await user.type(screen.getByLabelText('What is your intention?'), 'Have more energy')
    await next()
    // Step 2: the four requirements of what is tracked, each with its example.
    expect(screen.getByText('Step 2 of 7')).toBeInTheDocument()
    expect(screen.getByText('Is it worth tracking?')).toBeInTheDocument()
    expect(screen.getByText(/noting each time why you ran/)).toBeInTheDocument()
    expect(screen.getByText(/ordinary bathroom scales/)).toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: /^Relevant/ })).getByRole('radio', { name: 'Yes' }))
    await next()
    expect(screen.getByRole('alert')).toHaveTextContent('Answer the four questions (yes or no).')
    await answerRequirements(user, { distinct: false })
    await next()
    expect(screen.getByText('Step 3 of 7')).toBeInTheDocument()
    expect(screen.getByText(/SMART goal: Specific/)).toBeInTheDocument()
    expect(screen.queryByText(/How ambitious|How realistic/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('What is your specific goal?'), 'Drink 2 litres a day')
    await next()
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whether the goal is ambitious yet realistic (yes or no).')
    // Back keeps what was typed.
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(within(screen.getByRole('group', { name: /^Distinct/ })).getByRole('radio', { name: 'No' })).toBeChecked()
    await next()
    await user.click(screen.getByRole('radio', { name: 'Yes' }))
    await next()
    expect(screen.getByText('Step 4 of 7')).toBeInTheDocument()
    await next()
    expect(screen.getByRole('alert')).toHaveTextContent(/^Finish:/)
    // Digits only, as on a phone keypad: the app writes "/" and ":".
    const startDate = screen.getByLabelText('Start: date (dd/mm/yyyy)')
    await user.clear(startDate)
    await user.type(startDate, '08112026')
    expect(startDate).toHaveValue('08/11/2026')
    await user.clear(screen.getByLabelText('Start: time (24-hour)'))
    await user.type(screen.getByLabelText('Start: time (24-hour)'), '0800')
    expect(screen.getByLabelText('Start: time (24-hour)')).toHaveValue('08:00')
    await user.type(screen.getByLabelText('Finish: date (dd/mm/yyyy)'), '21/11/2026')
    await user.type(screen.getByLabelText('Finish: time (24-hour)'), '2000')
    await next()
    expect(screen.getByText('Step 5 of 7')).toBeInTheDocument()
    await next()
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whether the goal is a process or an outcome.')
    expect(screen.queryByLabelText('Progress measure')).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: /Process/ }))
    await next()
    expect(screen.getByText(/shows you are doing it/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Outcome measure')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Progress measure'), 'Water')
    await next()
    expect(screen.getByText('Step 7 of 7')).toBeInTheDocument()
    expect(screen.getByText('Choose the target on "Water" that means the goal is reached.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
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
    expect(card).toHaveTextContent('Worth tracking: Relevant yes · Accessible yes · Variable yes · Distinct no')
    expect(card).toHaveTextContent('Ambitious yet realisticYes')
    expect(card).toHaveTextContent('in the 90 days before the start, water was at least 2,000 ml on 50 % of days (2 days with data)')
    const [stored] = await loadGoals()
    expect(stored).toMatchObject({ intention: 'Have more energy', requirements: { relevant: true, accessible: true, variable: true, distinct: false }, ambitiousRealistic: true, kind: 'process', progressMeasure: `habit:${water.id}`, success: { rule: 'mean-at-least', target: 2000, share: null }, startUtc: '2026-11-08T13:00:00.000Z' })

    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    for (let step = 1; step < 7; step += 1) await next()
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

  /** Answers the four requirements: yes, unless told otherwise. */
  async function answerRequirements(user: ReturnType<typeof userEvent.setup>, answers: Partial<Record<'relevant' | 'accessible' | 'variable' | 'distinct', boolean>> = {}) {
    for (const [name, key] of [['Relevant', 'relevant'], ['Accessible', 'accessible'], ['Variable', 'variable'], ['Distinct', 'distinct']] as const) {
      const group = screen.getByRole('group', { name: new RegExp(`^${name}`) })
      await user.click(within(group).getByRole('radio', { name: answers[key] === false ? 'No' : 'Yes' }))
    }
  }

  const nextStep = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Next' }))

  /** Intention, requirements, goal, yes/no and dates (steps 1–4): then the kind of goal is asked. */
  async function startGoal(user: ReturnType<typeof userEvent.setup>, title: string) {
    await user.click(await screen.findByRole('button', { name: 'Add a goal' }))
    await user.type(screen.getByLabelText('What is your intention?'), 'Why')
    await nextStep(user)
    await answerRequirements(user)
    await nextStep(user)
    await user.type(screen.getByLabelText('What is your specific goal?'), title)
    await user.click(screen.getByRole('radio', { name: 'No' }))
    await nextStep(user)
    await user.type(screen.getByLabelText('Finish: date (dd/mm/yyyy)'), '30/11/2026')
    await user.type(screen.getByLabelText('Finish: time (24-hour)'), '20:00')
    await nextStep(user)
  }

  it('an outcome goal asks for a progress measure with its own target, and an outcome measure with the success target', async () => {
    const study = await createHabit({ name: 'Study', type: 'number', unit: 'min' })
    const grade = await createHabit({ name: 'Grade', type: 'number', unit: 'pts' })
    const user = userEvent.setup()
    render(<GoalsPage />)
    await startGoal(user, 'Pass the exam')
    await user.click(screen.getByRole('radio', { name: /Outcome/ }))
    await nextStep(user)
    await user.selectOptions(screen.getByLabelText('Progress measure'), 'Study')
    await nextStep(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose what the progress measure’s target means.')
    const processBox = screen.getByRole('group', { name: 'Target of the progress measure' })
    await user.selectOptions(within(processBox).getByLabelText('Progress target: reaching it means'), 'Average per day at least')
    await nextStep(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the target as')
    await user.type(within(processBox).getByLabelText('Target'), '45')
    await nextStep(user)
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
    for (let step = 1; step < 6; step += 1) await nextStep(user)
    expect(within(screen.getByRole('group', { name: 'Target of the progress measure' })).getByLabelText('Target')).toHaveValue('45')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('radio', { name: /Process/ }))
    await nextStep(user)
    await nextStep(user)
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
    await nextStep(user)
    await user.selectOptions(screen.getByLabelText('Progress measure'), 'Spending: Restaurants')
    await nextStep(user)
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
    // Saving from any step when editing: the next missing answer's step is shown.
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(screen.getByText('Step 2 of 7')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Answer the four questions')
    await answerRequirements(user)
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(screen.getByText('Step 3 of 7')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whether the goal is ambitious yet realistic')
    await user.click(screen.getByRole('radio', { name: 'Yes' }))
    await user.click(screen.getByRole('button', { name: 'Save the goal' }))
    expect(await screen.findByText('Goal saved.')).toBeInTheDocument()
    const [stored] = await loadGoals()
    expect(stored).toEqual({ ...old, intention: 'Energy', requirements: { relevant: true, accessible: true, variable: true, distinct: true }, ambitiousRealistic: true, updatedAt: stored.updatedAt })
  })

  it('creates the progress and outcome habits on the spot and chooses them', async () => {
    const onHabitsChanged = vi.fn()
    const user = userEvent.setup()
    render(<GoalsPage onHabitsChanged={onHabitsChanged} />)
    await startGoal(user, 'Pass the exam')
    await user.click(screen.getByRole('radio', { name: /Outcome/ }))
    await nextStep(user)

    await user.click(screen.getByRole('button', { name: 'Create a new habit' }))
    // Only the types a goal can follow (labels and texts give no measure).
    const types = within(screen.getByLabelText('Data type')).getAllByRole('option').map((option) => option.textContent)
    expect(types).toEqual(['Number', 'Checkbox', 'Stopwatch'])
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    const habitForm = screen.getByRole('button', { name: 'Create habit' }).closest('form') as HTMLElement
    await user.click(within(habitForm).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Habit name')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create a new habit' }))
    await user.type(screen.getByLabelText('Habit name'), 'Study')
    await user.selectOptions(screen.getByLabelText('Data type'), 'Stopwatch')
    await user.click(screen.getByRole('button', { name: 'Create habit' }))
    expect(await screen.findByText('Habit "Study" created and chosen. You log it on the Log page.')).toBeInTheDocument()
    const study = (await db.habits.toArray()).find((habit) => habit.name === 'Study')
    expect(study).toMatchObject({ type: 'stopwatch', archived: false })
    expect(screen.getByLabelText('Progress measure')).toHaveValue(`habit:${study?.id}`)
    expect(onHabitsChanged).toHaveBeenCalledTimes(1)
    const processBox = screen.getByRole('group', { name: 'Target of the progress measure' })
    await user.selectOptions(within(processBox).getByLabelText('Progress target: reaching it means'), 'Average per day at least')
    await user.type(within(processBox).getByLabelText('Target'), '1:00')
    await nextStep(user)

    expect(screen.getByText(/decides whether the goal is reached/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create a new habit' }))
    await user.type(screen.getByLabelText('Habit name'), 'Grade')
    await user.type(screen.getByLabelText('Unit (optional)'), 'pts')
    await user.click(screen.getByRole('button', { name: 'Create habit' }))
    expect(await screen.findByText(/Habit "Grade" created and chosen/)).toBeInTheDocument()
    const grade = (await db.habits.toArray()).find((habit) => habit.name === 'Grade')
    expect(screen.getByLabelText('Outcome measure')).toHaveValue(`habit:${grade?.id}`)
    const successBox = screen.getByRole('group', { name: 'Target for success' })
    await user.selectOptions(within(successBox).getByLabelText('Success means'), 'Average per day at least')
    await user.type(within(successBox).getByLabelText('Target'), '14')
    await user.click(screen.getByRole('button', { name: 'Add the goal' }))
    expect(await screen.findByText('Goal added.')).toBeInTheDocument()
    expect((await loadGoals())[0]).toMatchObject({
      progressMeasure: `habit:${study?.id}`,
      success: { measure: `habit:${grade?.id}`, rule: 'mean-at-least', target: 14 },
    })
  })

  it('shows why a new habit could not be created, and keeps the goal form', async () => {
    const user = userEvent.setup()
    render(<GoalsPage />)
    await startGoal(user, 'Read more')
    await user.click(screen.getByRole('radio', { name: /Process/ }))
    await nextStep(user)
    await user.click(screen.getByRole('button', { name: 'Create a new habit' }))
    await user.type(screen.getByLabelText('Habit name'), 'Reading')
    await user.type(screen.getByLabelText('Daily target (optional)'), 'lots')
    await user.click(screen.getByRole('button', { name: 'Create habit' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(await db.habits.count()).toBe(0)
    expect(screen.getByLabelText('Habit name')).toHaveValue('Reading')
  })
})
