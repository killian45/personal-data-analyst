import { describe, expect, it } from 'vitest'

import stylesheet from '../index.css?raw'

/**
 * Field edges (WCAG 1.4.11, 2026-12-02): fields drawn with border-slate-300
 * get a slate-500 edge (≥ 3:1) in light and dark mode, and stay blue when
 * focused. The browser test cannot draw the page, so the rules are checked.
 */
describe('field edges', () => {
  const dark = stylesheet.slice(stylesheet.indexOf('@media (prefers-color-scheme: dark)'))
  const light = stylesheet.slice(0, stylesheet.indexOf('@media (prefers-color-scheme: dark)'))

  it('light mode: in the utilities layer, so focus and error edges still win', () => {
    expect(light).toMatch(/@layer utilities \{\s*:is\(input, select, textarea\)\.border-slate-300 \{\s*border-color: var\(--color-slate-500\);/)
  })

  it('dark mode: a visible edge, orange when focused (no blue in dark mode, 2026-12-08)', () => {
    // Warm grey edge in dark mode (stone-500, 3.65:1 on the stone-900 card).
    expect(dark).toContain(':is(input, select, textarea).border-slate-300 { border-color: var(--color-stone-500); }')
    expect(dark).toContain(':is(input, select, textarea).focus\\:border-blue-500:focus { border-color: var(--color-orange-500); }')
  })
})
