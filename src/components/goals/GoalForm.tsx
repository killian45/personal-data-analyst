import { useId, useState } from 'react'
import type { FormEvent } from 'react'

import type { Measure } from '../../analysis/measures'
import { parseTarget, RULE_LABELS, targetHint, targetText } from '../../goals/goalFormat'
import { GoalFieldError, OFFERED_GOAL_KINDS, REQUIREMENTS, rulesFor, validateGoal } from '../../goals/goals'
import type { Goal, GoalField, GoalKind, GoalTarget, Requirement, SuccessRule } from '../../goals/goals'
import type { CreateHabitInput } from '../../database/habits'
import type { HabitType } from '../../database/types'
import { fieldsFromInstant, interactionTimeFromFields } from '../../crm/contactForm'
import { getDeviceTimezone } from '../../time/time'
import { messages } from '../../i18n'
import { DateTime24Field } from '../DateTime24Field'
import { HabitForm } from '../habits/HabitForm'
import { habitInputFromForm } from '../habits/habitInput'
import { INITIAL_FORM } from '../habits/habitTypes'
import type { HabitFormValues } from '../habits/habitTypes'

interface GoalFormProps {
  measures: readonly Measure[]
  /** The goal being edited, or null for a new one. */
  goal: Goal | null
  onSave: (goal: Goal) => Promise<void>
  onCancel: () => void
  /** Creates a habit from the goal form; returns its measure id once the measures include it. */
  onCreateHabit: (input: CreateHabitInput) => Promise<string>
}

/** The steps of the form, in order; each explains what it asks. */
const STEPS = ['intention', 'requirements', 'goal', 'period', 'kind', 'progress', 'success'] as const

/** The step that asks for each field (validateGoal's fields). */
const STEP_OF: Record<GoalField, number> = {
  intention: 0,
  requirements: 1,
  title: 2,
  ambitiousRealistic: 2,
  dates: 3,
  order: 3,
  kind: 4,
  progressMeasure: 5,
  progressRule: 5,
  progressTarget: 5,
  progressShare: 5,
  successMeasure: 6,
  rule: 6,
  target: 6,
  share: 6,
}

/** Habit types that give a measure a goal can follow (labels and texts give none). */
const MEASURABLE_HABIT_TYPES: readonly HabitType[] = ['number', 'checkbox', 'stopwatch']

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
 * "Add a goal" / edit a goal, one step at a time, each step explaining
 * what it asks (user request 2026-12-01). Every field is required
 * (docs/GOALS_PLAN.md); "Next" checks the fields of the step shown.
 *
 * The success rule and target apply to the process measure of a process
 * goal, and to the outcome measure of an outcome goal; an outcome goal
 * also has a target of its own on the process measure.
 */
