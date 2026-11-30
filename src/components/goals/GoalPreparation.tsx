import { useId } from 'react'

import { messages } from '../../i18n'

interface GoalPreparationProps {
  onReady: () => void
  onCancel: () => void
}

/** Shown after "Add a goal": what to have thought through (and written down) first. */
export function GoalPreparation({ onReady, onCancel }: GoalPreparationProps) {
  const t = messages()
  const p = t.goals.prepare
  const id = useId()
  return (
    <section aria-labelledby={id} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 id={id} className="text-lg font-semibold">{p.title}</h3>
      <div className="space-y-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
        <p>{p.intro}</p>
        <ol className="list-decimal space-y-1 pl-5">
          {p.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onReady} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">{p.ready}</button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100">{t.common.cancel}</button>
      </div>
    </section>
  )
}
