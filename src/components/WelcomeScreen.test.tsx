import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import { db } from '../database/db'
import { isDemoId } from '../demo/demoData'
import { buildMeasures } from '../analysis/measures'
import { LANGUAGE_STORAGE_KEY } from '../i18n'
import { getFeatures, NEW_PERSON_FEATURES, setFeatures } from '../settings/features'
import { isWelcomeDone, WELCOME_DONE_KEY } from '../settings/welcome'

import { WelcomeScreen } from './WelcomeScreen'

describe('welcome screen (sharing plan S4)', () => {
  beforeEach(async () => {
    localStorage.removeItem(WELCOME_DONE_KEY)
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    localStorage.removeItem(LANGUAGE_STORAGE_KEY)
    db.close()
    await db.delete()
  })

  it('walks through the five steps and saves the choices only at the end', async () => {
    const onDone = vi.fn()
    render(<WelcomeScreen database={db} onDone={onDone} restart={() => {}} />)

    expect(screen.getByText('Step 1 of 5')).toBeInTheDocument()
    expect(screen.getByText(/Times are recorded in this device's timezone/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    // Step 2: every feature proposed on; turn Goals off.
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.length).toBeGreaterThanOrEqual(7)
    for (const box of boxes) expect(box).toBeChecked()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Use Goals and local AI' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    // Step 3: starter habits, none ticked; skipping creates none.
    expect(screen.getByRole('heading', { name: 'Start with a few habits?' })).toBeInTheDocument()
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    // Step 4: on this device only by default.
    expect(screen.getByRole('radio', { name: /On this device only/ })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    // Step 5: the tour; nothing saved yet.
    expect(screen.getByRole('heading', { name: 'Log' })).toBeInTheDocument()
    expect(isWelcomeDone()).toBe(false)
    for (let card = 1; card < 4; card++) await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('heading', { name: 'Settings & Data' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(onDone).toHaveBeenCalledOnce()
    expect(isWelcomeDone()).toBe(true)
    expect(getFeatures()).toEqual({ ...NEW_PERSON_FEATURES, goals: false })
    expect(await db.habits.count()).toBe(0)
  })

  it('starter habits: choosing 2 creates exactly those 2, with their types', async () => {
    const onDone = vi.fn()
    render(<WelcomeScreen database={db} onDone={onDone} restart={() => {}} />)
    for (let step = 1; step < 3; step++) await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText(/Pick 3 at most/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /^Mood/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /^Feeling/ }))
    expect(screen.queryByText(/More than 3 ticked/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Skip the tour' }))

    await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    const habits = await db.habits.orderBy('sortOrder').toArray()
    expect(habits.map((habit) => [habit.name, habit.type])).toEqual([['Mood', 'number'], ['Feeling', 'label']])
    expect(habits[0].type === 'number' && habits[0].dailyAggregation).toBe('mean')
    expect(habits[1].type === 'label' && habits[1].labelOptions).toEqual(['Calm', 'Happy', 'Tired', 'Stressed'])
  })

  it('starter habits: more than 3 is allowed, with a gentle note', async () => {
    render(<WelcomeScreen database={db} onDone={() => {}} restart={() => {}} />)
    for (let step = 1; step < 3; step++) await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    for (const name of [/^Mood/, /^Energy/, /^Water/, /^Exercise/]) await userEvent.click(screen.getByRole('checkbox', { name }))
    expect(screen.getByText(/More than 3 ticked/)).toBeInTheDocument()
  })

  it('the tour can be skipped', async () => {
    const onDone = vi.fn()
    render(<WelcomeScreen database={db} onDone={onDone} restart={() => {}} />)
    for (let step = 1; step < 5; step++) await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Skip the tour' }))
    expect(onDone).toHaveBeenCalledOnce()
    expect(getFeatures()).toEqual(NEW_PERSON_FEATURES)
  })

  it('choosing another language saves it and restarts the app', async () => {
    const restart = vi.fn()
    render(<WelcomeScreen database={db} onDone={() => {}} restart={restart} />)
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'fr')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('fr')
    expect(restart).toHaveBeenCalledOnce()
  })

  it('choosing "my own server" shows the server form', async () => {
    render(<WelcomeScreen database={db} onDone={() => {}} restart={() => {}} />)
    for (let step = 1; step < 4; step++) await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('radio', { name: /Sync between my devices with my own server/ }))
    expect(screen.getByText('Sync server')).toBeInTheDocument()
  })

  it('the app shows the welcome screen on an empty device, then the app', async () => {
    render(<App />)
    expect(await screen.findByText('Welcome to Personal Data Analyst')).toBeInTheDocument()
    for (let step = 1; step < 5; step++) await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Skip the tour' }))
    expect(await screen.findByRole('heading', { name: 'Your habits' })).toBeInTheDocument()
    // New person with the proposed features: CRM in the menu, Goals under Dashboard.
    expect(screen.getByRole('button', { name: 'CRM' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }))
    expect(screen.getByRole('button', { name: 'Goals' })).toBeInTheDocument()
  })
})

async function countDemo() {
  const demo = (rows: { id: string }[]) => rows.filter((row) => isDemoId(row.id)).length
  return { habits: demo(await db.habits.toArray()), entries: demo(await db.entries.toArray()), nights: demo(await db.sleepSessions.toArray()) }
}

describe('demo data from the welcome screen (Phase 4)', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T12:00:00.000Z') })
    localStorage.removeItem(WELCOME_DONE_KEY)
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    vi.useRealTimers()
    db.close()
    await db.delete()
  })

  it('one tap fills the Dashboard, Analysis and the review sheet; the banner removes it after confirmation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Try with demo data' }, { timeout: 15_000 }))

    // Dashboard › Review opens with the banner (batch 2026-12-07), on the last full quarter (Jul–Sep 2026).
    expect(await screen.findByText(/Demo data: these habits, entries and nights are made up/, undefined, { timeout: 15_000 })).toBeInTheDocument()
    expect(isWelcomeDone()).toBe(true)
    expect(getFeatures()).toEqual(NEW_PERSON_FEATURES)
    expect(await countDemo()).toEqual({ habits: 4, entries: expect.any(Number), nights: expect.any(Number) })
    expect(within(screen.getByRole('navigation', { name: 'Dashboard pages' })).getByRole('button', { name: 'Review' })).toHaveAttribute('aria-current', 'page')

    // The demo measures are already ticked; the quarter and its comparison have data.
    expect(await screen.findByRole('checkbox', { name: 'Mood (demo)' }, { timeout: 15_000 })).toBeChecked()
    const line = await screen.findByRole('region', { name: 'Mood (demo)' }, { timeout: 15_000 })
    expect(line).toHaveTextContent(/per day on average · \d+ of 92 days with data/)
    expect(line).toHaveTextContent(/of 91 days with data · this period:/)
    // At least one demo measure shows a shift: water rises from the last full quarter on.
    expect(screen.getByRole('region', { name: 'Water (demo)' })).toHaveTextContent(/Usual range.*Shift above your usual level/)
    expect(screen.getByText(/^Usual range: compares this period/)).toBeInTheDocument()

    // Analysis lists the demo habits and sleep.
    await user.click(screen.getByRole('button', { name: 'Analysis' }))
    expect((await screen.findAllByRole('option', { name: 'Mood (demo)' }, { timeout: 15_000 })).length).toBeGreaterThan(0)

    // Settings & Data: sync is paused and the removal is offered there too.
    await user.click(screen.getByRole('button', { name: 'Settings & Data' }))
    expect(await screen.findByText(/Sync is paused: this device holds demo data/, undefined, { timeout: 15_000 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Demo data' })).toBeInTheDocument()

    // Remove from the banner: confirmation first; "Keep it" changes nothing.
    const banner = screen.getAllByRole('region', { name: 'Demo data' })[0]
    await user.click(within(banner).getByRole('button', { name: 'Remove demo data' }))
    await user.click(within(banner).getByRole('button', { name: 'Keep it for now' }))
    expect((await countDemo()).habits).toBe(4)
    await user.click(within(banner).getByRole('button', { name: 'Remove demo data' }))
    await user.click(within(banner).getByRole('button', { name: 'Yes, remove the demo data' }))

    expect(await screen.findByText('Demo data removed.', undefined, { timeout: 15_000 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Demo data' })).not.toBeInTheDocument()
    // Zero demo records (the automatic "App opened" habit, real, may exist and stays).
    expect(await countDemo()).toEqual({ habits: 0, entries: 0, nights: 0 })
  }, 120_000)

  it('is never offered on a device that has data (the welcome screen does not appear)', async () => {
    await db.habits.add({
      id: 'mine', name: 'Mine', type: 'checkbox', unit: null, labelOptions: null, color: '#2563eb', archived: false, sortOrder: 0,
      syncStatus: 'pending', revision: 1, syncedRevision: null, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null,
    } as never)
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Your habits' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try with demo data' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Demo data:/)).not.toBeInTheDocument()
  })
})

