import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CHECK_INS_STORAGE_KEY, loadCheckInSettings, newReminder, saveCheckInSettings } from '../checkIns/checkInSettings'
import { db } from '../database/db'
import { createHabit } from '../database/habits'

// The Android plugin is replaced by a fake: no notifications in tests.
const plugin = vi.hoisted(() => ({
  configureCheckIns: vi.fn(),
  requestNotificationPermission: vi.fn(),
  showCheckInNow: vi.fn(),
  readTapLines: vi.fn(),
  removeTapLines: vi.fn(),
  openPhoneSettings: vi.fn(),
  notificationPermission: vi.fn(),
  clearCheckInsOnPhone: vi.fn(),
}))
vi.mock('../checkIns/checkInPlugin', () => plugin)

import { CheckInPanel } from './CheckInPanel'

beforeEach(async () => {
  await db.delete()
  await db.open()
  plugin.configureCheckIns.mockResolvedValue(Date.UTC(2026, 11, 3, 19, 0))
  plugin.requestNotificationPermission.mockResolvedValue('granted')
  plugin.showCheckInNow.mockResolvedValue(true)
  plugin.readTapLines.mockResolvedValue([])
  plugin.removeTapLines.mockResolvedValue(undefined)
})

afterEach(async () => {
  cleanup()
  vi.clearAllMocks()
  localStorage.removeItem(CHECK_INS_STORAGE_KEY)
  db.close()
  await db.delete()
})

const v1 = (fields: object) => localStorage.setItem(CHECK_INS_STORAGE_KEY, JSON.stringify(fields))

