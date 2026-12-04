import { describe, expect, it } from 'vitest'

import { comparisonPeriod, isCalendarQuarter, lastFullQuarter, quarterOf, yearEarlierPeriod } from './reviewPeriod'

describe('review periods (local dates, calendar arithmetic)', () => {
  it('the last full quarter before today', () => {
    expect(lastFullQuarter('2026-12-04')).toEqual({ start: '2026-07-01', end: '2026-09-30' })
    expect(lastFullQuarter('2026-10-01')).toEqual({ start: '2026-07-01', end: '2026-09-30' })
    expect(lastFullQuarter('2026-09-30')).toEqual({ start: '2026-04-01', end: '2026-06-30' })
    // January: the last quarter of the year before.
    expect(lastFullQuarter('2027-01-15')).toEqual({ start: '2026-10-01', end: '2026-12-31' })
  })

  it('quarters: Q1 of a leap year has 91 days, Q4 ends on 31/12', () => {
    expect(quarterOf('2028-02-29')).toEqual({ start: '2028-01-01', end: '2028-03-31' })
    expect(quarterOf('2026-11-15')).toEqual({ start: '2026-10-01', end: '2026-12-31' })
    expect(isCalendarQuarter({ start: '2026-07-01', end: '2026-09-30' })).toBe(true)
    expect(isCalendarQuarter({ start: '2026-07-01', end: '2026-09-29' })).toBe(false)
  })

  it('a quarter is compared with the quarter before (choice A); other dates with the period of equal length', () => {
    // Jul–Sep (92 days) vs Apr–Jun (91 days), not 31/03–30/06.
    expect(comparisonPeriod({ start: '2026-07-01', end: '2026-09-30' })).toEqual({ start: '2026-04-01', end: '2026-06-30' })
    // Q1 vs Q4 of the year before.
    expect(comparisonPeriod({ start: '2027-01-01', end: '2027-03-31' })).toEqual({ start: '2026-10-01', end: '2026-12-31' })
    // 10 days → the 10 days before.
    expect(comparisonPeriod({ start: '2026-07-01', end: '2026-07-10' })).toEqual({ start: '2026-06-21', end: '2026-06-30' })
  })

  it('the clock change of 25/10/2026 does not change the number of days', () => {
    // Oct–Dec 2026 contains the autumn change: still 92 calendar days, compared with Jul–Sep.
    expect(comparisonPeriod({ start: '2026-10-01', end: '2026-12-31' })).toEqual({ start: '2026-07-01', end: '2026-09-30' })
    // A custom range across the spring change of 28/03/2027: 7 days → the 7 days before.
    expect(comparisonPeriod({ start: '2027-03-25', end: '2027-03-31' })).toEqual({ start: '2027-03-18', end: '2027-03-24' })
  })

  it('one year earlier: the same dates, 29 February becomes 28 February', () => {
    expect(yearEarlierPeriod({ start: '2026-07-01', end: '2026-09-30' })).toEqual({ start: '2025-07-01', end: '2025-09-30' })
    expect(yearEarlierPeriod({ start: '2028-02-01', end: '2028-02-29' })).toEqual({ start: '2027-02-01', end: '2027-02-28' })
  })
})
