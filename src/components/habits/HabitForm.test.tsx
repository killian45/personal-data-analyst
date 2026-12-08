import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { newReminder } from '../../checkIns/checkInSettings'
import type { CheckInReminder } from '../../checkIns/checkInSettings'
import type { Habit } from '../../database/types'
import { setLanguage } from '../../i18n'

import { HabitForm } from './HabitForm'
import { INITIAL_FORM } from './habitTypes'
import type { HabitFormValues } from './habitTypes'

/** Habit form → "Reminders on this device" (batch 2026-12-07 phase 5). Made-up habits only. */

afterEach(() => {
  cleanup()
  setLanguage('en')
})

const mood = { id: 'mood', name: 'Mood', type: 'number', unit: null, archived: false, deletedAt: null, labelOptions: null, color: '#2563eb', dailyAggregation: 'mean', target: null } as unknown as Habit

function Harness({
  available = true,
  start = [],
  others = [],
  checkInsOn = true,
  form: initialForm = { ...INITIAL_FORM, name: 'Mood', type: 'number', dailyAggregation: 'mean' },
  onSubmit = () => {},
  onReminders = () => {},
}: {
  available?: boolean
  start?: CheckInReminder[]
  others?: CheckInReminder[]
  checkInsOn?: boolean
  form?: HabitFormValues
  onSubmit?: () => void
  onReminders?: (reminders: CheckInReminder[]) => void
}) {
  const [form, setForm] = useState<HabitFormValues>(initialForm)
  const [reminders, setReminders] = useState(start)
  return (
    <HabitForm
      form={form}
      setForm={setForm}
      editingHabit={mood}
      saving={false}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      onCancel={() => {}}
      reminders={{
        available,
        reminders,
        onChange: (next) => {
          setReminders(next)
          onReminders(next)
        },
        others,
        checkInsOn,
        today: '2026-12-07',
      }}
    />
  )
}

const section = () => screen.getByRole('group', { name: 'Reminders on this device' })
const editor = (index: number) => within(section()).getByRole('group', { name: `Reminder ${index}` })
const last = <T,>(mock: { mock: { calls: T[][] } }) => mock.mock.calls[mock.mock.calls.length - 1][0]

async function setTime(user: ReturnType<typeof userEvent.setup>, box: HTMLElement, index: number, time: string) {
  const input = within(box).getByLabelText(`Check-in time ${index}`)
  await user.clear(input)
  await user.type(input, time.replace(':', ''))
}

