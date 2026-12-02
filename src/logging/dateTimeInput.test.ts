import { describe, expect, it } from 'vitest'

import {
  combineDateAndTime,
  formatDateDMY,
  parseDateDMY,
  parseTime24,
  splitLocalDateTime,
  typeDateDMY,
  typeTime24,
} from './dateTimeInput'

describe('parseTime24', () => {
  it('accepts 24-hour times in several notations', () => {
    expect(parseTime24('14:30')).toBe('14:30')
    expect(parseTime24('8:05')).toBe('08:05')
    expect(parseTime24('14h30')).toBe('14:30')
    expect(parseTime24('14H30')).toBe('14:30')
    expect(parseTime24('14.30')).toBe('14:30')
    expect(parseTime24(' 00:00 ')).toBe('00:00')
    expect(parseTime24('23:59')).toBe('23:59')
  })

  it('rejects invalid or 12-hour times', () => {
    for (const text of ['24:00', '7:60', '2:30 PM', '1430', '14:3', '', 'noon', '-1:00']) {
      expect(parseTime24(text)).toBeNull()
    }
  })
})

describe('parseDateDMY', () => {
  it('reads day/month/year with several separators', () => {
    expect(parseDateDMY('09/11/2026')).toBe('2026-11-09')
    expect(parseDateDMY('9/11/2026')).toBe('2026-11-09')
    expect(parseDateDMY('09.11.2026')).toBe('2026-11-09')
    expect(parseDateDMY('09-11-2026')).toBe('2026-11-09')
    expect(parseDateDMY(' 1/2/2026 ')).toBe('2026-02-01')
  })

  it('reads the day first, never the month first', () => {
    // 03/04 is 3 April, not 4 March.
    expect(parseDateDMY('03/04/2026')).toBe('2026-04-03')
    // 13/01 is valid (13 January); 01/13 is not (no 13th month).
    expect(parseDateDMY('13/01/2026')).toBe('2026-01-13')
    expect(parseDateDMY('01/13/2026')).toBeNull()
  })

  it('accepts 29 February only in leap years', () => {
    expect(parseDateDMY('29/02/2028')).toBe('2028-02-29')
    expect(parseDateDMY('29/02/2026')).toBeNull()
  })

  it('rejects impossible or incomplete dates', () => {
    for (const text of ['31/02/2026', '31/04/2026', '00/11/2026', '11/2026', '2026-11-09', '09/11/26', '']) {
      expect(parseDateDMY(text)).toBeNull()
    }
  })
})

describe('formatDateDMY', () => {
  it('formats an internal date as dd/mm/yyyy', () => {
    expect(formatDateDMY('2026-11-09')).toBe('09/11/2026')
    expect(formatDateDMY('')).toBe('')
  })
})

describe('combineDateAndTime', () => {
  it('combines a typed date and time into a local date-time', () => {
    expect(combineDateAndTime('09/11/2026', '8h05')).toBe('2026-11-09T08:05')
  })

  it('returns null when the date or time is missing or invalid', () => {
    expect(combineDateAndTime('', '08:00')).toBeNull()
    expect(combineDateAndTime('2026-11-09', '08:00')).toBeNull()
    expect(combineDateAndTime('31/02/2026', '08:00')).toBeNull()
    expect(combineDateAndTime('09/11/2026', '')).toBeNull()
    expect(combineDateAndTime('09/11/2026', '25:00')).toBeNull()
  })
})

describe('splitLocalDateTime', () => {
  it('splits into dd/mm/yyyy and HH:mm, dropping seconds', () => {
    expect(splitLocalDateTime('2026-11-09T08:05:30')).toEqual({ date: '09/11/2026', time: '08:05' })
  })
})

/** Types `keys` one at a time, as a phone keyboard does. */
function typeKeys(format: (previous: string, next: string) => string, keys: string, start = ''): string {
  let text = start
  for (const key of keys) text = format(text, text + key)
  return text
}

