import { useId, useState } from 'react'

import type { Measure } from '../../analysis/measures'
import { parseTarget, RULE_LABELS, targetHint, targetText } from '../../goals/goalFormat'
import { GoalFieldError, OFFERED_GOAL_KINDS, rulesFor, validateGoal } from '../../goals/goals'
import type { Goal, GoalKind, GoalTarget, SuccessRule } from '../../goals/goals'
import { fieldsFromInstant, interactionTimeFromFields } from '../../crm/contactForm'
import { getDeviceTimezone } from '../../time/time'
import { messages } from '../../i18n'
import { DateTime24Field } from '../DateTime24Field'

interface GoalFormProps {
  measures: readonly Measure[]
  /** The goal being edited, or null for a new one. */
  goal: Goal | null
  onSave: (goal: Goal) => Promise<void>
  onCancel: () => void
}

const input = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm'
const label = 'mb-1 block text-xs font-medium text-slate-600'
const primary = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50'
const secondary = 'rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50'
/** The current time (read when saving, never while drawing). */
function nowIso(): string {
  return new Date().toISOString()
}

function MeasureSelect({ id, value, onChange, measures, text }: { id: string; value: string; onChange: (id: string) => void; measures: readonly Measure[]; text: string }) {
  const groups = [...new Set(measures.map((measure) => measure.group))]
  return (
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={input}>
        <option value="">{messages().goals.form.choose}</option>
        {groups.map((group) => (
          <optgroup key={group} label={group}>
            {measures.filter((measure) => measure.group === group).map((measure) => <option key={measure.id} value={measure.id}>{measure.label}</option>)}
          </optgroup>
        ))}
      </select>
    </div>
  )
}

interface TargetState { rule: SuccessRule | ''; target: string; share: string }

const EMPTY_TARGET: TargetState = { rule: '', target: '', share: '' }

function targetState(measure: Measure | undefined, target: GoalTarget | undefined): TargetState {
  if (!measure || !target) return EMPTY_TARGET
  return { rule: target.rule, target: targetText(measure, target.target), share: target.share === null ? '' : String(target.share) }
}

/** The typed target as stored (NaN when not understood: validateGoal then explains). */
function builtTarget(measure: Measure | undefined, state: TargetState): GoalTarget {
  const parsed = measure ? parseTarget(measure, state.target) : null
  return { rule: state.rule as SuccessRule, target: parsed ?? Number.NaN, share: state.rule.startsWith('days-') ? Number(state.share) : null }
}

/** How a target is reached on one measure: rule, value and share of days. */
function TargetFields({ id, measure, name, title, state, onChange }: { id: string; measure: Measure; name: string; title: string; state: TargetState; onChange: (state: TargetState) => void }) {
  const f = messages().goals.form
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
      <legend className="sr-only">{name}</legend>
      <div>
        <label htmlFor={`${id}-rule`} className={label}>{title}</label>
        <select id={`${id}-rule`} value={state.rule} onChange={(event) => onChange({ ...state, rule: event.target.value as SuccessRule })} className={input}>
          <option value="">{f.choose}</option>
          {rulesFor(measure.kind).map((item) => <option key={item} value={item}>{measure.kind === 'binary' ? f.doneShare : RULE_LABELS[item]}</option>)}
        </select>
      </div>
      {measure.kind !== 'binary' && (
        <div>
          <label htmlFor={`${id}-target`} className={label}>{f.target}</label>
          <input id={`${id}-target`} type="text" inputMode="decimal" placeholder={targetHint(measure)} value={state.target} onChange={(event) => onChange({ ...state, target: event.target.value })} className={input} />
        </div>
      )}
      {state.rule.startsWith('days-') && (
        <div>
          <label htmlFor={`${id}-share`} className={label}>{f.share}</label>
          <input id={`${id}-share`} type="number" min={1} max={100} value={state.share} onChange={(event) => onChange({ ...state, share: event.target.value })} className={input} />
        </div>
      )}
    </fieldset>
  )
}

/**
 * "Add a goal" / edit a goal: every field required (docs/GOALS_PLAN.md).
 *
 * The success rule and target apply to the process measure of a process
 * goal, and to the outcome measure of an outcome goal; an outcome goal
 * also has a target of its own on the process measure.
 */
