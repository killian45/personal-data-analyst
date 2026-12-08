import { Capacitor } from '@capacitor/core'
import { useEffect, useId, useMemo, useState } from 'react'

import { buildMeasures } from '../../analysis/measures'
import type { Measure } from '../../analysis/measures'
import { loadDashboardData } from '../../dashboard/loadDashboardData'
import type { DashboardData } from '../../dashboard/loadDashboardData'
import { printPage } from '../../files/printPage'
import { saveFile } from '../../files/saveFile'
import { buildGoalMeasures } from '../../goals/goalMeasures'
import { DateDMYField } from '../DateDMYField'
import { messages } from '../../i18n'
import { parseDateDMY } from '../../logging/dateTimeInput'
import { loadReviewChoices, saveReviewChoices } from '../../review/reviewChoices'
import type { ReviewChoices } from '../../review/reviewChoices'
import { lastFullQuarter, quarterOf } from '../../review/reviewPeriod'
import { buildReviewSheet } from '../../review/reviewSheet'
import { reviewMarkdown, reviewText } from '../../review/reviewText'
import { isFeatureOn } from '../../settings/features'
import type { DateRange } from '../../stats/delta'
import { addDays } from '../../stats/subjects'
import { formatInTimezone, getDeviceTimezone } from '../../time/time'

/**
 * Dashboard → Review (Phase 3, spec "Review sheet", 2026-12-04): a
 * one-page summary of a period for the measures and goals the user ticks
 * (remembered on this device). Read-only; made on the device without AI;
 * printed or saved as Markdown only when the user asks.
 */

const CARD = 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm'
const FIELD = 'rounded-lg border border-slate-300 px-3 py-2 text-sm'
const BUTTON = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50'
const PRIMARY = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'

type Preset = 'lastQuarter' | 'quarterBefore' | 'custom'

function localToday(): string {
  return formatInTimezone(new Date().toISOString(), getDeviceTimezone(), 'yyyy-MM-dd')
}

function dmy(date: string): string {
  return date.split('-').reverse().join('/')
}