describe('typeDateDMY (separators written while typing)', () => {
  it('writes "/" after the day and the month, digits only', () => {
    expect(typeKeys(typeDateDMY, '0')).toBe('0')
    expect(typeKeys(typeDateDMY, '09')).toBe('09/')
    expect(typeKeys(typeDateDMY, '0911')).toBe('09/11/')
    expect(typeKeys(typeDateDMY, '09112026')).toBe('09/11/2026')
    expect(parseDateDMY(typeKeys(typeDateDMY, '09112026'))).toBe('2026-11-09')
  })

  it('writes the 0 when the first digit cannot start a two-digit day or month', () => {
    expect(typeKeys(typeDateDMY, '9')).toBe('09/')
    expect(typeKeys(typeDateDMY, '95')).toBe('09/05/')
    expect(typeKeys(typeDateDMY, '31')).toBe('31/')
    expect(typeKeys(typeDateDMY, '1012')).toBe('10/12/')
  })

  it('still accepts separators typed by hand, written as "/"', () => {
    expect(typeKeys(typeDateDMY, '9/11/2026')).toBe('09/11/2026')
    expect(parseDateDMY(typeKeys(typeDateDMY, '1/2/2026'))).toBe('2026-02-01')
    expect(typeKeys(typeDateDMY, '09.11.2026')).toBe('09/11/2026')
    expect(typeKeys(typeDateDMY, '09-11-2026')).toBe('09/11/2026')
    expect(typeKeys(typeDateDMY, '/')).toBe('')
  })

  it('stops at four year digits; text with letters is left as typed (the field then shows its error)', () => {
    expect(typeKeys(typeDateDMY, '091120267')).toBe('09/11/2026')
    expect(typeDateDMY('', '9 Nov 2026')).toBe('9 Nov 2026')
    expect(parseDateDMY(typeDateDMY('', '9 Nov 2026'))).toBeNull()
  })

  it('never changes a deletion, so "/" can be removed', () => {
    expect(typeDateDMY('09/', '09')).toBe('09')
    expect(typeDateDMY('09/11/2026', '09/1/2026')).toBe('09/1/2026')
    expect(typeDateDMY('09', '')).toBe('')
    // Typing again after deleting the separator writes it back.
    expect(typeDateDMY('09', '091')).toBe('09/1')
  })

  it('a pasted date is written with "/"', () => {
    expect(typeDateDMY('', '09.11.2026')).toBe('09/11/2026')
    expect(typeDateDMY('', '09112026')).toBe('09/11/2026')
  })
})

describe('typeTime24 (separator written while typing)', () => {
  it('writes ":" after the hours, digits only', () => {
    expect(typeKeys(typeTime24, '1')).toBe('1')
    expect(typeKeys(typeTime24, '14')).toBe('14:')
    expect(typeKeys(typeTime24, '1430')).toBe('14:30')
    expect(typeKeys(typeTime24, '14305')).toBe('14:30')
    expect(parseTime24(typeKeys(typeTime24, '0805'))).toBe('08:05')
  })

  it('writes the 0 when the first digit cannot start a two-digit hour', () => {
    expect(typeKeys(typeTime24, '7')).toBe('07:')
    expect(typeKeys(typeTime24, '745')).toBe('07:45')
    expect(typeKeys(typeTime24, '2')).toBe('2')
    expect(typeKeys(typeTime24, '23')).toBe('23:')
  })

  it('still accepts separators typed by hand', () => {
    expect(typeKeys(typeTime24, '8:05')).toBe('08:05')
    expect(parseTime24(typeKeys(typeTime24, '1:05'))).toBe('01:05')
    expect(typeKeys(typeTime24, '14h30')).toBe('14:30')
    expect(typeKeys(typeTime24, '14.30')).toBe('14:30')
  })

  it('leaves a 12-hour time as typed, so it is refused, never read as another time', () => {
    expect(typeTime24('', '2:30 PM')).toBe('2:30 PM')
    expect(parseTime24(typeTime24('', '2:30 PM'))).toBeNull()
  })

  it('never changes a deletion', () => {
    expect(typeTime24('14:', '14')).toBe('14')
    expect(typeTime24('14:30', '14:3')).toBe('14:3')
  })
})
