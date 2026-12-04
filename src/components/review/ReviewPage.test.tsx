import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '../../database/db'
import { createEntry } from '../../database/entries'
import { createHabit } from '../../database/habits'
import { setLanguage } from '../../i18n'
import { loadReviewChoices } from '../../review/reviewChoices'

// Printing and saving are replaced: no dialog or file in tests.
const files = vi.hoisted(() => ({ printPage: vi.fn(), saveFile: vi.fn() }))
vi.mock('../../files/printPage', () => ({ printPage: files.printPage }))
vi.mock('../../files/saveFile', () => ({ saveFile: files.saveFile }))

import ReviewPage from './ReviewPage'

/** Made-up mood entries at 12:00 Paris on the given days. */
async function logMood(habitId: string, days: [string, number, string?][]) {
  for (const [date, value, comment] of days) {
    await createEntry({ habitId, value, occurredStart: `${date}T10:00:00.000Z`, timezone: 'Europe/Paris', comment: comment ?? null })
  }
}

beforeEach(async () => {
  // Today 04/12/2026: the last full quarter is 01/07–30/09/2026, compared with 01/04–30/06/2026.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T12:00:00.000Z') })
  await db.delete()
  await db.open()
  files.printPage.mockResolvedValue(undefined)
  files.saveFile.mockResolvedValue(undefined)
})

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
  setLanguage('en')
  db.close()
  await db.delete()
})

describe('ReviewPage (Dashboard → Review)', () => {
  it('a quarter in a few taps: tick a habit, the sheet shows its figures; the ticks are remembered', async () => {
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    // Q3: 2, 3, 4, 5, 6 → mean 4 over 5 days. Q2: 3 ×5 → mean 3.
    await logMood(mood.id, [['2026-07-01', 2], ['2026-07-15', 3], ['2026-08-01', 4], ['2026-08-20', 5], ['2026-09-30', 6]])
    await logMood(mood.id, [['2026-04-01', 3], ['2026-04-10', 3], ['2026-05-01', 3], ['2026-06-01', 3], ['2026-06-30', 3]])
    const { unmount } = render(<ReviewPage />)

    expect(await screen.findByText('Tick the measures and goals to show on the sheet.')).toBeInTheDocument()
    expect(screen.getByLabelText('Period')).toHaveValue('lastQuarter')
    await user.click(screen.getByRole('checkbox', { name: 'Mood' }))

    const sheet = screen.getByRole('article', { name: 'Review: 01/07/2026 – 30/09/2026' })
    const line = within(sheet).getByRole('region', { name: 'Mood' })
    expect(within(line).getByText('4 per day on average · 5 of 92 days with data')).toBeInTheDocument()
    expect(within(line).getByText('Previous period (01/04/2026 – 30/06/2026)')).toBeInTheDocument()
    expect(within(line).getByText('3 per day on average · 5 of 91 days with data · this period: 1 higher (+33%)')).toBeInTheDocument()
    // Only what is ticked.
    expect(within(sheet).queryByText('Water')).not.toBeInTheDocument()
    expect(loadReviewChoices().measureIds).toEqual([`habit:${mood.id}`])

    unmount()
    render(<ReviewPage />)
    expect(await screen.findByRole('region', { name: 'Mood' })).toBeInTheDocument()
  })

  it('print and Markdown carry the same figures as the screen', async () => {
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    await logMood(mood.id, [['2026-07-01', 2], ['2026-07-15', 3], ['2026-08-01', 4], ['2026-08-20', 5], ['2026-09-30', 6]])
    render(<ReviewPage />)
    await user.click(await screen.findByRole('checkbox', { name: 'Mood' }))
    const shown = screen.getByText(/^4 per day on average/).textContent ?? ''

    await user.click(screen.getByRole('button', { name: 'Print or save as PDF' }))
    expect(files.printPage).toHaveBeenCalledWith('Review: 01/07/2026 – 30/09/2026')

    await user.click(screen.getByRole('button', { name: 'Save as Markdown' }))
    const [content, type, name] = files.saveFile.mock.calls[0]
    expect(type).toBe('text/markdown')
    expect(name).toBe('review-2026-07-01-2026-09-30.md')
    expect(content).toContain(`- **This period**: ${shown}`)
    expect(content).toContain('not enough data · 0 of 91 days with data · not enough data to compare')
    expect(await screen.findByRole('status')).toHaveTextContent('Markdown file saved.')
  })

  it('comments are added only when chosen, with a warning', async () => {
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    await logMood(mood.id, [['2026-07-01', 2, 'New job'], ['2026-07-15', 3]])
    render(<ReviewPage />)
    await user.click(await screen.findByRole('checkbox', { name: 'Mood' }))
    expect(screen.queryByText('01/07/2026: New job')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Add my comments from this period (ticked habits)' }))
    expect(screen.getByText(/Comments can be personal/)).toBeInTheDocument()
    expect(screen.getByText('01/07/2026: New job')).toBeInTheDocument()
  })

  it('other dates: a wrong range is refused; the quarter before can be chosen', async () => {
    const user = userEvent.setup()
    await createHabit({ name: 'Mood', type: 'number', unit: null })
    render(<ReviewPage />)
    await user.click(await screen.findByRole('checkbox', { name: 'Mood' }))
    await user.selectOptions(screen.getByLabelText('Period'), 'quarterBefore')
    expect(screen.getByRole('article', { name: 'Review: 01/04/2026 – 30/06/2026' })).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Period'), 'custom')
    await user.clear(screen.getByLabelText('To'))
    await user.type(screen.getByLabelText('To'), '01062026')
    expect(screen.getByRole('alert')).toHaveTextContent('Write both dates as dd/mm/yyyy')
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  it('French', async () => {
    setLanguage('fr')
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Humeur', type: 'number', unit: null })
    await logMood(mood.id, [['2026-07-01', 2.5], ['2026-07-15', 3], ['2026-08-01', 4], ['2026-08-20', 5], ['2026-09-30', 6]])
    render(<ReviewPage />)
    await user.click(await screen.findByRole('checkbox', { name: 'Humeur' }))
    expect(screen.getByRole('article', { name: 'Bilan : 01/07/2026 – 30/09/2026' })).toBeInTheDocument()
    // (2.5 + 3 + 4 + 5 + 6) / 5 = 4.1
    expect(screen.getByText('4,1 par jour en moyenne · 5 jours sur 92 avec données')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Imprimer ou enregistrer en PDF' })).toBeInTheDocument()
  })
})
