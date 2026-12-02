import { messages } from '../i18n'
/**
 * Helpers for the date (dd/mm/yyyy) and 24-hour time fields.
 *
 * The browser's own date and time fields choose their format (mm/dd/yyyy,
 * AM/PM...) from the browser language, which the app cannot control. The
 * app therefore uses its own text fields: dates are typed as dd/mm/yyyy
 * and times on the 24-hour clock. Internally dates are "YYYY-MM-DD".
 */

const TIME_24H = /^(\d{1,2})[:hH.](\d{2})$/
const DATE_DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Reads a date typed as day/month/year and returns "YYYY-MM-DD",
 * or null if it is not a real calendar date.
 *
 * Accepted: "09/11/2026", "9/11/2026", "09.11.2026", "09-11-2026".
 * Rejected: "31/02/2026", "11/2026", "2026-11-09", "".
 */
export function parseDateDMY(text: string): string | null {
  const match = DATE_DMY.exec(text.trim())

  if (!match) {
    return null
  }

  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  return `${match[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Formats "YYYY-MM-DD" as "dd/mm/yyyy" ("" stays ""). */
export function formatDateDMY(isoDate: string): string {
  const match = ISO_DATE.exec(isoDate)

  return match ? `${match[3]}/${match[2]}/${match[1]}` : ''
}

/**
 * Reads a 24-hour time typed by the user and returns "HH:mm",
 * or null if it is not a valid time.
 *
 * Accepted: "14:30", "8:05", "14h30", "14H30", "14.30".
 * Rejected: "24:00", "7:60", "2:30 PM", "1430", "".
 */
export function parseTime24(text: string): string | null {
  const match = TIME_24H.exec(text.trim())

  if (!match) {
    return null
  }

  const hours = Number(match[1])
  const minutes = Number(match[2])

  if (hours > 23 || minutes > 59) {
    return null
  }

  return `${String(hours).padStart(2, '0')}:${match[2]}`
}

/**
 * Combines a typed date (dd/mm/yyyy) and a typed 24-hour time into a
 * local date-time ("YYYY-MM-DDTHH:mm"), or null if either is invalid.
 */
export function combineDateAndTime(
  dateText: string,
  timeText: string,
): string | null {
  const date = parseDateDMY(dateText)
  const time = parseTime24(timeText)

  if (date === null || time === null) {
    return null
  }

  return `${date}T${time}`
}

/**
 * Splits a local date-time ("YYYY-MM-DDTHH:mm[:ss]") into the texts shown
 * in the date (dd/mm/yyyy) and time (HH:mm) fields.
 */
export function splitLocalDateTime(localDateTime: string): {
  date: string
  time: string
} {
  return {
    date: formatDateDMY(localDateTime.slice(0, 10)),
    time: localDateTime.slice(11, 16),
  }
}

/** The message for a date or time that cannot be read (current language). */
export function invalidDateTimeMessage(): string {
  return messages().inputText.invalidDateTime
}

interface SeparatorSpec {
  /** The separator the app writes. */
  separator: string
  /** Characters the user may type as a separator (written as `separator`). */
  accepted: RegExp
  /** Most digits in each part, from first to last. */
  sizes: readonly number[]
  /**
   * Per part (all but the last): a first digit above this cannot start a
   * two-digit number, so a "0" is written before it ("5" → "05/").
   */
  padAbove: readonly number[]
}

const DATE_SEPARATORS: SeparatorSpec = { separator: '/', accepted: /[/.\- ]/, sizes: [2, 2, 4], padAbove: [3, 1] }
const TIME_SEPARATORS: SeparatorSpec = { separator: ':', accepted: /[:hH. ]/, sizes: [2, 2], padAbove: [2] }

/**
 * Writes the separators while the user types, for phone keyboards that
 * offer digits only. Deleting (the text gets shorter or keeps its length)
 * is never changed, so a separator can always be removed; nor is text
 * with other characters.
 */
function withSeparators(previous: string, next: string, spec: SeparatorSpec): string {
  if (next.length <= previous.length) return next
  // Anything else typed ("2:30 PM", "Nov"): left as it is, so the field
  // explains the problem instead of silently reading another value.
  if ([...next].some((char) => !(char >= '0' && char <= '9') && !spec.accepted.test(char))) return next
  const last = spec.sizes.length - 1
  let out = ''
  let part = 0
  let digits = 0
  for (const char of next) {
    if (char >= '0' && char <= '9') {
      if (part < last && digits === spec.sizes[part]) {
        out += spec.separator
        part += 1
        digits = 0
      }
      if (digits === spec.sizes[part]) continue
      if (part < last && digits === 0 && Number(char) > spec.padAbove[part]) {
        out += `0${char}`
        digits = 2
      } else {
        out += char
        digits += 1
      }
    } else if (spec.accepted.test(char) && part < last && digits > 0) {
      out += spec.separator
      part += 1
      digits = 0
    }
  }
  if (part < last && digits === spec.sizes[part]) out += spec.separator
  return out
}

/**
 * The date field's text after typing: "/" is written after the day and
 * the month ("0911" → "09/11/"). "9/11" and "09.11" still work.
 */
export function typeDateDMY(previous: string, next: string): string {
  return withSeparators(previous, next, DATE_SEPARATORS)
}

/**
 * The time field's text after typing: ":" is written after the hours
 * ("1430" → "14:30", "7" → "07:"). "8:05" and "14h30" still work.
 */
export function typeTime24(previous: string, next: string): string {
  return withSeparators(previous, next, TIME_SEPARATORS)
}
