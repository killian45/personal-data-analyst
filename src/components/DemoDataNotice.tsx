import { useState } from 'react'

import type { PersonalDataDatabase } from '../database/db'
import { removeDemoData } from '../demo/demoData'
import { notifyDemoChanged, useHasDemoData } from '../demo/useDemoData'
import { messages } from '../i18n'

/**
 * "Demo data" banner (every page) and Settings & Data panel (Phase 4,
 * spec "Starter habits and demo data"). Shown only while demo data is on
 * this device; "Remove demo data" asks for confirmation on the page, then
 * removes it in one step (src/demo/demoData.ts).
 */
export function DemoDataNotice({
  database,
  variant,
  onRemoved,
}: {
  database: PersonalDataDatabase
  variant: 'banner' | 'settings'
  onRemoved: () => void
}) {
  const t = messages().demo
  const demo = useHasDemoData(database)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  async function remove() {
    setBusy(true)
    try {
      const removed = await removeDemoData(database)
      setResult({ tone: 'success', text: removed.keptHabits.length > 0 ? `${t.removed} ${t.kept(removed.keptHabits.join(', '))}` : t.removed })
      setConfirming(false)
      notifyDemoChanged()
      onRemoved()
    } catch (error) {
      console.error('Demo data could not be removed:', error)
      setResult({ tone: 'error', text: t.failed })
    } finally {
      setBusy(false)
    }
  }

  if (!demo) {
    // After removal, the result stays visible on the banner.
    return result && variant === 'banner' ? (
      <p role={result.tone === 'error' ? 'alert' : 'status'} className={`mb-6 rounded-lg p-3 text-sm ${result.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
        {result.text}
      </p>
    ) : null
  }

  const actions = confirming ? (
    <div className="mt-2 space-y-2">
      <p className="font-medium">{t.confirm}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" autoFocus onClick={() => setConfirming(false)}>
          {t.cancel}
        </button>
        <button type="button" disabled={busy} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50" onClick={() => void remove()}>
          {busy ? t.removing : t.confirmButton}
        </button>
      </div>
    </div>
  ) : (
    <button type="button" className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" onClick={() => setConfirming(true)}>
      {t.remove}
    </button>
  )

  return (
    <section
      aria-label={t.settingsTitle}
      className={variant === 'banner' ? 'mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800' : 'rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800 shadow-sm'}
    >
      {variant === 'settings' && <h3 className="text-lg font-semibold">{t.settingsTitle}</h3>}
      <p>{variant === 'banner' ? t.banner : t.settingsText}</p>
      {actions}
      {result?.tone === 'error' && (
        <p role="alert" className="mt-2 text-red-700">
          {result.text}
        </p>
      )}
    </section>
  )
}