describe('CheckInPanel (Settings & Data, Android)', () => {
  it('off by default; lists the reminders set in the habits; turning on asks for notifications and sends them to the phone', async () => {
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    const pill = await createHabit({ name: 'Medication', type: 'checkbox' })
    saveCheckInSettings({
      enabled: false,
      reminders: [
        { ...newReminder(mood.id, 'm1'), times: ['20:15', '08:30'] },
        { ...newReminder(mood.id, 'm2'), schedule: { kind: 'weekdays', days: [1, 4] }, numberValues: [1, 5] },
        { ...newReminder(pill.id, 'p1'), times: ['12:00'], schedule: { kind: 'monthDays', days: [1, 15] } },
      ],
    })
    render(<CheckInPanel onDataChanged={() => {}} />)

    const toggle = await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' })
    expect(toggle).not.toBeChecked()
    expect(screen.getByText('Mood: 2 reminders')).toBeInTheDocument()
    expect(screen.getByText(/08:30, 20:15, every day · buttons: 1 2 3 4 5/)).toBeInTheDocument()
    expect(screen.getByText(/20:00, on Mon, Thu · buttons: 1 5/)).toBeInTheDocument()
    expect(screen.getByText('Medication: 1 reminder')).toBeInTheDocument()
    expect(screen.getByText(/12:00, on day 1, 15 of the month · buttons: Done/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show reminder/ })).not.toBeInTheDocument()

    await user.click(toggle)
    expect(plugin.requestNotificationPermission).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(/Check-ins are on\. Next check-in: 03\/12\/2026/)).toBeInTheDocument()
    expect(toggle).toBeChecked()
    const config = plugin.configureCheckIns.mock.calls[0][0]
    expect(config.enabled).toBe(true)
    expect(config.items.map((item: { reminderId: string; buttons: unknown[] }) => [item.reminderId, item.buttons.length])).toEqual([['m1', 5], ['m2', 2], ['p1', 1]])
    expect(loadCheckInSettings().enabled).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Show reminder 2 now (Mood)' }))
    expect(plugin.showCheckInNow).toHaveBeenCalledWith('m2')
  })

  it('turning off cancels every check-in but keeps the reminders; turning on again restores them', async () => {
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    saveCheckInSettings({ enabled: true, reminders: [newReminder(mood.id, 'm1')] })
    render(<CheckInPanel onDataChanged={() => {}} />)

    const toggle = await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' })
    await user.click(toggle)
    expect(await screen.findByText('Saved. Check-ins are off on this device; no more notifications.')).toBeInTheDocument()
    expect(plugin.configureCheckIns.mock.calls[0][0].enabled).toBe(false)
    expect(loadCheckInSettings()).toEqual({ enabled: false, reminders: [newReminder(mood.id, 'm1')] })

    await user.click(toggle)
    expect(await screen.findByText(/Check-ins are on/)).toBeInTheDocument()
    expect(plugin.configureCheckIns.mock.calls[1][0]).toMatchObject({ enabled: true, items: [{ reminderId: 'm1' }] })
  })

  it('notifications refused: check-ins stay off and the panel explains', async () => {
    const user = userEvent.setup()
    plugin.requestNotificationPermission.mockResolvedValue('denied')
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    saveCheckInSettings({ enabled: false, reminders: [newReminder(mood.id, 'm1')] })
    render(<CheckInPanel onDataChanged={() => {}} />)

    await user.click(await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' }))
    expect(await screen.findByText(/Notifications are not allowed for this app/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open notification settings' })).toBeInTheDocument()
    expect(plugin.configureCheckIns).not.toHaveBeenCalled()
    expect(loadCheckInSettings().enabled).toBe(false)
  })

  it('no reminder yet: says where to add one; turning on still works', async () => {
    const user = userEvent.setup()
    plugin.configureCheckIns.mockResolvedValue(null)
    await createHabit({ name: 'Mood', type: 'number', unit: null })
    render(<CheckInPanel onDataChanged={() => {}} />)

    expect(await screen.findByText(/No reminder yet: open a habit's edit form/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Send check-in notifications on this device' }))
    expect(await screen.findByText('Check-ins are on. No reminder is set yet.')).toBeInTheDocument()
  })

  it('settings saved before the update (one item per habit) still show, each as an "every day" reminder', async () => {
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    v1({
      enabled: true,
      items: [
        { habitId: mood.id, times: ['08:00', '20:00'], numberValues: [1, 2, 3, 4, 5], labelChoices: [] },
        { habitId: water.id, times: ['10:00'], numberValues: [250, 500, 750, 1000, 1500], labelChoices: [] },
      ],
    })
    render(<CheckInPanel onDataChanged={() => {}} />)

    expect(await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' })).toBeChecked()
    expect(screen.getByText('Mood: 1 reminder')).toBeInTheDocument()
    expect(screen.getByText(/08:00, 20:00, every day · buttons: 1 2 3 4 5/)).toBeInTheDocument()
    expect(screen.getByText(/10:00, every day · buttons: 250 500 750 1,000 1,500/)).toBeInTheDocument()
    // Only shown, not rewritten: nothing sent to the phone, the stored text unchanged.
    expect(plugin.configureCheckIns).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(CHECK_INS_STORAGE_KEY) ?? '')).not.toHaveProperty('version')
  })

  it('taps that cannot be saved are listed and can be saved into a chosen habit', async () => {
    const user = userEvent.setup()
    await createHabit({ name: 'Mood', type: 'number', unit: null })
    const energy = await createHabit({ name: 'Energy', type: 'number', unit: null })
    const lost = JSON.stringify({ id: 'lost', at: Date.UTC(2026, 11, 3, 19, 0), timezone: 'Europe/Paris', habitId: 'deleted-habit', value: 4 })
    let lines = [lost]
    plugin.readTapLines.mockImplementation(async () => [...lines])
    plugin.removeTapLines.mockImplementation(async (remove: string[]) => {
      lines = lines.filter((line) => !remove.includes(line))
    })
    const onDataChanged = vi.fn()
    render(<CheckInPanel onDataChanged={onDataChanged} />)

    expect(await screen.findByText('1 check-in could not be saved')).toBeInTheDocument()
    expect(screen.getByText(/03\/12\/2026 20:00: 4 \(its habit no longer exists\)/)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Habit to save them into'), 'Energy')
    await user.click(screen.getByRole('button', { name: 'Save them into Energy' }))
    expect(await screen.findByText('1 check-in saved.')).toBeInTheDocument()
    expect((await db.entries.toArray()).map((entry) => entry.habitId)).toEqual([energy.id])
    expect(lines).toEqual([])
    expect(onDataChanged).toHaveBeenCalled()
  })
})
