/**
 * The last sub-tab shown in Log (Log / History) and in Dashboard
 * (Overview / Analysis / Goals / Review), remembered on this device (user request
 * 2026-12-03): tapping "Log" or "Dashboard" in the menu opens the sub-tab
 * last shown there, also after a restart.
 *
 * Stored in this device's localStorage (a viewing choice, like the
 * Dashboard period): not synced, not in backups. Anything missing or
 * unreadable takes the default.
 */

export const SUB_TABS_STORAGE_KEY = 'pda.subTabs'

/** Page ids used by App: "logging" is the Log page, "log" is History. */
export type LogTab = 'logging' | 'log'
export type DashboardTab = 'dashboard' | 'analysis' | 'goals' | 'review'

export interface SubTabs {
  log: LogTab
  dashboard: DashboardTab
}

export const DEFAULT_SUB_TABS: SubTabs = { log: 'logging', dashboard: 'dashboard' }

const LOG_TABS: readonly string[] = ['logging', 'log']
const DASHBOARD_TABS: readonly string[] = ['dashboard', 'analysis', 'goals', 'review']

export function parseSubTabs(text: string | null): SubTabs {
  if (text === null) return DEFAULT_SUB_TABS
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return DEFAULT_SUB_TABS
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_SUB_TABS
  const stored = value as Record<string, unknown>
  return {
    log: typeof stored.log === 'string' && LOG_TABS.includes(stored.log) ? (stored.log as LogTab) : DEFAULT_SUB_TABS.log,
    dashboard:
      typeof stored.dashboard === 'string' && DASHBOARD_TABS.includes(stored.dashboard)
        ? (stored.dashboard as DashboardTab)
        : DEFAULT_SUB_TABS.dashboard,
  }
}

export function loadSubTabs(): SubTabs {
  try {
    return parseSubTabs(localStorage.getItem(SUB_TABS_STORAGE_KEY))
  } catch {
    return DEFAULT_SUB_TABS
  }
}

export function saveSubTabs(tabs: SubTabs): void {
  try {
    localStorage.setItem(SUB_TABS_STORAGE_KEY, JSON.stringify(tabs))
  } catch {
    // Storage full or blocked: the choice is simply not remembered.
  }
}
