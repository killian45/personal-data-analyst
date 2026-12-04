import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CHECK_INS_STORAGE_KEY, loadCheckInSettings } from '../checkIns/checkInSettings'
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

const row = (index: number) => screen.getByRole('group', { name: new RegExp(`^Check-in ${index}`) })

async function addHabit(user: ReturnType<typeof userEvent.setup>, index: number, habit: string, times: string[]) {
  await user.click(screen.getByRole('button', { name: 'Add a habit' }))
  const group = row(index)
  await user.selectOptions(within(group).getByLabelText('Habit to log'), habit)
  for (const [timeIndex, time] of times.entries()) {
    if (timeIndex > 0) await user.click(within(group).getByRole('button', { name: 'Add a time' }))
    const input = within(group).getByLabelText(`Check-in time ${timeIndex + 1}`)
    await user.clear(input)
    await user.type(input, time.replace(':', ''))
  }
  return group
}

describe('CheckInPanel (Settings & Data, Android)', () => {
  it('off by default; several habits with their own times; turning on asks for notifications', async () => {
    const user = userEvent.setup()
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    const pill = await createHabit({ name: 'Medication', type: 'checkbox' })
    render(<CheckInPanel onDataChanged={vi.fn()} />)

    const enabled = await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' })
    expect(enabled).not.toBeChecked()
    expect(screen.getByText(/No habit yet/)).toBeInTheDocument()
    await user.click(enabled)
    await addHabit(user, 1, 'Mood', ['08:30', '20:15'])
    const second = await addHabit(user, 2, 'Medication', ['12:00'])
    expect(within(second).getByText(/one button, "Done"/)).toBeInTheDocument()
    expect(within(second).getByRole('option', { name: 'Mood' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))

    expect(plugin.requestNotificationPermission).toHaveBeenCalledTimes(1)
    expect(plugin.configureCheckIns).toHaveBeenCalledWith({
      enabled: true,
      channelName: 'Check-ins',
      items: [
        {
          habitId: mood.id,
          times: ['08:30', '20:15'],
          buttons: [1, 2, 3, 4, 5].map((value) => ({ label: String(value), value })),
          title: 'Check-in: Mood',
          text: 'Tap a value to log it now.',
        },
        { habitId: pill.id, times: ['12:00'], buttons: [{ label: 'Done', value: true }], title: 'Check-in: Medication', text: 'Tap Done to log it now.' },
      ],
    })
    expect(await screen.findByRole('status')).toHaveTextContent(/^Saved\. Next check-in: \d{2}\/\d{2}\/2026 \d{2}:\d{2}\.$/)
    expect(loadCheckInSettings()).toMatchObject({ enabled: true, items: [{ habitId: mood.id, times: ['08:30', '20:15'] }, { habitId: pill.id, times: ['12:00'] }] })

    await user.click(screen.getByRole('button', { name: 'Show the Medication check-in now' }))
    expect(plugin.showCheckInNow).toHaveBeenCalledWith(pill.id)
  })

  it('notifications refused: check-ins stay off and the panel explains', async () => {
    plugin.requestNotificationPermission.mockResolvedValue('denied')
    const user = userEvent.setup()
    await createHabit({ name: 'Mood', type: 'number', unit: null })
    render(<CheckInPanel onDataChanged={vi.fn()} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' }))
    await addHabit(user, 1, 'Mood', ['20:00'])
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications are not allowed')
    expect(plugin.configureCheckIns).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }))
    expect(loadCheckInSettings().enabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Open notification settings' })).toBeInTheDocument()
  })

  it('turning on with no habit is refused; an error names the habit it is about', async () => {
    const user = userEvent.setup()
    await createHabit({ name: 'Mood', type: 'number', unit: null })
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    render(<CheckInPanel onDataChanged={vi.fn()} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' }))
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Add at least one habit, or untick the switch.')

    await addHabit(user, 1, 'Mood', ['08:00'])
    const water = await addHabit(user, 2, 'Water', ['10:00', '10:00'])
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Check-in 2: Water: Each time can be used only once.')
    expect(plugin.configureCheckIns).not.toHaveBeenCalled()

    await user.click(within(water).getByRole('button', { name: 'Remove Water from the check-ins' }))
    expect(screen.queryByRole('group', { name: /^Check-in 2/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))
    expect(plugin.configureCheckIns).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ times: ['08:00'] })] }))
  })

  it('custom button values for a number habit; an empty value is refused', async () => {
    const user = userEvent.setup()
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    render(<CheckInPanel onDataChanged={vi.fn()} />)
    await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' })
    const group = await addHabit(user, 1, 'Water', ['10:00'])
    await user.clear(within(group).getByLabelText('Value of button 1'))
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Check-in 1: Water: Each button needs a number')
    expect(plugin.configureCheckIns).not.toHaveBeenCalled()

    await user.type(within(group).getByLabelText('Value of button 1'), '0,5')
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))
    expect(plugin.configureCheckIns).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, items: [expect.objectContaining({ buttons: expect.arrayContaining([{ label: '0.5', value: 0.5 }]) })] }),
    )
    expect(plugin.requestNotificationPermission).not.toHaveBeenCalled()
  })

  it('a label habit: its labels become the buttons (five at most)', async () => {
    const user = userEvent.setup()
    await createHabit({ name: 'Feeling', type: 'label', labelOptions: ['Great', 'Good', 'OK', 'Low', 'Bad', 'Awful'] })
    render(<CheckInPanel onDataChanged={vi.fn()} />)
    await screen.findByRole('checkbox', { name: 'Send check-in notifications on this device' })
    const group = await addHabit(user, 1, 'Feeling', ['19:00'])
    expect(within(group).queryByLabelText('Value of button 1')).not.toBeInTheDocument()
    await user.click(within(group).getByRole('checkbox', { name: 'Good' }))
    await user.click(within(group).getByRole('checkbox', { name: 'Low' }))
    await user.click(screen.getByRole('button', { name: 'Save check-in settings' }))
    expect(plugin.configureCheckIns).toHaveBeenCalledWith(
      expect.objectContaining({ items: [expect.objectContaining({ buttons: [{ label: 'Good', value: 'Good' }, { label: 'Low', value: 'Low' }] })] }),
    )
  })

  it('settings from the first version (one habit) are shown as the first habit of the list', async () => {
    const mood = await createHabit({ name: 'Mood', type: 'number', unit: null })
    localStorage.setItem(CHECK_INS_STORAGE_KEY, JSON.stringify({ enabled: true, habitId: mood.id, times: ['20:00'], numberValues: [1, 2, 3, 4, 5], labelChoices: [] }))
    render(<CheckInPanel onDataChanged={vi.fn()} />)
    const group = await screen.findByRole('group', { name: 'Check-in 1: Mood' })
    expect(within(group).getByLabelText('Check-in time 1')).toHaveValue('20:00')
    expect(within(group).getByRole('button', { name: 'Show the Mood check-in now' })).toBeInTheDocument()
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
