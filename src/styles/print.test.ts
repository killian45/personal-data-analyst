import { describe, expect, it } from 'vitest'

import stylesheet from '../index.css?raw'

/**
 * Print styles of the review sheet (2026-12-04). jsdom does not apply
 * print styles, so this checks the rules themselves: the rule that shows
 * the sheet must be at least as specific as the one that hides the page,
 * otherwise everything prints invisible (a white PDF, found by the owner).
 */

function printBlock(): string {
  const start = stylesheet.indexOf('@media print {')
  expect(start).toBeGreaterThanOrEqual(0)
  return stylesheet.slice(start)
}

/** CSS specificity [ids, classes/attributes/pseudo-classes, elements] of a simple selector list item. */
function specificity(selector: string): [number, number, number] {
  let rest = selector
  let inner: [number, number, number] = [0, 0, 0]
  // :has(x) counts as its argument.
  rest = rest.replace(/:has\(([^()]*)\)/g, (_, argument: string) => {
    inner = specificity(argument)
    return ' '
  })
  const ids = (rest.match(/#[\w-]+/g) ?? []).length
  const classes = (rest.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length
  const elements = (rest.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length
  return [ids + inner[0], classes + inner[1], elements + inner[2]]
}

function selectorsBefore(block: string, declaration: string): string[] {
  const at = block.indexOf(declaration)
  const open = block.lastIndexOf('{', at)
  const close = block.lastIndexOf('}', open)
  const header = block.slice(Math.max(close + 1, block.indexOf('{') + 1), open)
  return header
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((selector) => selector.trim())
    .filter(Boolean)
}

const compare = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

describe('print styles: only the review sheet, and it is visible', () => {
  it('the rule showing the sheet wins over the rule hiding the page', () => {
    const block = printBlock()
    const [hide] = selectorsBefore(block, 'visibility: hidden')
    const show = selectorsBefore(block, 'visibility: visible')
    expect(hide).toBe('body:has([data-print-only]) *')
    expect(show.length).toBe(2)
    for (const selector of show) expect(compare(specificity(selector), specificity(hide))).toBeGreaterThanOrEqual(0)
    // The rule that shows comes after the one that hides (wins a tie).
    expect(block.indexOf('visibility: visible')).toBeGreaterThan(block.indexOf('visibility: hidden'))
  })

  it('the helper counts specificity as CSS does', () => {
    expect(specificity('body:has([data-print-only]) *')).toEqual([0, 1, 1])
    expect(specificity('[data-print-only] *')).toEqual([0, 1, 0])
    expect(specificity('body:has([data-print-only]) [data-print-only] *')).toEqual([0, 2, 1])
  })
})
