import { describe, expect, it } from 'vitest'

import { DARK_THEME, LIGHT_THEME } from '../components/dashboard/chartTheme'
import stylesheet from '../index.css?raw'

/**
 * Guards dark mode: every light colour class used in a component must
 * have a dark-mode mapping in src/index.css (see the "Dark mode" section).
 */

const components = import.meta.glob<string>(
  ['../**/*.tsx', '!../**/*.test.tsx'],
  { query: '?raw', import: 'default', eager: true },
)

// Classes that already work on dark backgrounds and are not remapped.
// No blue class is here: dark mode has no blue (owner decision 2026-12-08).
const UNCHANGED = new Set([
  'bg-red-600',
  'hover:bg-red-700',
])

const COLOUR_CLASS =
  /(?<![\w:-])((?:hover:|focus:|disabled:|active:)?(?:bg|text|border|ring|divide|outline|placeholder|from|to|via|fill|stroke|accent|caret|decoration)-(?:white|black|slate|gray|zinc|neutral|stone|blue|sky|indigo|red|rose|green|emerald|amber|yellow|orange|purple|violet|pink)(?:-\d{2,3})?)(?![\w-])/g

function cssSelector(className: string): string {
  const [variant, base] = className.includes(':')
    ? className.split(':')
    : [null, className]

  return variant ? `.${variant}\\:${base}:${variant}` : `.${base}`
}

const darkSection = stylesheet.slice(
  stylesheet.indexOf('@media (prefers-color-scheme: dark)'),
)

describe('dark mode', () => {
  it('has a dark mode section', () => {
    expect(darkSection.length).toBeGreaterThan(0)
  })

  it('finds the component files to check', () => {
    expect(Object.keys(components).length).toBeGreaterThan(3)
  })

  it('maps every light colour class used in the interface', () => {
    const used = new Set<string>()

    for (const source of Object.values(components)) {
      for (const match of source.matchAll(COLOUR_CLASS)) {
        used.add(match[1])
      }
    }

    const missing = [...used]
      .filter((className) => !UNCHANGED.has(className))
      .filter((className) => !darkSection.includes(cssSelector(className)))
      .sort()

    expect(missing).toEqual([])
  })

  it('uses no blue in dark mode: every blue class is mapped, and only to non-blue colours', () => {
    const blueUsed = new Set<string>()
    for (const source of Object.values(components)) {
      for (const match of source.matchAll(COLOUR_CLASS)) {
        if (/-(blue|sky|indigo|violet|purple)\b/.test(match[1])) blueUsed.add(match[1])
      }
    }
    expect(blueUsed.size).toBeGreaterThan(0)
    for (const className of blueUsed) expect(darkSection, className).toContain(cssSelector(className))
    expect(darkSection).not.toMatch(/var\(--color-(blue|sky|indigo|violet|purple)-/)
    // Blue classes with an opacity (e.g. bg-blue-50/40) would escape the mapping.
    for (const source of Object.values(components)) {
      expect(source).not.toMatch(/\b(bg|text|border|ring)-(blue|sky|indigo|violet|purple)-\d+\//)
    }
    // The browser's own blue is replaced too.
    expect(darkSection).toContain('accent-color')
    expect(darkSection).toContain(':focus-visible')
    expect(darkSection).toContain('::selection')
  })

  it('dark charts use no blue or violet; light charts are unchanged', () => {
    // Hue in degrees (HSL): blue and violet are about 190°–290°.
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      if (max === min) return null
      const d = max - min
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      return (h * 60 + 360) % 360
    }
    for (const colour of [DARK_THEME.series, DARK_THEME.average, ...DARK_THEME.categorical]) {
      const h = hue(colour)
      expect(h === null || h < 190 || h > 290, `${colour} (hue ${h})`).toBe(true)
    }
    expect(LIGHT_THEME.series).toBe('#2a78d6')
  })

  it('uses warm greys in dark mode: no cool grey variable, warm chart chrome', () => {
    expect(darkSection).not.toMatch(/var\(--color-(slate|gray|zinc)-/)
    expect(darkSection).toContain('.text-white { color: var(--color-stone-50); }')
    expect([DARK_THEME.surface, DARK_THEME.grid, DARK_THEME.axis, DARK_THEME.target, DARK_THEME.text, DARK_THEME.other]).toEqual([
      '#1c1917', '#292524', '#a8a29e', '#d6d3d1', '#f5f5f4', '#78716c',
    ])
    // Light mode keeps its slate greys.
    expect(LIGHT_THEME.surface).toBe('#ffffff')
    expect(LIGHT_THEME.axis).toBe('#64748b')
  })
})
