import type { Aggregation, RangePreset } from '../dashboard/periods'

/**
 * The Dashboard's period and grouping, remembered on this device (user
 * request 2026-12-02): after a reload or a visit to another page, the
 * Dashboard opens on the same 7/30/90 days (or custom dates) and the same
 * day/week/month grouping. Default: 7 days by day.
 *
 * Stored in this device's localStorage (a viewing choice, like the
 * feature switches): the phone and the computer may prefer different
 * periods. Moving back in time with ← → is not remembered, so the
 * Dashboard always opens on the period ending today.
 */

export const DASHBOARD_VIEW_STORAGE_KEY = 'pda.dashboardView'

export interface DashboardView {
  preset: RangePreset
  aggregation: Aggregation
  /** Custom range as typed (DD/MM/YYYY), used when preset is "custom". */
  customFrom: string
  customTo: string
}

export const DEFAULT_DASHBOARD_VIEW: DashboardView = { preset: '7d', aggregation: 'day', customFrom: '', customTo: '' }

const PRESETS: readonly string[] = ['7d', '30d', '90d', 'custom']
const AGGREGATIONS: readonly string[] = ['day', 'week', 'month']

/** Reads a stored view; anything missing or unreadable takes the default. */
export function parseDashboardView(text: string | null): DashboardView {
  if (text === null) return DEFAULT_DASHBOARD_VIEW
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return DEFAULT_DASHBOARD_VIEW
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_DASHBOARD_VIEW
  const stored = value as Record<string, unknown>
  const text20 = (item: unknown) => (typeof item === 'string' && item.length <= 20 ? item : '')
  return {
    preset: typeof stored.preset === 'string' && PRESETS.includes(stored.preset) ? (stored.preset as RangePreset) : DEFAULT_DASHBOARD_VIEW.preset,
    aggregation:
      typeof stored.aggregation === 'string' && AGGREGATIONS.includes(stored.aggregation)
        ? (stored.aggregation as Aggregation)
        : DEFAULT_DASHBOARD_VIEW.aggregation,
    customFrom: text20(stored.customFrom),
    customTo: text20(stored.customTo),
  }
}

export function loadDashboardView(): DashboardView {
  try {
    return parseDashboardView(localStorage.getItem(DASHBOARD_VIEW_STORAGE_KEY))
  } catch {
    return DEFAULT_DASHBOARD_VIEW
  }
}

export function saveDashboardView(view: DashboardView): void {
  try {
    localStorage.setItem(DASHBOARD_VIEW_STORAGE_KEY, JSON.stringify(view))
  } catch {
    // Storage full or blocked: the choice is simply not remembered.
  }
}
