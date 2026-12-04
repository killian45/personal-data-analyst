import { useEffect, useId, useRef, useState } from 'react'

import { configureCheckIns, openPhoneSettings, readTapLines, requestNotificationPermission, showCheckInNow } from '../checkIns/checkInPlugin'
import {
  checkInButtons,
  checkInHabits,
  checkInSettingsProblem,
  DEFAULT_NUMBER_VALUES,
  loadCheckInSettings,
  MAX_BUTTONS,
  MAX_CHECK_IN_HABITS,
  MAX_TIMES,
  newCheckInItem,
  saveCheckInSettings,
  type CheckInItem,
  type CheckInSettings,
} from '../checkIns/checkInSettings'
import { discardCheckIns, importCheckIns, saveCheckInsInto, type CheckInProblem } from '../checkIns/importCheckIns'
import { db } from '../database/db'
import type { Habit } from '../database/types'
import { messages } from '../i18n'
import { formatNumber } from '../i18n/formats'
import { formatDateDMY, parseTime24, typeTime24 } from '../logging/dateTimeInput'
import { getDeviceTimezone, utcToLocalDateTime } from '../time/time'

/**
 * Settings & Data → Check-ins (Android app only; Phase 2, 2026-12-03/04).
 * Off by default; settings kept on this device. A list of habits, each
 * with its own times and buttons. Saving with check-ins on asks for the
 * notification permission (Android 13+) at that moment.
 */

const FIELD = 'rounded-lg border border-slate-300 px-3 py-2 text-sm'
const BUTTON = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50'
const PRIMARY = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'

/** dd/mm/yyyy HH:mm in the given timezone (default: this phone's). */
function localText(utcMs: number, timezone: string = getDeviceTimezone()): string {
  const local = utcToLocalDateTime(new Date(utcMs).toISOString(), timezone)
  return `${formatDateDMY(local.slice(0, 10))} ${local.slice(11, 16)}`
}

/** One habit of the list as shown in the form (times and values as typed). */
interface Row {
  key: number
  habitId: string | null
  timeTexts: string[]
  valueTexts: string[]
  labelChoices: string[]
}

let nextKey = 1
function rowFrom(item: CheckInItem): Row {
  return {
    key: nextKey++,
    habitId: item.habitId,
    timeTexts: [...item.times],
    valueTexts: item.numberValues.map((value) => formatNumber(value)),
    labelChoices: [...item.labelChoices],
  }
}

function itemFrom(row: Row, habit: Habit | undefined): CheckInItem {
  const values = row.valueTexts.map((text) => (text.trim() === '' ? Number.NaN : Number(text.trim().replace(',', '.'))))
  return {
    habitId: row.habitId,
    times: row.timeTexts.map((text) => parseTime24(text) ?? text.trim()),
    // Only number habits use the values; others keep valid ones or the default.
    numberValues: habit?.type === 'number' || values.every(Number.isFinite) ? values : [...DEFAULT_NUMBER_VALUES],
    labelChoices: habit?.type === 'label' ? row.labelChoices : [],
  }
}