describe('HabitForm reminders', () => {
  it('in the browser: only a short note; text and stopwatch habits: nothing', () => {
    render(<Harness available={false} />)
    expect(screen.getByText('Reminders (check-in notifications) are set in the Android app.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Reminders on this device' })).not.toBeInTheDocument()
    cleanup()
    render(<Harness form={{ ...INITIAL_FORM, name: 'Diary', type: 'text' }} />)
    expect(screen.queryByText(/Reminders/)).not.toBeInTheDocument()
  })

  it('lists existing reminders with Edit and Remove; a second one with other times and days is added, "New reminder" stays below', async () => {
    const user = userEvent.setup()
    const onReminders = vi.fn()
    render(<Harness start={[{ ...newReminder('mood', 'r1'), times: ['20:00'] }]} onReminders={onReminders} />)

    expect(within(section()).getByText(/20:00, every day · buttons: 1 2 3 4 5/)).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: 'Edit reminder 1' })).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: 'Remove reminder 1' })).toBeInTheDocument()

    await user.click(within(section()).getByRole('button', { name: 'New reminder' }))
    const box = editor(2)
    await setTime(user, box, 1, '08:00')
    await user.click(within(box).getByRole('button', { name: 'Add a time' }))
    await setTime(user, box, 2, '13:30')
    await user.selectOptions(within(box).getByLabelText('Repeat'), 'On chosen days of the week')
    await user.click(within(box).getByRole('checkbox', { name: 'Monday' }))
    await user.click(within(box).getByRole('checkbox', { name: 'Thursday' }))
    await user.selectOptions(within(box).getByLabelText('Number of buttons'), '2')
    expect(within(box).getAllByLabelText(/Value of button/)).toHaveLength(2)
    await user.clear(within(box).getByLabelText('Value of button 2'))
    await user.type(within(box).getByLabelText('Value of button 2'), '5')
    await user.click(within(box).getByRole('button', { name: 'Done' }))

    const saved = last(onReminders)
    expect(saved).toHaveLength(2)
    expect(saved[1]).toMatchObject({ habitId: 'mood', times: ['08:00', '13:30'], schedule: { kind: 'weekdays', days: [1, 4] }, numberValues: [1, 5] })
    expect(within(section()).getByText(/08:00, 13:30, on Mon, Thu · buttons: 1 5/)).toBeInTheDocument()
    // "New reminder" comes after the list.
    const list = within(section()).getByRole('list')
    const button = within(section()).getByRole('button', { name: 'New reminder' })
    expect(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(section()).getByText('Reminder changes are saved when you save the habit.')).toBeInTheDocument()
  })

  it('every 2 days, every 3 weeks on Sunday, the 1st and 15th: saved as typed; the form says a missing day is skipped', async () => {
    const user = userEvent.setup()
    const onReminders = vi.fn()
    render(<Harness onReminders={onReminders} />)

    await user.click(screen.getByRole('button', { name: 'New reminder' }))
    await user.selectOptions(within(editor(1)).getByLabelText('Repeat'), 'Every few days')
    expect(within(editor(1)).getByLabelText('Starting on (dd/mm/yyyy)')).toHaveValue('07/12/2026')
    await user.click(within(editor(1)).getByRole('button', { name: 'Done' }))
    expect(last(onReminders)[0].schedule).toEqual({ kind: 'everyNDays', every: 2, from: '2026-12-07' })

    await user.click(screen.getByRole('button', { name: 'New reminder' }))
    const weeks = editor(2)
    await user.selectOptions(within(weeks).getByLabelText('Repeat'), 'Every few weeks')
    await user.clear(within(weeks).getByLabelText('Every how many weeks (1–12)'))
    await user.type(within(weeks).getByLabelText('Every how many weeks (1–12)'), '3')
    await user.click(within(weeks).getByRole('checkbox', { name: 'Sunday' }))
    await user.click(within(weeks).getByRole('button', { name: 'Done' }))
    expect(last(onReminders)[1].schedule).toEqual({ kind: 'everyNWeeks', every: 3, days: [7], from: '2026-12-07' })

    await user.click(screen.getByRole('button', { name: 'New reminder' }))
    const month = editor(3)
    await user.selectOptions(within(month).getByLabelText('Repeat'), 'On chosen days of the month')
    expect(within(month).getByText(/A day a month does not have \(for example the 31st/)).toBeInTheDocument()
    await user.type(within(month).getByLabelText('Days of the month (for example 1, 15)'), '1, 40')
    await user.click(within(month).getByRole('button', { name: 'Done' }))
    expect(within(month).getByRole('alert')).toHaveTextContent('Days of the month: whole numbers from 1 to 31')
    await user.clear(within(month).getByLabelText('Days of the month (for example 1, 15)'))
    await user.type(within(month).getByLabelText('Days of the month (for example 1, 15)'), '15, 1')
    await user.click(within(month).getByRole('button', { name: 'Done' }))
    expect(last(onReminders)[2].schedule).toEqual({ kind: 'monthDays', days: [1, 15] })
    expect(screen.getByText(/on day 1, 15 of the month/)).toBeInTheDocument()
  })

  it('edit, cancel and remove; four reminders at most; Enter in a reminder box does not save the habit', async () => {
    const user = userEvent.setup()
    const onReminders = vi.fn()
    const onSubmit = vi.fn()
    const four = ['a', 'b', 'c', 'd'].map((id, index) => ({ ...newReminder('mood', id), times: [`0${index + 6}:00`] }))
    render(<Harness start={four} onReminders={onReminders} onSubmit={onSubmit} />)

    expect(screen.queryByRole('button', { name: 'New reminder' })).not.toBeInTheDocument()
    expect(screen.getByText('Four reminders per habit at most.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit reminder 2' }))
    await setTime(user, editor(2), 1, '21:45')
    await user.type(within(editor(2)).getByLabelText('Check-in time 1'), '{Enter}')
    expect(onSubmit).not.toHaveBeenCalled()
    await user.click(within(editor(2)).getByRole('button', { name: 'Cancel' }))
    expect(onReminders).not.toHaveBeenCalled()
    expect(screen.getByText(/07:00, every day/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove reminder 1' }))
    expect(last(onReminders).map((item: CheckInReminder) => item.id)).toEqual(['b', 'c', 'd'])
    expect(screen.getByRole('button', { name: 'New reminder' })).toBeInTheDocument()
  })

  it('reminders for eight habits at most on this device; check-ins off is explained', async () => {
    const user = userEvent.setup()
    const others = Array.from({ length: 8 }, (_, index) => newReminder(`h${index}`, `x${index}`))
    render(<Harness others={others} checkInsOn={false} />)
    expect(screen.getByText(/Check-ins are off on this device/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New reminder' }))
    await user.click(within(editor(1)).getByRole('button', { name: 'Done' }))
    expect(within(editor(1)).getByRole('alert')).toHaveTextContent('Reminders for eight habits at most on this device.')
  })

  it('checkbox habit: one "Done" button; label habit: its labels, or "add the labels first"', async () => {
    const user = userEvent.setup()
    const onReminders = vi.fn()
    render(<Harness form={{ ...INITIAL_FORM, name: 'Pill', type: 'checkbox' }} onReminders={onReminders} />)
    await user.click(screen.getByRole('button', { name: 'New reminder' }))
    expect(within(editor(1)).queryByLabelText('Number of buttons')).not.toBeInTheDocument()
    await user.click(within(editor(1)).getByRole('button', { name: 'Done' }))
    expect(screen.getByText(/buttons: Done/)).toBeInTheDocument()
    cleanup()

    render(<Harness form={{ ...INITIAL_FORM, name: 'Feeling', type: 'label', labelOptions: '' }} />)
    expect(screen.getByText('Add the labels first: they become the buttons.')).toBeInTheDocument()
    cleanup()
    render(<Harness form={{ ...INITIAL_FORM, name: 'Feeling', type: 'label', labelOptions: 'Good, OK, Low' }} onReminders={onReminders} />)
    await user.click(screen.getByRole('button', { name: 'New reminder' }))
    await user.click(within(editor(1)).getByRole('checkbox', { name: 'Low' }))
    await user.click(within(editor(1)).getByRole('button', { name: 'Done' }))
    expect(screen.getByText(/buttons: Low/)).toBeInTheDocument()
  })

  it('French', async () => {
    setLanguage('fr')
    const user = userEvent.setup()
    render(<Harness start={[{ ...newReminder('mood', 'r1'), schedule: { kind: 'weekdays', days: [1, 4] } }]} />)
    expect(screen.getByRole('group', { name: 'Rappels sur cet appareil' })).toBeInTheDocument()
    expect(screen.getByText(/20:00, le lun, jeu · boutons : 1 2 3 4 5/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nouveau rappel' }))
    expect(screen.getByLabelText('Répétition')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Valider' })).toBeInTheDocument()
  })
})
