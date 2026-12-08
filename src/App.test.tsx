import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import { setFeatures } from './settings/features'
import { db } from './database/db'
import { getSettingValue, putSetting } from './database/settings'
import { createEntry } from './database/entries'
import { createHabit } from './database/habits'
import { loadEmptyDayRules } from './database/emptyDayRules'

/** History is a sub-tab of Log: open Log in the main menu first. */
async function openHistory() {
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Log' }))
  await userEvent.click(screen.getByRole('button', { name: 'History' }))
}

/**
 * Whole-application tests: they check that the pages are connected to
 * the main navigation, not only that each component works on its own.
 */
/** The Edit button of a habit's card on the Log page. */
async function editButton(name: string) {
  const card = (await screen.findByText(name, { selector: 'h3, h2, p, span' })).closest('article') as HTMLElement
  return within(card).getByRole('button', { name: 'Edit' })
}

describe('App navigation', () => {
  beforeEach(async () => {
    // The app usage log has its own tests (src/appOpens); here it would add "App opened" entries.
    setFeatures({ appOpens: false })
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    db.close()
    await db.delete()
  })

  it('main menu: Log, Dashboard, CRM and a named gear; sub-tabs; the current page is marked', async () => {
    render(<App />)
    const main = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(main).getAllByRole('button').map((button) => button.textContent)).toEqual(['Log', 'Dashboard', 'CRM', 'Settings & Data'])

    // Opens on Log › Log.
    expect(await screen.findByRole('heading', { name: 'Your habits' })).toBeInTheDocument()
    expect(within(main).getByRole('button', { name: 'Log' })).toHaveAttribute('aria-current', 'page')
    const logPages = screen.getByRole('navigation', { name: 'Log pages' })
    expect(within(logPages).getByRole('button', { name: 'Log' })).toHaveAttribute('aria-current', 'page')
    expect(within(logPages).getByRole('button', { name: 'History' })).not.toHaveAttribute('aria-current')

    await userEvent.click(within(main).getByRole('button', { name: 'Dashboard' }))
    const dashboardPages = screen.getByRole('navigation', { name: 'Dashboard pages' })
    expect(within(dashboardPages).getAllByRole('button').map((button) => button.textContent)).toEqual(['Overview', 'Analysis', 'Goals', 'Review'])
    expect(within(dashboardPages).getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('navigation', { name: 'Log pages' })).not.toBeInTheDocument()
  })

  it('remembers the last sub-tab of Log and Dashboard, also after a restart; the app still opens on Log', async () => {
    const { unmount } = render(<App />)
    const main = () => screen.getByRole('navigation', { name: 'Main navigation' })
    await screen.findByRole('heading', { name: 'Your habits' })

    await userEvent.click(within(main()).getByRole('button', { name: 'Dashboard' }))
    await userEvent.click(screen.getByRole('button', { name: 'Analysis' }))
    await openHistory()
    await userEvent.click(within(main()).getByRole('button', { name: 'Dashboard' }))
    expect(await screen.findByText(/Do two of your measures move together/)).toBeInTheDocument()
    await userEvent.click(within(main()).getByRole('button', { name: 'Log' }))
    expect(screen.getByRole('button', { name: 'History' })).toHaveAttribute('aria-current', 'page')

    unmount()
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Your habits' })).toBeInTheDocument()
    await userEvent.click(within(main()).getByRole('button', { name: 'Dashboard' }))
    expect(await screen.findByText(/Do two of your measures move together/)).toBeInTheDocument()
  })

  it('without CRM and Goals: no CRM tab, no Goals sub-tab', async () => {
    setFeatures({ crm: false, goals: false })
    render(<App />)
    const main = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(main).getAllByRole('button').map((button) => button.textContent)).toEqual(['Log', 'Dashboard', 'Settings & Data'])
    await userEvent.click(within(main).getByRole('button', { name: 'Dashboard' }))
    expect(within(screen.getByRole('navigation', { name: 'Dashboard pages' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Overview', 'Analysis', 'Review'])
  })

  it('shows an entry logged on the Log page in History', async () => {
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })

    render(<App />)

    // Data Logging is the start page.
    const input = await screen.findByLabelText('Value for Water')
    await userEvent.type(input, '750{Enter}')
    expect(await screen.findByText(/^Saved for/)).toBeInTheDocument()

    await openHistory()

    expect(screen.queryByText(/will be implemented/)).not.toBeInTheDocument()
    expect(await screen.findByText('Showing 1–1 of 1 entry')).toBeInTheDocument()

    const [, body] = screen.getAllByRole('rowgroup')
    const [row] = within(body).getAllByRole('row')

    expect(row).toHaveTextContent('Water')
    expect(row).toHaveTextContent('750')
    expect(row).toHaveTextContent('ml')
  })

  it('opens the create-habit form on demand once there are habits, and closes it after creating', async () => {
    render(<App />)
    // No habit yet: the form is shown.
    expect(await screen.findByLabelText('Habit name')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '＋ Create a habit' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Habit name'), 'Water')
    await userEvent.click(screen.getByRole('button', { name: 'Create habit' }))
    expect(await screen.findByText('Habit created successfully.')).toBeInTheDocument()

    // With a habit: closed behind a button; Cancel closes it again.
    expect(screen.queryByLabelText('Habit name')).not.toBeInTheDocument()
    expect(screen.getByText('1 total habit')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '＋ Create a habit' }))
    expect(screen.getByLabelText('Habit name')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Habit name')).not.toBeInTheDocument()

    // Edit opens it with the habit's values.
    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }))
    expect(screen.getByLabelText('Habit name')).toHaveValue('Water')
  })

  it('turns on "A day with no entry counts as 0" in the habit edit form (edit only, allowed types only)', async () => {
    const gym = await createHabit({ name: 'Gym', type: 'checkbox' })
    await createHabit({ name: 'Weight', type: 'number', dailyAggregation: 'mean' })
    await createHabit({ name: 'Mood', type: 'label', labelOptions: ['Good', 'Bad'] })
    await createEntry({ habitId: gym.id, value: true, occurredStart: '2026-11-04T08:00:00.000Z', timezone: 'Europe/Paris' })

    render(<App />)
    await userEvent.click(await editButton('Gym'))

    const rule = await screen.findByRole('checkbox', { name: 'A day with no entry counts as 0' })
    expect(rule).not.toBeChecked()
    await userEvent.click(rule)
    // Default start: the day of the first entry.
    expect(screen.getByLabelText('Counts from (dd/mm/yyyy)')).toHaveValue('04/11/2026')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Habit updated successfully.')).toBeInTheDocument()
    expect(await loadEmptyDayRules()).toEqual({ [gym.id]: { from: '2026-11-04', until: null } })
    expect(await db.entries.count()).toBe(1)

    // Shown as on when edited again; turning it off removes it.
    await userEvent.click(await editButton('Gym'))
    const again = await screen.findByRole('checkbox', { name: 'A day with no entry counts as 0' })
    await waitFor(() => expect(again).toBeChecked())
    await userEvent.click(again)
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Habit updated successfully.')).toBeInTheDocument()
    expect(await loadEmptyDayRules()).toEqual({})

    // An average-value number habit explains why it is not offered; a label habit shows nothing.
    await userEvent.click(await editButton('Weight'))
    expect(await screen.findByText(/only offered when the daily value is the total/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'A day with no entry counts as 0' })).not.toBeInTheDocument()
    await userEvent.click(await editButton('Mood'))
    expect(screen.queryByRole('checkbox', { name: 'A day with no entry counts as 0' })).not.toBeInTheDocument()
    expect(screen.queryByText(/only offered when the daily value is the total/)).not.toBeInTheDocument()

    // The create form does not offer it.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: '＋ Create a habit' }))
    expect(screen.queryByRole('checkbox', { name: 'A day with no entry counts as 0' })).not.toBeInTheDocument()
  })

  it('refuses an invalid start date for the rule and saves nothing', async () => {
    const gym = await createHabit({ name: 'Gym', type: 'checkbox' })
    render(<App />)
    await userEvent.click(await editButton('Gym'))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'A day with no entry counts as 0' }))
    const from = screen.getByLabelText('Counts from (dd/mm/yyyy)')
    await userEvent.clear(from)
    await userEvent.type(from, '31/02/2026')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/as dd\/mm\/yyyy/)).toBeInTheDocument()
    expect(await loadEmptyDayRules()).toEqual({})
    expect((await db.habits.get(gym.id))?.name).toBe('Gym')
  })

  it('does not show "App opened" on Data Logging (the app fills it), and moves other habits past it', async () => {
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    const opened = await createHabit({ name: 'App opened', type: 'number', unit: null })
    const steps = await createHabit({ name: 'Steps', type: 'number', unit: 'steps' })
    await putSetting('appOpens.habitId', opened.id)

    render(<App />)

    expect(await screen.findByLabelText('Value for Water')).toBeInTheDocument()
    expect(screen.getByLabelText('Value for Steps')).toBeInTheDocument()
    expect(screen.queryByLabelText('Value for App opened')).not.toBeInTheDocument()
    expect(screen.queryByText('App opened')).not.toBeInTheDocument()
    expect(screen.getByText('2 total habits')).toBeInTheDocument()

    // Steps moves past Water; the hidden habit keeps its place in the saved order.
    await userEvent.click(screen.getByRole('button', { name: 'Move Steps up' }))
    expect(await screen.findByText('Habit order saved.')).toBeInTheDocument()
    const order = (await db.habits.toArray()).sort((a, b) => a.sortOrder - b.sortOrder).map((habit) => habit.id)
    expect(order).toEqual([steps.id, opened.id, water.id])
  })

  it('shows the empty state on the Personal Data Log page without entries', async () => {
    render(<App />)

    await openHistory()

    expect(
      await screen.findByText('No entries yet. Log your first entry on the Log page.'),
    ).toBeInTheDocument()
  })

  it('opens the Settings & Data page', async () => {
    render(<App />)

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))

    expect(screen.getByRole('button', { name: 'Download backup (JSON)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Display timezone' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Paste habit entries from a spreadsheet' })).toBeInTheDocument()
  })

  it('shows the log in the display timezone chosen in Settings', async () => {
    const water = await createHabit({ name: 'Water', type: 'number' })
    // 23:00 UTC = 08:00 the next day in Tokyo, 00:00 the next day in Paris
    await createEntry({
      habitId: water.id,
      value: 1,
      occurredStart: '2026-11-08T23:00:00.000Z',
      timezone: 'Asia/Tokyo',
    })

    render(<App />)

    await openHistory()
    const [, body] = await screen.findAllByRole('rowgroup')
    expect(within(body).getByRole('row')).toHaveTextContent('08:00')
    expect(screen.getByText(/Times shown in the timezone where each entry happened/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    await userEvent.click(screen.getByLabelText(/Always one timezone/))

    const zone = screen.getByLabelText('Timezone')
    await userEvent.clear(zone)
    await userEvent.type(zone, 'Europe/Paris')
    await userEvent.click(screen.getByRole('button', { name: 'Save display timezone' }))

    expect(await screen.findByText('Display timezone saved.')).toBeInTheDocument()
    expect((await db.settings.get('displayTimezone'))?.value).toBe('Europe/Paris')

    await openHistory()

    expect(await screen.findByText(/Times shown in Europe\/Paris/)).toBeInTheDocument()
    const [, newBody] = screen.getAllByRole('rowgroup')
    const row = within(newBody).getByRole('row')
    expect(row).toHaveTextContent('Mon 9 Nov 2026')
    expect(row).toHaveTextContent('00:00')
    expect(row).toHaveTextContent('recorded in Asia/Tokyo')
  })

  it('edits, deletes and restores an entry from the Personal Data Log page', async () => {
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })

    render(<App />)

    await userEvent.type(await screen.findByLabelText('Value for Water'), '500{Enter}')
    await screen.findByText(/^Saved for/)

    await openHistory()
    await userEvent.click(await screen.findByRole('button', { name: /^Edit Water/ }))

    const value = screen.getByLabelText('Value (ml)')
    await userEvent.clear(value)
    await userEvent.type(value, '600')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Entry updated.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^Delete Water/ }))
    await userEvent.click(within(screen.getByRole('group', { name: /^Delete Water · / })).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('No entries yet. Log your first entry on the Log page.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Showing 1–1 of 1 entry')).toBeInTheDocument()
    expect(screen.getByText('600')).toBeInTheDocument()
  })

  it('edits the start and end of a session logged with "Log a past session"', async () => {
    await createHabit({ name: 'Reading', type: 'stopwatch' })

    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Log a past session' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save session' }))
    await screen.findByText(/^Saved a 1 h 00 min session/)

    await openHistory()
    await userEvent.click(await screen.findByRole('button', { name: /^Edit Reading/ }))

    expect(screen.getByLabelText('Start: time (24-hour)')).toBeInTheDocument()
    expect(screen.getByLabelText('End: time (24-hour)')).toBeInTheDocument()
  })

  it('offers a plain start and stop stopwatch without pause', async () => {
    await createHabit({ name: 'Reading', type: 'stopwatch' })

    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Start stopwatch' }))

    expect(await screen.findByRole('button', { name: 'Stop and save' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel timer' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument()
  })

  it('asks on the card before cancelling a running stopwatch', async () => {
    await createHabit({ name: 'Reading', type: 'stopwatch' })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Start stopwatch' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel timer' }))
    expect(screen.getByText('Cancel the running stopwatch for "Reading"? No entry will be saved.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Keep it running' }))
    expect(screen.getByRole('button', { name: 'Stop and save' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel timer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel the timer' }))
    expect(await screen.findByText('Stopwatch cancelled: Reading.')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Start stopwatch' })).toBeInTheDocument()
  })

  it('restores a deleted habit and a deleted entry from Settings & Data', async () => {
    const water = await createHabit({ name: 'Water', type: 'number' })
    await createHabit({ name: 'Gym', type: 'checkbox' })
    await createEntry({ habitId: water.id, value: 7, occurredStart: '2026-11-09T08:00:00.000Z' })
    render(<App />)

    // Delete the Gym habit on Data Logging.
    await screen.findByText('Gym')
    const gymCard = screen.getByText('Gym').closest('article') as HTMLElement
    await userEvent.click(within(gymCard).getByRole('button', { name: 'Delete' }))
    // Asked on the card; "Keep it" has the focus, so Enter by mistake keeps the habit.
    expect(within(gymCard).getByText(/^Delete "Gym"\? Its existing entries will be preserved/)).toBeInTheDocument()
    expect(within(gymCard).getByRole('button', { name: 'Keep it' })).toHaveFocus()
    await userEvent.click(within(gymCard).getByRole('button', { name: 'Keep it' }))
    expect(screen.getByText('Gym')).toBeInTheDocument()
    await userEvent.click(within(gymCard).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(gymCard).getByRole('button', { name: 'Confirm delete' }))
    await screen.findByText('Habit deleted.')
    expect(screen.queryByText('Gym')).not.toBeInTheDocument()

    // Delete the Water entry in the Personal Data Log.
    await openHistory()
    await userEvent.click(await screen.findByRole('button', { name: /^Delete Water/ }))
    await userEvent.click(within(screen.getByRole('group', { name: /^Delete Water · / })).getByRole('button', { name: 'Delete' }))
    await screen.findByText('No entries yet. Log your first entry on the Log page.')

    // Restore both in Settings & Data.
    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    // Deleted data is a closed section until the user opens it.
    const deletedSection = (await screen.findByText('Deleted data', { selector: 'summary span' })).closest('details')
    expect(deletedSection?.open).toBe(false)
    await userEvent.click(screen.getByText('Deleted data', { selector: 'summary span' }))
    expect(deletedSection?.open).toBe(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Restore habit Gym' }))
    await userEvent.click(within(screen.getByRole('group', { name: /^Restore habit Gym/ })).getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restored: Gym.')
    await userEvent.click(screen.getByRole('button', { name: /^Restore entry Water/ }))
    await userEvent.click(within(screen.getByRole('group', { name: /^Restore Water/ })).getByRole('button', { name: 'Restore' }))
    await screen.findByText(/^Restored: Water/)

    await openHistory()
    expect(await screen.findByText('Showing 1–1 of 1 entry')).toBeInTheDocument()

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Log' }))
    expect(await screen.findByText('Gym')).toBeInTheDocument()

    vi.restoreAllMocks()
  })

  it('restores a backup from Settings & Data into an empty database', async () => {
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    await createEntry({ habitId: water.id, value: 750, occurredStart: '2026-11-09T08:00:00.000Z' })

    const { createBackup, serializeBackup } = await import('./backup/backup')
    const text = serializeBackup(await createBackup())

    await db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) {
        await table.clear()
      }
    })

    render(<App />)

    expect(await screen.findByText(/^No habits yet\. Create your first one in the "Create a habit" form/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    await userEvent.upload(
      screen.getByLabelText('Backup file (.json)'),
      new File([text], 'pda-backup.json', { type: 'application/json' }),
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Restore 2 records' }))
    expect(await screen.findByText('Restored 2 records.')).toBeInTheDocument()

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Log' }))
    expect(await screen.findByLabelText('Value for Water')).toBeInTheDocument()

    await openHistory()
    expect(await screen.findByText('Showing 1–1 of 1 entry')).toBeInTheDocument()
    expect(screen.getByText('750')).toBeInTheDocument()
  })

  it('shows the sleep logger after the habits by default; ↑ ↓ move it and the place is saved (synced)', async () => {
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    await createHabit({ name: 'Reading', type: 'checkbox' })
    const { unmount } = render(<App />)
    const list = (await screen.findByRole('heading', { name: 'Your habits' })).closest('section')!
    await within(list).findByRole('article', { name: 'Sleep' })
    const order = () => within(list).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
    expect(order()).toEqual(['Water', 'Reading', 'Sleep'])
    expect(within(list).getByRole('button', { name: 'Move Sleep down' })).toBeDisabled()

    await userEvent.click(within(list).getByRole('button', { name: 'Move Sleep up' }))
    await userEvent.click(within(list).getByRole('button', { name: 'Move Sleep up' }))
    expect(order()).toEqual(['Sleep', 'Water', 'Reading'])
    expect(within(list).getByRole('button', { name: 'Move Sleep up' })).toBeDisabled()
    expect(await getSettingValue('logging.sleepPlace')).toBe('0')

    // Kept after a restart; not shown among archived habits.
    unmount()
    render(<App />)
    const again = (await screen.findByRole('heading', { name: 'Your habits' })).closest('section')!
    await within(again).findByRole('article', { name: 'Sleep' })
    expect(within(again).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Sleep', 'Water', 'Reading'])
    await userEvent.click(within(again).getByRole('button', { name: 'Show archived' }))
    expect(within(again).queryByRole('article', { name: 'Sleep' })).not.toBeInTheDocument()
  })

  it('logs sleep on the Log page and shows it in History', async () => {
    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Log sleep' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save sleep' }))
    expect(await screen.findByText(/^Saved: .* \(8 h 00 min in bed\)\.$/)).toBeInTheDocument()
    expect(await db.sleepSessions.count()).toBe(1)

    await openHistory()
    expect(await screen.findByText('8 h 00 min in bed')).toBeInTheDocument()
  })

  it('creates a number habit with a daily average and a target', async () => {
    render(<App />)

    await userEvent.type(await screen.findByLabelText('Habit name'), 'Weight')
    await userEvent.type(screen.getByLabelText('Unit (optional)'), 'kg')
    await userEvent.selectOptions(screen.getByLabelText('Daily value'), 'mean')
    await userEvent.type(screen.getByLabelText('Daily target (optional)'), '72,5')
    await userEvent.click(screen.getByRole('button', { name: 'Create habit' }))

    expect(await screen.findByText('Habit created successfully.')).toBeInTheDocument()
    expect(screen.getByText(/daily average · target 72.5 kg/)).toBeInTheDocument()
    expect((await db.habits.toArray())[0]).toMatchObject({ dailyAggregation: 'mean', target: 72.5 })
  })

  it('refuses a target that is not a number', async () => {
    render(<App />)

    await userEvent.type(await screen.findByLabelText('Habit name'), 'Water')
    await userEvent.type(screen.getByLabelText('Daily target (optional)'), 'lots')
    await userEvent.click(screen.getByRole('button', { name: 'Create habit' }))

    expect(await screen.findByText('The target must be a number, for example 2.5 or 2,5.')).toBeInTheDocument()
    expect(await db.habits.count()).toBe(0)
  })

  it('has no sleep targets in Settings & Data any more (goals replaced them); stored ones are kept', async () => {
    await putSetting('target.bedtime', '23:00')
    render(<App />)

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    expect(await screen.findByRole('heading', { name: 'Settings & Data' })).toBeInTheDocument()
    expect(screen.queryByText('Sleep targets')).not.toBeInTheDocument()
    expect(await db.settings.get('target.bedtime')).toMatchObject({ value: '23:00', deletedAt: null })
  })

  it('opens the Dashboard through the navigation and shows logged sleep', async () => {
    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Log sleep' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save sleep' }))
    await screen.findByText(/^Saved: /)

    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }))

    // The Dashboard computes every metric on first load; allow for a busy
    // machine (the default 1 s wait failed when tests ran under load).
    const sleep = await screen.findByRole('region', { name: 'Sleep duration' }, { timeout: 5000 })
    expect(within(sleep).getByText('Nights with data', { selector: 'dt' }).nextSibling).toHaveTextContent('1')
    expect(screen.queryByText(/will be implemented/)).not.toBeInTheDocument()
  })

  it('exports data from Settings & Data', async () => {
    const water = await createHabit({ name: 'Water', type: 'number' })
    await createEntry({ habitId: water.id, value: 1, occurredStart: '2026-11-09T08:00:00.000Z' })
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    render(<App />)

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Download export' }))

    expect(await screen.findByText(/^Export downloaded: 1 habit entries/)).toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('imports a Health Connect export and shows the nights on the Dashboard', async () => {
    const { buildHealthConnectDb } = await import('./import/testHealthConnect')
    const bytes = await buildHealthConnectDb([
      { start: '2026-11-08T22:00:00.000Z', end: '2026-11-09T06:00:00.000Z' },
    ])

    render(<App />)

    await userEvent.click(screen.getByRole('button', { name: 'Settings & Data' }))
    await userEvent.upload(
      await screen.findByLabelText('Health Connect export (.zip)'),
      new File([bytes as BlobPart], 'health_connect_export.db'),
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Import 1 sleep session' }))
    expect(await screen.findByText('Imported 1 sleep session.')).toBeInTheDocument()

    await openHistory()
    expect(await screen.findByText('Health Connect')).toBeInTheDocument()
  })
})