function CheckInRow({
  row,
  index,
  habits,
  takenIds,
  canShowNow,
  onChange,
  onRemove,
  onShowNow,
}: {
  row: Row
  index: number
  habits: Habit[]
  takenIds: ReadonlySet<string>
  canShowNow: boolean
  onChange: (changes: Partial<Row>) => void
  onRemove: () => void
  onShowNow: () => void
}) {
  const t = messages().checkIns
  const habit = habits.find((item) => item.id === row.habitId)
  const title = t.item(index + 1, habit?.name ?? null)
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm">
      <legend className="px-1 font-medium">{title}</legend>

      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block font-medium">{t.habit}</span>
          <select className={FIELD} value={row.habitId ?? ''} onChange={(event) => onChange({ habitId: event.target.value || null, labelChoices: [] })}>
            <option value="">{t.chooseHabit}</option>
            {habits.map((item) => (
              <option key={item.id} value={item.id} disabled={item.id !== row.habitId && takenIds.has(item.id)}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={BUTTON} aria-label={t.removeHabit(habit?.name ?? title)} onClick={onRemove}>
          {t.removeHabitText}
        </button>
      </div>

      <div className="space-y-2" role="group" aria-label={t.times}>
        <p className="font-medium">{t.times}</p>
        {row.timeTexts.map((text, timeIndex) => (
          <div key={timeIndex} className="flex items-center gap-2">
            <input
              className={`${FIELD} w-28`}
              inputMode="numeric"
              aria-label={t.timeLabel(timeIndex + 1)}
              value={text}
              placeholder="20:00"
              onChange={(event) => {
                const next = [...row.timeTexts]
                next[timeIndex] = typeTime24(text, event.target.value)
                onChange({ timeTexts: next })
              }}
            />
            {row.timeTexts.length > 1 && (
              <button type="button" className={BUTTON} aria-label={t.removeTime(text)} onClick={() => onChange({ timeTexts: row.timeTexts.filter((_, other) => other !== timeIndex) })}>
                ×
              </button>
            )}
          </div>
        ))}
        {row.timeTexts.length < MAX_TIMES && (
          <button type="button" className={BUTTON} onClick={() => onChange({ timeTexts: [...row.timeTexts, ''] })}>
            {t.addTime}
          </button>
        )}
      </div>

      {habit?.type === 'number' && (
        <div role="group" aria-label={t.numberValues}>
          <p className="mb-1 font-medium">{t.numberValues}</p>
          <p className="mb-2 text-xs text-slate-500">{t.numberValuesHelp}</p>
          <div className="flex flex-wrap gap-2">
            {row.valueTexts.map((text, valueIndex) => (
              <input
                key={valueIndex}
                className={`${FIELD} w-20`}
                inputMode="decimal"
                aria-label={t.buttonValue(valueIndex + 1)}
                value={text}
                onChange={(event) => {
                  const next = [...row.valueTexts]
                  next[valueIndex] = event.target.value
                  onChange({ valueTexts: next })
                }}
              />
            ))}
          </div>
        </div>
      )}

      {habit?.type === 'label' && (
        <div role="group" aria-label={t.labelChoices}>
          <p className="mb-1 font-medium">{t.labelChoices}</p>
          <p className="mb-2 text-xs text-slate-500">{t.labelChoicesHelp}</p>
          <ul className="space-y-1">
            {habit.labelOptions.map((option) => {
              const checked = row.labelChoices.includes(option)
              return (
                <li key={option}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && row.labelChoices.length >= MAX_BUTTONS}
                      onChange={(event) =>
                        onChange({
                          labelChoices: event.target.checked
                            ? habit.labelOptions.filter((item) => item === option || row.labelChoices.includes(item))
                            : row.labelChoices.filter((item) => item !== option),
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

      {habit?.type === 'checkbox' && <p className="text-xs text-slate-500">{t.checkboxHelp}</p>}

      {canShowNow && habit && (
        <button type="button" className={BUTTON} onClick={onShowNow}>
          {t.showNow(habit.name)}
        </button>
      )}
    </fieldset>
  )
}

export function CheckInPanel({ onDataChanged }: { onDataChanged: () => void }) {
  const t = messages().checkIns
  const id = useId()
  const [habits, setHabits] = useState<Habit[]>([])
  const [enabled, setEnabled] = useState(() => loadCheckInSettings().enabled)
  const [rows, setRows] = useState<Row[]>(() => loadCheckInSettings().items.map(rowFrom))
  // "Show … now" only for habits saved with check-ins on.
  const [saved, setSaved] = useState<CheckInSettings>(loadCheckInSettings)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string; settingsLink?: boolean } | null>(null)
  const [problems, setProblems] = useState<CheckInProblem[]>([])
  const [saveIntoId, setSaveIntoId] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const dataChanged = useRef(onDataChanged)
  useEffect(() => {
    dataChanged.current = onDataChanged
  })

  useEffect(() => {
    let active = true
    void db.habits.toArray().then((all) => {
      if (active) setHabits(checkInHabits(all).sort((a, b) => a.sortOrder - b.sortOrder))
    })
    // Taps waiting on the phone: saved now; those that cannot be saved are listed.
    void readTapLines()
      .then((lines) => (lines.length > 0 ? importCheckIns() : { saved: 0, problems: [] }))
      .then((result) => {
        if (!active) return
        setProblems(result.problems)
        if (result.saved > 0) dataChanged.current()
      })
      .catch((error: unknown) => console.error('Check-ins could not be read:', error))
    return () => {
      active = false
    }
  }, [])

  const habitsById = new Map(habits.map((habit) => [habit.id, habit]))
  const takenIds = new Set(rows.map((row) => row.habitId).filter((habitId): habitId is string => habitId !== null))
  const saveInto = habitsById.get(saveIntoId) ?? habits[0]

  function changeRow(key: number, changes: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...changes } : row)))
    setMessage(null)
  }

  async function save() {
    setMessage(null)
    const items = rows.map((row) => itemFrom(row, row.habitId === null ? undefined : habitsById.get(row.habitId)))
    const next: CheckInSettings = { enabled, items }
    const problem = checkInSettingsProblem(next, habitsById)
    if (problem) {
      const text = t.errors[problem.problem]
      const where = problem.index === null ? null : t.item(problem.index + 1, habitsById.get(items[problem.index].habitId ?? '')?.name ?? null)
      setMessage({ tone: 'error', text: where ? t.errors.inItem(where, text) : text })
      return
    }
    setBusy(true)
    try {
      let on = enabled
      if (on && (await requestNotificationPermission()) !== 'granted') {
        on = false
        setMessage({ tone: 'error', text: t.permissionDenied, settingsLink: true })
      }
      const settings: CheckInSettings = { enabled: on, items }
      saveCheckInSettings(settings)
      setSaved(settings)
      setEnabled(on)
      setRows(items.map(rowFrom))
      const nextAt = await configureCheckIns({
        enabled: on,
        channelName: t.notification.channel,
        items: items.flatMap((item) => {
          const habit = habitsById.get(item.habitId ?? '')
          if (!habit) return []
          return [
            {
              habitId: habit.id,
              times: item.times,
              buttons: checkInButtons(item, habit, t.done),
              title: t.notification.title(habit.name),
              text: habit.type === 'checkbox' ? t.notification.doneText : t.notification.text,
            },
          ]
        }),
      })
      if (on) setMessage({ tone: 'success', text: nextAt === null ? t.savedOff : t.savedOn(localText(nextAt)) })
      else if (!enabled) setMessage({ tone: 'success', text: t.savedOff })
    } catch (error) {
      console.error('Check-in settings could not be saved:', error)
      setMessage({ tone: 'error', text: t.errors.failed })
    } finally {
      setBusy(false)
    }
  }

  async function showNow(habitId: string) {
    setMessage(null)
    const shown = await showCheckInNow(habitId).catch(() => false)
    setMessage(shown ? { tone: 'success', text: t.shownNow } : { tone: 'error', text: t.notShown, settingsLink: true })
  }

  async function saveProblemsInto() {
    if (!saveInto) return
    const result = await saveCheckInsInto(saveInto.id, problems.map((problem) => problem.line))
    setProblems(result.problems)
    setMessage({ tone: 'success', text: t.problems.saved(result.saved) })
    if (result.saved > 0) onDataChanged()
  }

  async function discard() {
    await discardCheckIns(problems.map((problem) => problem.line))
    setProblems([])
    setConfirmDiscard(false)
    setMessage({ tone: 'success', text: t.problems.discarded })
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 className="text-lg font-semibold">{t.title}</h3>
      <p className="mt-1 text-sm text-slate-500">{t.intro}</p>

      {habits.length === 0 ? (
        <p className="mt-4 text-sm">{t.noHabits}</p>
      ) : (
        <div className="mt-4 space-y-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={enabled}
              onChange={(event) => {
                setEnabled(event.target.checked)
                setMessage(null)
              }}
            />
            <span className="font-medium">{t.enabled}</span>
          </label>

          {rows.length === 0 && <p className="text-sm text-slate-500">{t.noItems}</p>}
          {rows.map((row, index) => (
            <CheckInRow
              key={row.key}
              row={row}
              index={index}
              habits={habits}
              takenIds={takenIds}
              canShowNow={saved.enabled && saved.items.some((item) => item.habitId === row.habitId)}
              onChange={(changes) => changeRow(row.key, changes)}
              onRemove={() => {
                setRows((current) => current.filter((other) => other.key !== row.key))
                setMessage(null)
              }}
              onShowNow={() => {
                if (row.habitId) void showNow(row.habitId)
              }}
            />
          ))}

          <div className="flex flex-wrap gap-2">
            {rows.length < Math.min(MAX_CHECK_IN_HABITS, habits.length) && (
              <button
                type="button"
                className={BUTTON}
                onClick={() => {
                  setRows((current) => [...current, rowFrom(newCheckInItem())])
                  setMessage(null)
                }}
              >
                {t.addHabit}
              </button>
            )}
            <button type="button" className={PRIMARY} disabled={busy} onClick={() => void save()}>
              {busy ? t.saving : t.save}
            </button>
          </div>
        </div>
      )}

      {message && (
        <div role={message.tone === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-lg p-3 text-sm ${message.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
          <p>{message.text}</p>
          {message.settingsLink && (
            <button type="button" className={`${BUTTON} mt-2 bg-white`} onClick={() => void openPhoneSettings('notifications')}>
              {t.openNotificationSettings}
            </button>
          )}
        </div>
      )}

      {problems.length > 0 && (
        <div role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800" aria-labelledby={`${id}-problems`}>
          <p id={`${id}-problems`} className="font-medium">{t.problems.title(problems.length)}</p>
          <p>{t.problems.intro}</p>
          <ul className="mt-2 list-disc pl-5">
            {problems.map((problem) => (
              <li key={problem.line}>
                {t.problems.item(
                  problem.tap ? localText(Date.parse(problem.tap.at), problem.tap.timezone) : t.problems.unknownTime,
                  problem.tap ? tapValueText(problem.tap.value, t.done) : '—',
                  t.problems[problem.reason],
                )}
              </li>
            ))}
          </ul>
          {confirmDiscard ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span>{t.problems.confirmDiscard(problems.length)}</span>
              <button type="button" className={`${BUTTON} bg-white`} autoFocus onClick={() => setConfirmDiscard(false)}>
                {t.problems.keep}
              </button>
              <button type="button" className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700" onClick={() => void discard()}>
                {t.problems.discard}
              </button>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              {saveInto && (
                <>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium">{t.problems.saveIntoHabit}</span>
                    <select className={`${FIELD} bg-white`} value={saveInto.id} onChange={(event) => setSaveIntoId(event.target.value)}>
                      {habits.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className={`${BUTTON} bg-white`} onClick={() => void saveProblemsInto()}>
                    {t.problems.saveInto(saveInto.name)}
                  </button>
                </>
              )}
              <button type="button" className={`${BUTTON} bg-white`} onClick={() => setConfirmDiscard(true)}>
                {t.problems.discard}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-xs text-slate-500">
        <p>{t.battery}</p>
        <button type="button" className={BUTTON} onClick={() => void openPhoneSettings('app')}>
          {t.openAppSettings}
        </button>
        <p>{t.watch}</p>
      </div>
    </section>
  )
}

function tapValueText(value: number | string | boolean, doneLabel: string): string {
  if (typeof value === 'number') return formatNumber(value)
  if (typeof value === 'boolean') return doneLabel
  return value
}

export default CheckInPanel
