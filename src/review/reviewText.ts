import { formatMeasureValue } from '../analysis/format'
import { describeSuccess, formatProgressValue, progressStatusText } from '../goals/goalFormat'
import { formatNumber, messages } from '../i18n'
import { formatDateDMY } from '../logging/dateTimeInput'
import type { DateRange } from '../stats/delta'
import { formatDuration } from '../stopwatch/duration'

import type { ComparisonFigure, MeasureLine, PeriodFigure, ReviewSheet } from './reviewSheet'

/**
 * The review sheet as text, in the app's language (Phase 3, 2026-12-04).
 * Pure. The screen shows these exact rows and the Markdown file is made
 * from them, so both carry the same figures. Wording is descriptive only:
 * "higher", "lower", "later", never a cause.
 */

export interface TextRow {
  label: string
  text: string
}

export interface TextBlock {
  title: string
  rows: TextRow[]
}

export interface SheetText {
  title: string
  note: string
  measures: TextBlock[]
  goals: TextBlock[]
  /** Comments by habit; null when not added. */
  comments: { title: string; items: string[] }[] | null
}

type MeasureInfo = MeasureLine['measure']

function dates(range: DateRange): string {
  return messages().review.dates(formatDateDMY(range.start), formatDateDMY(range.end))
}

function percent(value: number): string {
  return messages().review.percent(formatNumber(Math.round(value)))
}

function valueText(measure: MeasureInfo, figure: PeriodFigure): string {
  const t = messages().review
  if (figure.value === null) return t.notEnough
  if (measure.kind === 'binary') return t.doneShare(percent(figure.value * 100))
  if (measure.kind === 'clock') return t.averageTime(formatMeasureValue(measure, figure.value))
  return t.average(formatMeasureValue(measure, figure.value), measure.per === 'night' ? t.night : t.day)
}

function daysText(measure: MeasureInfo, figure: PeriodFigure): string {
  return messages().review.daysWithData(figure.daysWithData, figure.days, measure.per === 'night')
}

/** How this period differs from the compared one ("0.4 higher (+13 %)"). */
function changeText(measure: MeasureInfo, current: PeriodFigure, other: ComparisonFigure): string {
  const t = messages().review.change
  if (other.insufficient || other.absolute === null || current.value === null || other.value === null) return messages().review.notEnoughToCompare
  if (measure.kind === 'binary') {
    const points = Math.round(current.value * 100) - Math.round(other.value * 100)
    if (points === 0) return t.sameShare
    return points > 0 ? t.pointsHigher(formatNumber(points)) : t.pointsLower(formatNumber(-points))
  }
  const change = other.absolute
  if (measure.kind === 'clock' || measure.kind === 'duration') {
    const minutes = Math.round(Math.abs(change) * 60)
    if (minutes === 0) return t.same
    const amount = minutes < 60 ? `${minutes} min` : formatDuration(minutes * 60_000)
    if (measure.kind === 'clock') return change > 0 ? t.later(amount) : t.earlier(amount)
    return change > 0 ? t.more(amount) : t.less(amount)
  }
  const amount = formatMeasureValue(measure, Math.abs(change))
  if (/^0([ ]|$)/.test(amount)) return t.same
  const share = other.percent === null ? '' : ` (${other.percent > 0 ? '+' : '−'}${percent(Math.abs(other.percent))})`
  return (change > 0 ? t.higher(amount) : t.lower(amount)) + share
}

function measureBlock(line: MeasureLine): TextBlock {
  const t = messages().review
  const { measure, current } = line
  const rows: TextRow[] = [{ label: t.thisPeriod, text: `${valueText(measure, current)} · ${daysText(measure, current)}` }]
  const comparisons: [string, ComparisonFigure][] = [[t.previous(dates(line.previous.range)), line.previous]]
  if (line.yearEarlier) comparisons.push([t.yearEarlier(dates(line.yearEarlier.range)), line.yearEarlier])
  for (const [label, other] of comparisons) {
    rows.push({ label, text: `${valueText(measure, other)} · ${daysText(measure, other)} · ${changeText(measure, current, other)}` })
  }
  return { title: measure.label, rows }
}

export function reviewText(sheet: ReviewSheet, today: string): SheetText {
  const t = messages().review
  return {
    title: t.sheetTitle(dates(sheet.range)),
    note: t.note(formatDateDMY(today), sheet.days),
    measures: sheet.measures.map(measureBlock),
    goals: sheet.goals.map((line) => {
      const rows: TextRow[] = [{ label: t.goalDates, text: dates(line.period) }]
      if (!line.measure) {
        rows.push({ label: t.goalStatus, text: t.goalMeasureMissing })
      } else {
        rows.push({ label: t.goalTarget, text: describeSuccess(line.goal, line.measure) })
        const progress = line.progress
        const parts = [progressStatusText(progress)]
        if (progress && progress.value !== null) {
          parts.push(formatProgressValue(line.goal, line.measure, progress.value))
          parts.push(t.goalDaysWithData(progress.daysWithData, progress.daysElapsed))
        }
        rows.push({ label: t.goalStatus, text: parts.join(' · ') })
      }
      return { title: line.goal.title, rows }
    }),
    comments: sheet.comments && sheet.comments.map((habit) => ({ title: habit.habitName, items: habit.comments.map((item) => t.labelled(formatDateDMY(item.date), item.text)) })),
  }
}

/** User text in Markdown: on one line, with Markdown signs written as plain characters. */
function plain(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').replace(/([\\`*_[\]#<>|])/g, '\\$1')
}

/** The sheet as a Markdown file (same rows as the screen). */
export function reviewMarkdown(text: SheetText): string {
  const t = messages().review
  const lines: string[] = [`# ${plain(text.title)}`, '', plain(text.note), '']
  const block = (item: TextBlock) => {
    lines.push(`### ${plain(item.title)}`, '')
    for (const row of item.rows) lines.push(`- ${t.labelled(`**${plain(row.label)}**`, plain(row.text))}`)
    lines.push('')
  }
  if (text.measures.length > 0) {
    lines.push(`## ${t.measuresHeading}`, '')
    text.measures.forEach(block)
  }
  if (text.goals.length > 0) {
    lines.push(`## ${t.goalsHeading}`, '')
    text.goals.forEach(block)
  }
  if (text.comments && text.comments.length > 0) {
    lines.push(`## ${t.commentsHeading}`, '')
    for (const habit of text.comments) {
      lines.push(`### ${plain(habit.title)}`, '')
      for (const item of habit.items) lines.push(`- ${plain(item)}`)
      lines.push('')
    }
  }
  return `${lines.join('\n').trimEnd()}\n`
}