export default function ReviewPage() {
  const t = messages().review
  const id = useId()
  const [today] = useState(localToday)
  const [data, setData] = useState<DashboardData | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [preset, setPreset] = useState<Preset>('lastQuarter')
  const [fromText, setFromText] = useState(() => dmy(lastFullQuarter(localToday()).start))
  const [toText, setToText] = useState(() => dmy(lastFullQuarter(localToday()).end))
  const [choices, setChoices] = useState<ReviewChoices>(loadReviewChoices)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)

  useEffect(() => {
    let active = true
    loadDashboardData()
      .then((loaded) => {
        if (active) setData(loaded)
      })
      .catch((error: unknown) => {
        console.error('Review data could not be loaded:', error)
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [])

  const measures = useMemo(() => (data ? buildMeasures(data, today) : []), [data, today])
  const goalMeasures = useMemo(() => (data ? buildGoalMeasures(data, today) : []), [data, today])
  const goals = useMemo(() => (data && isFeatureOn('goals') ? data.goals : []), [data])

  const range: DateRange | null = useMemo(() => {
    const last = lastFullQuarter(today)
    if (preset === 'lastQuarter') return last
    if (preset === 'quarterBefore') return quarterOf(addDays(last.start, -1))
    const start = parseDateDMY(fromText)
    const end = parseDateDMY(toText)
    return start && end && start <= end ? { start, end } : null
  }, [preset, fromText, toText, today])

  const text = useMemo(() => {
    if (!data || !range) return null
    const sheet = buildReviewSheet({
      range,
      today,
      measures,
      goalMeasures,
      goals,
      habits: data.habits,
      entries: data.entries,
      displayTimezone: data.displayTimezone,
      measureIds: choices.measureIds,
      goalIds: choices.goalIds,
      includeComments: choices.includeComments,
    })
    return reviewText(sheet, today)
  }, [data, range, today, measures, goalMeasures, goals, choices])

  function change(next: ReviewChoices) {
    setChoices(next)
    saveReviewChoices(next)
    setMessage(null)
  }

  function toggle(list: 'measureIds' | 'goalIds', id: string, on: boolean) {
    const current = choices[list].filter((item) => item !== id)
    change({ ...choices, [list]: on ? [...current, id] : current })
  }

  if (loadError) return <p className="py-8 text-center text-sm text-red-700">{messages().app.errors.loadAppData}</p>
  if (!data) return <p className="py-8 text-center text-sm text-slate-500">{messages().app.loading.review}</p>

  const groups = new Map<string, Measure[]>()
  for (const measure of measures) groups.set(measure.group, [...(groups.get(measure.group) ?? []), measure])
  const tickedCount = choices.measureIds.filter((id) => measures.some((measure) => measure.id === id)).length + choices.goalIds.filter((id) => goals.some((goal) => goal.id === id)).length
  const hasContent = text !== null && (text.measures.length > 0 || text.goals.length > 0)

  async function saveMarkdown() {
    if (!text || !range) return
    try {
      await saveFile(reviewMarkdown(text), 'text/markdown', t.fileName(range.start, range.end))
      setMessage({ tone: 'success', text: t.saved })
    } catch (error) {
      console.error('Review file could not be saved:', error)
      setMessage({ tone: 'error', text: t.saveFailed })
    }
  }

  async function print() {
    if (!text) return
    try {
      await printPage(text.title)
    } catch (error) {
      console.error('Printing could not start:', error)
      setMessage({ tone: 'error', text: t.printFailed })
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500" data-print-hidden>
        {t.intro}
      </p>

      <section className={CARD} data-print-hidden>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t.period}</span>
          <select className={FIELD} value={preset} onChange={(event) => setPreset(event.target.value as Preset)}>
            <option value="lastQuarter">{t.presets.lastQuarter}</option>
            <option value="quarterBefore">{t.presets.quarterBefore}</option>
            <option value="custom">{t.presets.custom}</option>
          </select>
        </label>
        {preset === 'custom' && (
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            <DateDMYField id={`${id}-from`} label={t.from} showLabel value={fromText} onChange={setFromText} className="w-36" />
            <DateDMYField id={`${id}-to`} label={t.to} showLabel value={toText} onChange={setToText} className="w-36" />
          </div>
        )}
        {!range && <p className="mt-2 text-sm text-red-700" role="alert">{t.badDates}</p>}
      </section>

      <details className={CARD} open={tickedCount === 0} data-print-hidden>
        <summary className="cursor-pointer text-sm font-medium">
          {t.include} ({t.includeCount(tickedCount)})
        </summary>
        {measures.length === 0 && goals.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{t.noMeasures}</p>
        ) : (
          <div className="mt-3 space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} onClick={() => change({ ...choices, measureIds: measures.map((measure) => measure.id), goalIds: goals.map((goal) => goal.id) })}>
                {t.tickAll}
              </button>
              <button type="button" className={BUTTON} onClick={() => change({ ...choices, measureIds: [], goalIds: [] })}>
                {t.untickAll}
              </button>
            </div>
            {[...groups.entries()].map(([group, list]) => (
              <fieldset key={group}>
                <legend className="mb-1 font-medium">{group}</legend>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {list.map((measure) => (
                    <li key={measure.id}>
                      <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={choices.measureIds.includes(measure.id)} onChange={(event) => toggle('measureIds', measure.id, event.target.checked)} />
                        <span>{measure.label}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            ))}
            {goals.length > 0 && (
              <fieldset>
                <legend className="mb-1 font-medium">{t.goalsGroup}</legend>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {goals.map((goal) => (
                    <li key={goal.id}>
                      <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={choices.goalIds.includes(goal.id)} onChange={(event) => toggle('goalIds', goal.id, event.target.checked)} />
                        <span>{goal.title}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            <div className="border-t border-slate-200 pt-3">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={choices.includeComments} onChange={(event) => change({ ...choices, includeComments: event.target.checked })} />
                <span>{t.includeComments}</span>
              </label>
              {choices.includeComments && <p className="mt-1 text-xs text-slate-500">{t.commentsWarning}</p>}
            </div>
          </div>
        )}
      </details>

      {hasContent && (
        <div className="flex flex-wrap gap-2" data-print-hidden>
          <button type="button" className={PRIMARY} onClick={() => void print()}>
            {t.print}
          </button>
          <button type="button" className={BUTTON} onClick={() => void saveMarkdown()}>
            {Capacitor.isNativePlatform() ? t.shareMarkdown : t.saveMarkdown}
          </button>
        </div>
      )}

      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} data-print-hidden className={`rounded-lg p-3 text-sm ${message.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
          {message.text}
        </p>
      )}

      {text && !hasContent && <p className="text-sm text-slate-500" data-print-hidden>{t.nothingTicked}</p>}

      {text && hasContent && (
        <article className={`${CARD} space-y-5`} aria-label={text.title} data-print-only>
          <header>
            <h2 className="text-xl font-semibold">{text.title}</h2>
            <p className="mt-1 text-xs text-slate-500">{text.note}</p>
          </header>
          {text.measures.length > 0 && (
            <section className="space-y-4">
              <h3 className="text-lg font-semibold">{t.measuresHeading}</h3>
              {text.measures.map((block, index) => (
                <section key={`${block.title}-${index}`} aria-label={block.title} className="break-inside-avoid">
                  <h4 className="font-semibold">{block.title}</h4>
                  <dl className="mt-1 space-y-1 text-sm">
                    {block.rows.map((row) => (
                      <div key={row.label} className="sm:flex sm:gap-2">
                        <dt className="font-medium sm:w-64 sm:shrink-0">{row.label}</dt>
                        <dd>{row.text}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
              {text.usualRangeNote && <p className="text-xs text-slate-500">{text.usualRangeNote}</p>}
            </section>
          )}
          {text.goals.length > 0 && (
            <section className="space-y-4">
              <h3 className="text-lg font-semibold">{t.goalsHeading}</h3>
              {text.goals.map((block, index) => (
                <section key={`${block.title}-${index}`} aria-label={block.title} className="break-inside-avoid">
                  <h4 className="font-semibold">{block.title}</h4>
                  <dl className="mt-1 space-y-1 text-sm">
                    {block.rows.map((row) => (
                      <div key={row.label} className="sm:flex sm:gap-2">
                        <dt className="font-medium sm:w-64 sm:shrink-0">{row.label}</dt>
                        <dd>{row.text}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </section>
          )}
          {text.comments && text.comments.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-lg font-semibold">{t.commentsHeading}</h3>
              {text.comments.map((habit) => (
                <section key={habit.title} className="break-inside-avoid">
                  <h4 className="font-semibold">{habit.title}</h4>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                    {habit.items.map((item, index) => (
                      <li key={index} className="whitespace-pre-wrap break-words">
                        {item}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </section>
          )}
        </article>
      )}
    </div>
  )
}
