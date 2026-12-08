import { useEffect, useId, useRef, useState } from 'react'

import { applyCheckInSettings } from '../checkIns/checkInConfig'
import { openPhoneSettings, readTapLines, requestNotificationPermission, showCheckInNow } from '../checkIns/checkInPlugin'
import { checkInHabits, loadCheckInSettings, remindersOf, type CheckInSettings } from '../checkIns/checkInSettings'
import { describeReminder, localText } from '../checkIns/checkInText'
import { discardCheckIns, importCheckIns, saveCheckInsInto, type CheckInProblem } from '../checkIns/importCheckIns'
import { db } from '../database/db'
import type { Habit } from '../database/types'
import { messages } from '../i18n'
import { formatNumber } from '../i18n/formats'

/**
 * Settings & Data → Check-ins (Android app only; Phase 2, 2026-12-03/04;
 * batch 2026-12-07 phase 5). Off by default; settings kept on this device.
 * Here: the main on/off switch (turning it on asks for the notification
 * permission, Android 13+), the list of reminders (set in each habit's
 * edit form, src/components/habits/HabitReminders.tsx), "Show now" to try
 * one, and the check-ins that could not be saved.
 */

const FIELD = 'rounded-lg border border-slate-300 px-3 py-2 text-sm'
const BUTTON = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50'


export function CheckInPanel({ onDataChanged }: { onDataChanged: () => void }) {
  const t = messages().checkIns
  const id = useId()
  const [habits, setHabits] = useState<Habit[]>([])
  const [settings, setSettings] = useState<CheckInSettings>(loadCheckInSettings)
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
  const saveInto = habitsById.get(saveIntoId) ?? habits[0]
  const withReminders = habits.filter((habit) => remindersOf(settings, habit.id).length > 0)

  /** The main switch: saved at once (on asks for the permission first). */
  async function switchCheckIns(on: boolean) {
    setMessage(null)
    setBusy(true)
    try {
      if (on && (await requestNotificationPermission()) !== 'granted') {
        setMessage({ tone: 'error', text: t.permissionDenied, settingsLink: true })
        return
      }
      const next: CheckInSettings = { ...loadCheckInSettings(), enabled: on }
      // All habits (archived ones too): a reminder of an archived habit stays saved, it is just not sent.
      const nextAt = await applyCheckInSettings(next, new Map((await db.habits.toArray()).map((habit) => [habit.id, habit])))
      setSettings(next)
      if (!on) setMessage({ tone: 'success', text: t.savedOff })
      else setMessage({ tone: 'success', text: nextAt === null ? t.switchedOnNone : t.switchedOn(localText(nextAt)) })
    } catch (error) {
      console.error('Check-in settings could not be saved:', error)
      setMessage({ tone: 'error', text: t.errors.failed })
    } finally {
      setBusy(false)
    }
  }

  async function showNow(reminderId: string) {
    setMessage(null)
    const shown = await showCheckInNow(reminderId).catch(() => false)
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
              checked={settings.enabled}
              disabled={busy}
              onChange={(event) => void switchCheckIns(event.target.checked)}
            />
            <span className="font-medium">{t.enabled}</span>
          </label>

          <div className="space-y-2 text-sm">
            <h4 className="font-medium">{t.panelReminders}</h4>
            <p className="text-xs text-slate-500">{t.panelRemindersHelp}</p>
            {withReminders.length === 0 ? (
              <p className="text-slate-500">{t.panelNoReminders}</p>
            ) : (
              <ul className="space-y-2">
                {withReminders.map((habit) => (
                  <li key={habit.id}>
                    <p className="font-medium">{t.panelHabitLine(habit.name, remindersOf(settings, habit.id).length)}</p>
                    <ul className="mt-1 space-y-1">
                      {remindersOf(settings, habit.id).map((reminder, index) => (
                        <li key={reminder.id} className="flex flex-wrap items-center gap-2">
                          <span>{t.reminders.reminder(index + 1)}: {describeReminder(reminder, habit)}</span>
                          {settings.enabled && (
                            <button type="button" className={BUTTON} aria-label={`${t.reminders.showNow(index + 1)} (${habit.name})`} onClick={() => void showNow(reminder.id)}>
                              {t.reminders.showNow(index + 1)}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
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