describe('features that are off (sharing plan S4)', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    db.close()
    await db.delete()
  })

  it('hide their page and their import panels; Settings can turn them on again', async () => {
    setFeatures({ goals: false, ynab: false, location: false, screenTime: false })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Your habits' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }))
    expect(screen.queryByRole('button', { name: 'Goals' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    expect(await screen.findByRole('heading', { name: 'Features' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'YNAB (budget)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Import location history (Google Timeline)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Import screen time (App Usage files)' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Use Goals and local AI' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Use Spending (YNAB)' }))
    expect(await screen.findByRole('heading', { name: 'YNAB (budget)' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }))
    expect(screen.getByRole('button', { name: 'Goals' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    expect(await screen.findByRole('heading', { name: 'YNAB (budget)' })).toBeInTheDocument()
  })

  it('give no Analysis measures, but their data is kept', () => {
    const data = {
      habits: [],
      entries: [],
      sleep: { nights: [], naps: [], excluded: [] },
      screenTime: [],
      location: [],
      placeNames: {},
      displayTimezone: 'event' as const,
      ynab: [
        {
          id: 't1', source: 'ynab', measurementType: 'ynab_transaction', value: -1250, unit: 'milliunits',
          startUtc: '2026-11-20T12:00:00.000Z', endUtc: '2026-11-20T12:00:00.000Z',
          metadata: { localDate: '2026-11-20', category: 'Food', currency: 'EUR' },
        },
      ],
    } as unknown as Parameters<typeof buildMeasures>[0]
    setFeatures({ ynab: false })
    expect(buildMeasures(data).some((measure) => measure.id === 'ynab:spending')).toBe(false)
    setFeatures({ ynab: true })
    expect(buildMeasures(data).some((measure) => measure.id === 'ynab:spending')).toBe(true)
  })
})
