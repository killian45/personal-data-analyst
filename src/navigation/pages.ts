import type { FeatureSwitches } from '../settings/features'
import type { SubTabs } from '../settings/subTabs'

/**
 * Main menu (user request 2026-12-03): Log (Log, History) · Dashboard
 * (Overview, Analysis, Goals, Review) · CRM · Settings & Data (gear icon).
 * Pure functions: which section a page belongs to, which page a menu tap
 * opens, and what is shown when a page's feature is off.
 */

/** "logging" is the Log page, "log" is History (ids kept from before). */
export type Page = 'log' | 'crm' | 'dashboard' | 'analysis' | 'goals' | 'review' | 'logging' | 'data'
export type Section = 'log' | 'dashboard' | 'crm' | 'data'

export function sectionOf(page: Page): Section {
  switch (page) {
    case 'logging':
    case 'log':
      return 'log'
    case 'dashboard':
    case 'analysis':
    case 'goals':
    case 'review':
      return 'dashboard'
    case 'crm':
      return 'crm'
    case 'data':
      return 'data'
  }
}

type FeaturesUsed = Pick<FeatureSwitches, 'goals' | 'crm'>

/** A page whose feature is off: Goals shows the Dashboard overview, CRM shows Log. */
export function shownPageFor(page: Page, features: FeaturesUsed): Page {
  if (page === 'goals' && !features.goals) return 'dashboard'
  if (page === 'crm' && !features.crm) return 'logging'
  return page
}

/** The page a menu tap opens: Log and Dashboard open their last sub-tab. */
export function pageForSection(section: Section, tabs: SubTabs, features: FeaturesUsed): Page {
  switch (section) {
    case 'log':
      return tabs.log
    case 'dashboard':
      return shownPageFor(tabs.dashboard, features)
    case 'crm':
      return shownPageFor('crm', features)
    case 'data':
      return 'data'
  }
}

/** The sub-tabs remembered after showing a page (unchanged for CRM and Settings). */
export function rememberPage(page: Page, tabs: SubTabs): SubTabs {
  if (page === 'logging' || page === 'log') return tabs.log === page ? tabs : { ...tabs, log: page }
  if (page === 'dashboard' || page === 'analysis' || page === 'goals' || page === 'review') {
    return tabs.dashboard === page ? tabs : { ...tabs, dashboard: page }
  }
  return tabs
}
