import { useId, useState } from 'react'
import type { KeyboardEvent } from 'react'

import { MAX_BUTTONS, MAX_REMINDERS_PER_HABIT, MAX_TIMES, newReminder, WEEKDAYS } from '../../checkIns/checkInSettings'
import type { CheckInReminder, CheckInReminderProblem, CheckInScheduleKind } from '../../checkIns/checkInSettings'
import { describeReminder } from '../../checkIns/checkInText'
import { draftFrom, reminderFromDraft } from '../../checkIns/reminderDraft'
import type { ReminderDraft } from '../../checkIns/reminderDraft'
import type { Habit } from '../../database/types'
import { messages } from '../../i18n'
import { typeTime24 } from '../../logging/dateTimeInput'
import { DateDMYField } from '../DateDMYField'

/**
 * Habit form → "Reminders on this device" (Android app; batch 2026-12-07
 * phase 5). Lists the habit's check-in reminders with Edit and Remove, and
 * "New reminder" below the list. Changes are kept in the form and saved
 * with the habit (src/checkIns/habitReminders.ts); Cancel drops them.
 * In the browser only a short note is shown.
 */

const FIELD = 'rounded-lg border border-slate-300 px-3 py-2 text-sm'
const BUTTON = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50'
const KINDS: readonly CheckInScheduleKind[] = ['daily', 'weekdays', 'everyNDays', 'everyNWeeks', 'monthDays']

export interface HabitRemindersProps {
  /** False in the browser: only the note is shown. */
  available: boolean
  /** The habit as the form describes it (type, labels; id '' while creating). */
  habit: Habit
  reminders: CheckInReminder[]
  onChange: (reminders: CheckInReminder[]) => void
  /** The other habits' reminders on this device (limits). */
  others: readonly CheckInReminder[]
  /** The main switch in Settings & Data. */
  checkInsOn: boolean
  /** Today (yyyy-mm-dd), the default start date. */
  today: string
}

function problemText(problem: CheckInReminderProblem): string {
  const errors = messages().checkIns.errors
  if (problem === 'tooManyHabits') return errors.tooManyReminderHabits
  return errors[problem]
}

