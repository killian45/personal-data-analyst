import { describe, expect, it } from 'vitest'

import { DEFAULT_SUB_TABS, loadSubTabs, parseSubTabs, saveSubTabs, SUB_TABS_STORAGE_KEY } from './subTabs'

describe('remembered sub-tabs (per device)', () => {
  it('reads a stored choice', () => {
    expect(parseSubTabs('{"log":"log","dashboard":"goals"}')).toEqual({ log: 'log', dashboard: 'goals' })
    expect(parseSubTabs('{"log":"logging","dashboard":"review"}')).toEqual({ log: 'logging', dashboard: 'review' })
  })

  it('anything missing, unknown or unreadable takes the default', () => {
    expect(parseSubTabs(null)).toEqual(DEFAULT_SUB_TABS)
    expect(parseSubTabs('not json')).toEqual(DEFAULT_SUB_TABS)
    expect(parseSubTabs('[1]')).toEqual(DEFAULT_SUB_TABS)
    expect(parseSubTabs('{"log":"crm","dashboard":5}')).toEqual(DEFAULT_SUB_TABS)
    expect(parseSubTabs('{"dashboard":"analysis"}')).toEqual({ log: 'logging', dashboard: 'analysis' })
  })

  it('saves and loads on this device', () => {
    saveSubTabs({ log: 'log', dashboard: 'analysis' })
    expect(localStorage.getItem(SUB_TABS_STORAGE_KEY)).toBe('{"log":"log","dashboard":"analysis"}')
    expect(loadSubTabs()).toEqual({ log: 'log', dashboard: 'analysis' })
  })
})