export function GoalForm({ measures, goal, onSave, onCancel }: GoalFormProps) {
  const t = messages()
  const f = t.goals.form
  const id = useId()
  const zone = goal?.timezone ?? getDeviceTimezone()
  const successMeasureOf = (measureId: string) => measures.find((measure) => measure.id === measureId)
  const [intention, setIntention] = useState(goal?.intention ?? '')
  const [title, setTitle] = useState(goal?.title ?? '')
  const [ambitiousRealistic, setAmbitiousRealistic] = useState<boolean | undefined>(goal?.ambitiousRealistic)
  // Older goals may be "other": the kind is then chosen again.
  const [kind, setKind] = useState<GoalKind | ''>(goal && goal.kind !== 'other' ? goal.kind : '')
  const [processMeasure, setProcessMeasure] = useState(goal ? (goal.kind === 'process' ? goal.success.measure : goal.progressMeasure) : '')
  const [outcomeMeasure, setOutcomeMeasure] = useState(goal && goal.kind !== 'process' ? goal.success.measure : '')
  const [success, setSuccess] = useState<TargetState>(() => targetState(goal ? successMeasureOf(goal.success.measure) : undefined, goal?.success))
  const [processTarget, setProcessTarget] = useState<TargetState>(() => targetState(goal ? successMeasureOf(goal.progressMeasure) : undefined, goal?.progressTarget))
  const [start, setStart] = useState(() => fieldsFromInstant(goal?.startUtc ?? new Date().toISOString(), zone))
  const [end, setEnd] = useState(() => (goal ? fieldsFromInstant(goal.endUtc, zone) : { date: '', time: '' }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const successMeasure = kind === 'process' ? processMeasure : outcomeMeasure
  const measure = successMeasureOf(successMeasure)
  const process = successMeasureOf(processMeasure)

  /** The rule and target belong to one measure: typed again when it changes. */
  function clearSuccess() {
    setSuccess(EMPTY_TARGET)
  }

  function chooseKind(next: GoalKind) {
    if ((next === 'process' ? processMeasure : outcomeMeasure) !== successMeasure) clearSuccess()
    setKind(next)
  }

  async function save() {
    setError('')
    // Messages follow the form from top to bottom (validateGoal's order);
    // the target and dates keep their precise messages.
    const startTime = interactionTimeFromFields(start.date, start.time, zone)
    const endTime = interactionTimeFromFields(end.date, end.time, zone)
    const now = nowIso()
    // Older process goals may follow another measure: kept unless the process measure changes.
    const keepsProgress = goal !== null && goal.kind === 'process' && kind === 'process' && processMeasure === goal.success.measure
    const built: Goal = {
      ...goal,
      id: goal?.id ?? crypto.randomUUID(),
      intention: intention.trim(),
      title: title.trim(),
      ambitiousRealistic,
      kind: kind as GoalKind,
      progressMeasure: keepsProgress ? goal.progressMeasure : processMeasure,
      success: { measure: successMeasure, ...builtTarget(measure, success) },
      progressTarget: kind === 'outcome' && processMeasure !== '' ? builtTarget(process, processTarget) : undefined,
      startUtc: startTime.ok ? startTime.occurredStart : '',
      endUtc: endTime.ok ? endTime.occurredStart : '',
      timezone: zone,
      createdAt: goal?.createdAt ?? now,
      updatedAt: now,
    }
    try {
      validateGoal(built, { complete: true })
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : f.somethingMissing
      const field = caught instanceof GoalFieldError ? caught.field : null
      if (field === 'target' && measure) return setError(f.enterTarget(targetHint(measure)))
      if (field === 'progressTarget' && process) return setError(f.enterTarget(targetHint(process)))
      if (field === 'dates') {
        if (!startTime.ok) return setError(f.startError(startTime.message))
        if (!endTime.ok) return setError(f.finishError(endTime.message))
      }
      return setError(message)
    }
    setSaving(true)
    try {
      await onSave(built)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : f.saveFailed)
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 id={`${id}-title`} className="text-lg font-semibold">{goal ? f.editTitle : f.addTitle}</h3>
      <p className="text-sm text-slate-500">{f.allRequired}</p>

      <div>
        <label htmlFor={`${id}-intention`} className={label}>{f.intention}</label>
        <textarea id={`${id}-intention`} rows={2} value={intention} onChange={(event) => setIntention(event.target.value)} className={input} />
      </div>

      <div>
        <label htmlFor={`${id}-goal`} className={label}>{f.what}</label>
        <textarea id={`${id}-goal`} rows={2} value={title} onChange={(event) => setTitle(event.target.value)} className={input} />
      </div>

      <fieldset>
        <legend className={label}>{f.ambitiousRealistic}</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {[true, false].map((answer) => (
            <label key={String(answer)} className="flex items-center gap-2">
              <input type="radio" name={`${id}-realistic`} checked={ambitiousRealistic === answer} onChange={() => setAmbitiousRealistic(answer)} />
              {answer ? f.yes : f.no}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>{f.period}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateTime24Field id={`${id}-start`} label={f.start} date={start.date} time={start.time} onDateChange={(date) => setStart({ ...start, date })} onTimeChange={(time) => setStart({ ...start, time })} />
          <DateTime24Field id={`${id}-end`} label={f.finish} date={end.date} time={end.time} onDateChange={(date) => setEnd({ ...end, date })} onTimeChange={(time) => setEnd({ ...end, time })} />
        </div>
        <p className="mt-1 text-xs text-slate-500">{f.timesIn(zone)}</p>
      </fieldset>

      <fieldset>
        <legend className={label}>{f.kind}</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {OFFERED_GOAL_KINDS.map((item) => (
            <label key={item} className="flex items-center gap-2">
              <input type="radio" name={`${id}-kind`} checked={kind === item} onChange={() => chooseKind(item)} />
              {f.kinds[item]}
            </label>
          ))}
        </div>
      </fieldset>

      {kind !== '' && (
        <MeasureSelect
          id={`${id}-process`}
          value={processMeasure}
          onChange={(value) => {
            setProcessMeasure(value)
            setProcessTarget(EMPTY_TARGET)
            if (kind === 'process') clearSuccess()
          }}
          measures={measures}
          text={f.processMeasure}
        />
      )}
      {kind === 'outcome' && process && (
        <TargetFields id={`${id}-process-target`} measure={process} name={f.processTargetGroup} title={f.processTargetMeans} state={processTarget} onChange={setProcessTarget} />
      )}
      {kind === 'outcome' && (
        <MeasureSelect
          id={`${id}-outcome`}
          value={outcomeMeasure}
          onChange={(value) => {
            setOutcomeMeasure(value)
            clearSuccess()
          }}
          measures={measures}
          text={f.outcomeMeasure}
        />
      )}

      {kind !== '' && measure && (
        <TargetFields id={id} measure={measure} name={f.successGroup} title={f.successMeans} state={success} onChange={setSuccess} />
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={saving} onClick={() => void save()} className={primary}>{saving ? t.goals.saving : goal ? f.save : f.add}</button>
        <button type="button" disabled={saving} onClick={onCancel} className={secondary}>{t.common.cancel}</button>
      </div>
    </section>
  )
}