export function HabitReminders({ available, habit, reminders, onChange, others, checkInsOn, today }: HabitRemindersProps) {
  const t = messages().checkIns
  const r = t.reminders
  const id = useId()
  /** The reminder being edited (index in the list, or the list length for a new one). */
  const [editing, setEditing] = useState<{ index: number; draft: ReminderDraft } | null>(null)
  const [problem, setProblem] = useState<CheckInReminderProblem | null>(null)

  // Text and stopwatch habits have no check-ins.
  if (habit.type !== 'number' && habit.type !== 'checkbox' && habit.type !== 'label') return null
  if (!available) {
    return <p className="text-xs text-slate-500">{r.browserNote}</p>
  }

  const blocked = habit.archived ? r.archived : habit.type === 'label' && habit.labelOptions.length === 0 ? r.needLabels : null

  function open(index: number, reminder: CheckInReminder) {
    setEditing({ index, draft: draftFrom(reminder, today) })
    setProblem(null)
  }

  function change(changes: Partial<ReminderDraft>) {
    setEditing((current) => (current ? { ...current, draft: { ...current.draft, ...changes } } : current))
    setProblem(null)
  }

  function keep() {
    if (!editing) return
    const otherOfThisHabit = reminders.filter((_, index) => index !== editing.index)
    const result = reminderFromDraft(editing.draft, habit, [...others, ...otherOfThisHabit])
    if (result.problem) {
      setProblem(result.problem)
      return
    }
    const next = [...reminders]
    next[editing.index] = result.reminder
    onChange(next)
    setEditing(null)
  }

  // Enter in a reminder box must not save the whole habit.
  function stopEnter(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault()
  }

  function editor(index: number) {
    if (!editing) return null
    const draft = editing.draft
    const title = r.reminder(index + 1)
    const usesWeekdays = draft.kind === 'weekdays' || draft.kind === 'everyNWeeks'
    const usesFrom = draft.kind === 'everyNDays' || draft.kind === 'everyNWeeks'
    return (
      <div role="group" aria-label={title} className="space-y-3 rounded-lg border border-blue-200 bg-blue-50 p-3" onKeyDown={stopEnter}>
        <p className="font-medium">{title}</p>

        <div className="space-y-2" role="group" aria-label={t.times}>
          <p className="font-medium">{t.times}</p>
          {draft.timeTexts.map((text, timeIndex) => (
            <div key={timeIndex} className="flex items-center gap-2">
              <input
                className={`${FIELD} w-28 bg-white`}
                inputMode="numeric"
                aria-label={t.timeLabel(timeIndex + 1)}
                value={text}
                placeholder="20:00"
                onChange={(event) => {
                  const next = [...draft.timeTexts]
                  next[timeIndex] = typeTime24(text, event.target.value)
                  change({ timeTexts: next })
                }}
              />
              {draft.timeTexts.length > 1 && (
                <button type="button" className={`${BUTTON} bg-white`} aria-label={t.removeTime(text)} onClick={() => change({ timeTexts: draft.timeTexts.filter((_, other) => other !== timeIndex) })}>
                  ×
                </button>
              )}
            </div>
          ))}
          {draft.timeTexts.length < MAX_TIMES && (
            <button type="button" className={`${BUTTON} bg-white`} onClick={() => change({ timeTexts: [...draft.timeTexts, ''] })}>
              {t.addTime}
            </button>
          )}
        </div>

        <label className="block">
          <span className="mb-1 block font-medium">{r.repeat}</span>
          <select className={`${FIELD} bg-white`} value={draft.kind} onChange={(event) => change({ kind: event.target.value as CheckInScheduleKind })}>
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {r.kinds[kind]}
              </option>
            ))}
          </select>
        </label>

        {draft.kind === 'everyNDays' && (
          <label className="block">
            <span className="mb-1 block font-medium">{r.everyDays}</span>
            <input className={`${FIELD} w-20 bg-white`} inputMode="numeric" value={draft.everyDaysText} onChange={(event) => change({ everyDaysText: event.target.value })} />
          </label>
        )}
        {draft.kind === 'everyNWeeks' && (
          <label className="block">
            <span className="mb-1 block font-medium">{r.everyWeeks}</span>
            <input className={`${FIELD} w-20 bg-white`} inputMode="numeric" value={draft.everyWeeksText} onChange={(event) => change({ everyWeeksText: event.target.value })} />
          </label>
        )}
        {usesWeekdays && (
          <fieldset>
            <legend className="mb-1 font-medium">{r.days}</legend>
            <div className="flex flex-wrap gap-3">
              {WEEKDAYS.map((day) => (
                <label key={day} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    aria-label={r.weekdayNames[day - 1]}
                    checked={draft.weekdays.includes(day)}
                    onChange={(event) =>
                      change({ weekdays: event.target.checked ? [...draft.weekdays, day].sort((a, b) => a - b) : draft.weekdays.filter((other) => other !== day) })
                    }
                  />
                  <span aria-hidden="true">{r.weekdays[day - 1]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {usesFrom && (
          <DateDMYField id={`${id}-from`} label={r.from} showLabel value={draft.fromText} onChange={(text) => change({ fromText: text })} className="bg-white" />
        )}
        {draft.kind === 'monthDays' && (
          <div>
            <label className="block">
              <span className="mb-1 block font-medium">{r.monthDays}</span>
              <input
                className={`${FIELD} w-40 bg-white`}
                value={draft.monthDaysText}
                placeholder="1, 15"
                aria-describedby={`${id}-month-help`}
                onChange={(event) => change({ monthDaysText: event.target.value })}
              />
            </label>
            <p id={`${id}-month-help`} className="mt-1 text-xs text-slate-500">
              {r.monthDaysHelp}
            </p>
          </div>
        )}

        {habit.type === 'number' && (
          <div role="group" aria-label={t.numberValues} className="space-y-2">
            <label className="block">
              <span className="mb-1 block font-medium">{r.buttonCount}</span>
              <select className={`${FIELD} bg-white`} value={draft.buttonCount} onChange={(event) => change({ buttonCount: Number(event.target.value) })}>
                {Array.from({ length: MAX_BUTTONS }, (_, index) => index + 1).map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            <p className="font-medium">{t.numberValues}</p>
            <div className="flex flex-wrap gap-2">
              {draft.valueTexts.slice(0, draft.buttonCount).map((text, valueIndex) => (
                <input
                  key={valueIndex}
                  className={`${FIELD} w-20 bg-white`}
                  inputMode="decimal"
                  aria-label={t.buttonValue(valueIndex + 1)}
                  value={text}
                  onChange={(event) => {
                    const next = [...draft.valueTexts]
                    next[valueIndex] = event.target.value
                    change({ valueTexts: next })
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {habit.type === 'label' && (
          <div role="group" aria-label={t.labelChoices}>
            <p className="mb-1 font-medium">{t.labelChoices}</p>
            <p className="mb-2 text-xs text-slate-500">{t.labelChoicesHelp}</p>
            <ul className="space-y-1">
              {habit.labelOptions.map((option) => {
                const checked = draft.labelChoices.includes(option)
                return (
                  <li key={option}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!checked && draft.labelChoices.length >= MAX_BUTTONS}
                        onChange={(event) =>
                          change({
                            labelChoices: event.target.checked
                              ? habit.labelOptions.filter((item) => item === option || draft.labelChoices.includes(item))
                              : draft.labelChoices.filter((item) => item !== option),
                          })
                        }
                      />
                      {option}
                    </label>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {habit.type === 'checkbox' && <p className="text-xs text-slate-500">{t.checkboxHelp}</p>}

        {problem && (
          <p role="alert" className="rounded-lg bg-red-50 p-2 text-red-700">
            {problemText(problem)}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700" onClick={keep}>
            {r.save}
          </button>
          <button
            type="button"
            className={`${BUTTON} bg-white`}
            onClick={() => {
              setEditing(null)
              setProblem(null)
            }}
          >
            {r.cancel}
          </button>
        </div>
      </div>
    )
  }

  const isNew = editing !== null && editing.index === reminders.length

  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm">
      <legend className="px-1 font-medium">{r.title}</legend>
      <p className="text-xs text-slate-500">{r.intro}</p>
      {!checkInsOn && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{r.checkInsOff}</p>}

      {blocked ? (
        <p className="text-slate-600">{blocked}</p>
      ) : (
        <>
          {reminders.length === 0 && !isNew && <p className="text-slate-500">{r.none}</p>}
          {(reminders.length > 0 || isNew) && (
            <ul className="space-y-2">
              {reminders.map((reminder, index) => (
                <li key={reminder.id}>
                  {editing?.index === index ? (
                    editor(index)
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        <span className="font-medium">{r.reminder(index + 1)}</span>: {describeReminder(reminder, habit)}
                      </span>
                      <button type="button" className={BUTTON} aria-label={r.editNamed(index + 1)} disabled={editing !== null} onClick={() => open(index, reminder)}>
                        {r.edit}
                      </button>
                      <button
                        type="button"
                        className={BUTTON}
                        aria-label={r.removeNamed(index + 1)}
                        disabled={editing !== null}
                        onClick={() => onChange(reminders.filter((other) => other.id !== reminder.id))}
                      >
                        {r.remove}
                      </button>
                    </div>
                  )}
                </li>
              ))}
              {isNew && <li>{editor(reminders.length)}</li>}
            </ul>
          )}

          {reminders.length >= MAX_REMINDERS_PER_HABIT ? (
            <p className="text-xs text-slate-500">{r.limitReached}</p>
          ) : (
            <button type="button" className={BUTTON} disabled={editing !== null} onClick={() => open(reminders.length, newReminder(habit.id))}>
              {r.newReminder}
            </button>
          )}
          <p className="text-xs text-slate-500">{r.savedWithHabit}</p>
        </>
      )}
    </fieldset>
  )
}