export function GoalForm({ measures, goal, onSave, onCancel, onCreateHabit }: GoalFormProps) {
  const t = messages()
  const f = t.goals.form
  const id = useId()
  const zone = goal?.timezone ?? getDeviceTimezone()
  const successMeasureOf = (measureId: string) => measures.find((measure) => measure.id === measureId)
  const [step, setStep] = useState(0)
  const [intention, setIntention] = useState(goal?.intention ?? '')
  const [requirements, setRequirements] = useState<Partial<Record<Requirement, boolean>>>(goal?.requirements ?? {})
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
  // "Create a new habit": for which measure, and the habit form's values.
  const [newHabitFor, setNewHabitFor] = useState<'process' | 'outcome' | null>(null)
  const [habitForm, setHabitForm] = useState<HabitFormValues>(INITIAL_FORM)
  const [creatingHabit, setCreatingHabit] = useState(false)
  const [habitNote, setHabitNote] = useState('')

  const successMeasure = kind === 'process' ? processMeasure : outcomeMeasure
  const measure = successMeasureOf(successMeasure)
  const process = successMeasureOf(processMeasure)
  const last = STEPS.length - 1
  const stepName = STEPS[step]

  /** The rule and target belong to one measure: typed again when it changes. */
  function clearSuccess() {
    setSuccess(EMPTY_TARGET)
  }

  function chooseKind(next: GoalKind) {
    if ((next === 'process' ? processMeasure : outcomeMeasure) !== successMeasure) clearSuccess()
    setKind(next)
  }

  function chooseProcessMeasure(value: string) {
    setProcessMeasure(value)
    setProcessTarget(EMPTY_TARGET)
    if (kind === 'process') clearSuccess()
  }

  function chooseOutcomeMeasure(value: string) {
    setOutcomeMeasure(value)
    clearSuccess()
  }

  /** The goal as typed so far, and the first problem in it (with the step that asks for it). */
  function check(): { built: Goal; problem: { message: string; step: number } | null } {
    const startTime = interactionTimeFromFields(start.date, start.time, zone)
    const endTime = interactionTimeFromFields(end.date, end.time, zone)
    const now = nowIso()
    // Older process goals may follow another measure: kept unless the process measure changes.
    const keepsProgress = goal !== null && goal.kind === 'process' && kind === 'process' && processMeasure === goal.success.measure
    const built: Goal = {
      ...goal,
      id: goal?.id ?? crypto.randomUUID(),
      intention: intention.trim(),
      // Checked by validateGoal: all four must be answered.
      requirements: requirements as Record<Requirement, boolean>,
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
      return { built, problem: null }
    } catch (caught) {
      const field = caught instanceof GoalFieldError ? caught.field : null
      const problem = (message: string) => ({ built, problem: { message, step: field === null ? last : STEP_OF[field] } })
      // The target and dates keep their precise messages.
      if (field === 'target' && measure) return problem(f.enterTarget(targetHint(measure)))
      if (field === 'progressTarget' && process) return problem(f.enterTarget(targetHint(process)))
      if (field === 'dates') {
        if (!startTime.ok) return problem(f.startError(startTime.message))
        if (!endTime.ok) return problem(f.finishError(endTime.message))
      }
      return problem(caught instanceof Error ? caught.message : f.somethingMissing)
    }
  }

  function goTo(next: number) {
    setError('')
    setHabitNote('')
    setNewHabitFor(null)
    setStep(next)
  }

  /** Next step, unless this step (or an earlier one) is not complete. */
  function next() {
    const { problem } = check()
    if (problem && problem.step <= step) {
      goTo(problem.step)
      setError(problem.message)
      return
    }
    goTo(step + 1)
  }

  async function save() {
    const { built, problem } = check()
    if (problem) {
      goTo(problem.step)
      setError(problem.message)
      return
    }
    setError('')
    setSaving(true)
    try {
      await onSave(built)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : f.saveFailed)
      setSaving(false)
    }
  }

  async function createHabit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setHabitNote('')
    setCreatingHabit(true)
    try {
      const input = habitInputFromForm(habitForm)
      const measureId = await onCreateHabit(input)
      if (newHabitFor === 'outcome') chooseOutcomeMeasure(measureId)
      else chooseProcessMeasure(measureId)
      setNewHabitFor(null)
      setHabitForm(INITIAL_FORM)
      setHabitNote(f.habitCreated(input.name.trim()))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t.app.errors.unexpected)
    } finally {
      setCreatingHabit(false)
    }
  }

  /** A measure menu with "Create a new habit" below it. */
  function measureChoice(which: 'process' | 'outcome') {
    return (
      <div className="space-y-2">
        <MeasureSelect
          id={`${id}-${which}`}
          value={which === 'process' ? processMeasure : outcomeMeasure}
          onChange={which === 'process' ? chooseProcessMeasure : chooseOutcomeMeasure}
          measures={measures}
          text={which === 'process' ? f.processMeasure : f.outcomeMeasure}
        />
        {newHabitFor === which ? (
          <HabitForm
            form={habitForm}
            setForm={setHabitForm}
            editingHabit={null}
            saving={creatingHabit}
            onSubmit={(event) => void createHabit(event)}
            onCancel={() => { setNewHabitFor(null); setHabitForm(INITIAL_FORM) }}
            types={MEASURABLE_HABIT_TYPES}
            canCancel
          />
        ) : (
          <button type="button" onClick={() => { setHabitNote(''); setHabitForm(INITIAL_FORM); setNewHabitFor(which) }} className={secondary}>{f.newHabit}</button>
        )}
      </div>
    )
  }

  const steps = f.steps
  const help =
    stepName === 'progress' ? (kind === 'outcome' ? steps.progress.helpOutcome : steps.progress.helpProcess)
      : stepName === 'success' ? (kind === 'outcome' ? steps.success.helpOutcome : steps.success.helpProcess(process?.label ?? ''))
        : steps[stepName].help

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 id={`${id}-title`} className="text-lg font-semibold">{goal ? f.editTitle : f.addTitle}</h3>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{f.stepOf(step + 1, STEPS.length)}</p>
        <h4 className="text-base font-semibold">{steps[stepName].title}</h4>
      </div>
      <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{help}</p>

      {stepName === 'intention' && (
        <div>
          <label htmlFor={`${id}-intention`} className={label}>{f.intention}</label>
          <textarea id={`${id}-intention`} rows={2} value={intention} onChange={(event) => setIntention(event.target.value)} className={input} />
        </div>
      )}

      {stepName === 'requirements' && REQUIREMENTS.map((key) => {
        const item = f.requirements[key]
        return (
          <fieldset key={key} className="space-y-2 rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-sm"><span className="font-semibold">{item.name}</span> — {item.question}</legend>
            <p className="text-xs text-slate-600">{item.example}</p>
            <div className="flex flex-wrap gap-4 text-sm">
              {[true, false].map((answer) => (
                <label key={String(answer)} className="flex items-center gap-2">
                  <input type="radio" name={`${id}-${key}`} checked={requirements[key] === answer} onChange={() => setRequirements({ ...requirements, [key]: answer })} />
                  {answer ? f.yes : f.no}
                </label>
              ))}
            </div>
          </fieldset>
        )
      })}

      {stepName === 'goal' && (
        <>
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
        </>
      )}

      {stepName === 'period' && (
        <fieldset>
          <legend className="sr-only">{f.period}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <DateTime24Field id={`${id}-start`} label={f.start} date={start.date} time={start.time} onDateChange={(date) => setStart({ ...start, date })} onTimeChange={(time) => setStart({ ...start, time })} />
            <DateTime24Field id={`${id}-end`} label={f.finish} date={end.date} time={end.time} onDateChange={(date) => setEnd({ ...end, date })} onTimeChange={(time) => setEnd({ ...end, time })} />
          </div>
          <p className="mt-1 text-xs text-slate-500">{f.timesIn(zone)}</p>
        </fieldset>
      )}

      {stepName === 'kind' && (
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
      )}

      {stepName === 'progress' && (
        <>
          {measureChoice('process')}
          {kind === 'outcome' && process && (
            <TargetFields id={`${id}-process-target`} measure={process} name={f.processTargetGroup} title={f.processTargetMeans} state={processTarget} onChange={setProcessTarget} />
          )}
        </>
      )}

      {stepName === 'success' && (
        <>
          {kind === 'outcome' && measureChoice('outcome')}
          {measure && (
            <TargetFields id={id} measure={measure} name={f.successGroup} title={f.successMeans} state={success} onChange={setSuccess} />
          )}
        </>
      )}

      {habitNote && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{habitNote}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {step > 0 && <button type="button" disabled={saving} onClick={() => goTo(step - 1)} className={secondary}>{f.back}</button>}
        {step < last && <button type="button" disabled={saving || newHabitFor !== null} onClick={next} className={primary}>{f.next}</button>}
        {(step === last || goal !== null) && (
          <button type="button" disabled={saving || newHabitFor !== null} onClick={() => void save()} className={step === last ? primary : secondary}>{saving ? t.goals.saving : goal ? f.save : f.add}</button>
        )}
        <button type="button" disabled={saving} onClick={onCancel} className={secondary}>{t.common.cancel}</button>
      </div>
    </section>
  )
}
