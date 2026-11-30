import { describe, expect, it } from 'vitest'

import {
  clockTargetToAxisHours,
  isValidSleepTargetValue,
  parseDurationHM,
} from './sleepTargets'

describe('parseDurationHM', () => {
  it('reads hours and minutes in several notations', () => {
    expect(parseDurationHM('7:30')).toBe(450)
    expect(parseDurationHM('7h30')).toBe(450)
    expect(parseDurationHM('8')).toBe(480)
    expect(parseDurationHM('0:01')).toBe(1)
  })

  it('rejects invalid durations', () => {
    for (const text of ['', '7:60', '24:00', '0:00', 'eight', '7:5']) {
      expect(parseDurationHM(text)).toBeNull()
    }
  })
})

describe('clockTargetToAxisHours', () => {
  it('places bedtime targets before noon after midnight', () => {
    expect(clockTargetToAxisHours('23:00', 'bedtime')).toBe(23)
    expect(clockTargetToAxisHours('00:30', 'bedtime')).toBe(24.5)
    expect(clockTargetToAxisHours('12:00', 'bedtime')).toBe(12)
  })

  it('places wake targets before 20:00 on the next morning', () => {
    expect(clockTargetToAxisHours('07:00', 'wakeTime')).toBe(31)
    expect(clockTargetToAxisHours('13:30', 'wakeTime')).toBe(37.5)
    expect(clockTargetToAxisHours('20:00', 'wakeTime')).toBe(20)
  })
})

describe('isValidSleepTargetValue', () => {
  it('accepts only the stored formats', () => {
    expect(isValidSleepTargetValue('target.sleepDuration', '7:30')).toBe(true)
    expect(isValidSleepTargetValue('target.sleepDuration', '7h30')).toBe(false)
    expect(isValidSleepTargetValue('target.bedtime', '23:00')).toBe(true)
    expect(isValidSleepTargetValue('target.bedtime', '11 PM')).toBe(false)
    expect(isValidSleepTargetValue('displayTimezone', 'anything')).toBe(true)
  })
})
