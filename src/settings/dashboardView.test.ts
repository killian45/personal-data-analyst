import { afterEach, describe, expect, it } from 'vitest'

import { DASHBOARD_VIEW_STORAGE_KEY, DEFAULT_DASHBOARD_VIEW, loadDashboardView, parseDashboardView, saveDashboardView } from './dashboardView'

describe('Dashboard view (remembered on this device)', () => {
  afterEach(() => localStorage.removeItem(DASHBOARD_VIEW_STORAGE_KEY))

  it('is 7 days by day until chosen', () => {
    expect(DEFAULT_DASHBOARD_VIEW).toEqual({ preset: '7d', aggregation: 'day', customFrom: '', customTo: '' })
    expect(loadDashboardView()).toEqual(DEFAULT_DASHBOARD_VIEW)
  })

  it('keeps what was saved, custom dates included', () => {
    const view = { preset: 'custom' as const, aggregation: 'month' as const, customFrom: '01/10/2026', customTo: '31/10/2026' }
    saveDashboardView(view)
    expect(loadDashboardView()).toEqual(view)
  })

  it('takes the default for anything missing or unreadable', () => {
    expect(parseDashboardView('not json')).toEqual(DEFAULT_DASHBOARD_VIEW)
    expect(parseDashboardView('null')).toEqual(DEFAULT_DASHBOARD_VIEW)
    expect(parseDashboardView('{"preset":"1y","aggregation":"hour","customFrom":5}')).toEqual(DEFAULT_DASHBOARD_VIEW)
    expect(parseDashboardView('{"preset":"90d"}')).toEqual({ ...DEFAULT_DASHBOARD_VIEW, preset: '90d' })
    expect(parseDashboardView(JSON.stringify({ preset: 'custom', customFrom: 'x'.repeat(50) })).customFrom).toBe('')
  })
})
