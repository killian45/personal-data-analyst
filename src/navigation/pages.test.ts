import { describe, expect, it } from 'vitest'

import { DEFAULT_SUB_TABS } from '../settings/subTabs'
import { pageForSection, rememberPage, sectionOf, shownPageFor } from './pages'

const ALL_ON = { goals: true, crm: true }

describe('main menu sections', () => {
  it('puts every former page in one of the four sections', () => {
    expect(sectionOf('logging')).toBe('log')
    expect(sectionOf('log')).toBe('log')
    expect(sectionOf('dashboard')).toBe('dashboard')
    expect(sectionOf('analysis')).toBe('dashboard')
    expect(sectionOf('goals')).toBe('dashboard')
    expect(sectionOf('review')).toBe('dashboard')
    expect(sectionOf('crm')).toBe('crm')
    expect(sectionOf('data')).toBe('data')
  })

  it('a page whose feature is off: Goals → Dashboard overview, CRM → Log', () => {
    expect(shownPageFor('goals', { goals: false, crm: true })).toBe('dashboard')
    expect(shownPageFor('crm', { goals: true, crm: false })).toBe('logging')
    expect(shownPageFor('goals', ALL_ON)).toBe('goals')
    expect(shownPageFor('analysis', { goals: false, crm: false })).toBe('analysis')
  })
})

describe('menu taps open the last sub-tab', () => {
  it('defaults: Log → Log page, Dashboard → Overview', () => {
    expect(pageForSection('log', DEFAULT_SUB_TABS, ALL_ON)).toBe('logging')
    expect(pageForSection('dashboard', DEFAULT_SUB_TABS, ALL_ON)).toBe('dashboard')
    expect(pageForSection('crm', DEFAULT_SUB_TABS, ALL_ON)).toBe('crm')
    expect(pageForSection('data', DEFAULT_SUB_TABS, ALL_ON)).toBe('data')
  })

  it('remembered History and Analysis are opened again', () => {
    const tabs = { log: 'log', dashboard: 'analysis' } as const
    expect(pageForSection('log', tabs, ALL_ON)).toBe('log')
    expect(pageForSection('dashboard', tabs, ALL_ON)).toBe('analysis')
  })

  it('remembered Goals with Goals turned off opens the overview', () => {
    expect(pageForSection('dashboard', { log: 'logging', dashboard: 'goals' }, { goals: false, crm: true })).toBe('dashboard')
  })

  it('remembers Log and Dashboard sub-tabs only; same object when nothing changes', () => {
    expect(rememberPage('log', DEFAULT_SUB_TABS)).toEqual({ log: 'log', dashboard: 'dashboard' })
    expect(rememberPage('goals', DEFAULT_SUB_TABS)).toEqual({ log: 'logging', dashboard: 'goals' })
    expect(rememberPage('review', DEFAULT_SUB_TABS)).toEqual({ log: 'logging', dashboard: 'review' })
    expect(rememberPage('crm', DEFAULT_SUB_TABS)).toBe(DEFAULT_SUB_TABS)
    expect(rememberPage('data', DEFAULT_SUB_TABS)).toBe(DEFAULT_SUB_TABS)
    expect(rememberPage('logging', DEFAULT_SUB_TABS)).toBe(DEFAULT_SUB_TABS)
  })
})
