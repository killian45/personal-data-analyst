import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import App from './App'
import { db } from './database/db'
import { createEntry } from './database/entries'
import { createHabit } from './database/habits'
import { setFeatures } from './settings/features'

/**
 * Automated accessibility check (UX audit 2026-12-01): axe-core, the
 * standard checker, on every page of the app with made-up data. It finds
 * missing labels, wrong roles, duplicate ids, unnamed buttons and so on.
 *
 * Not checked here: colour contrast (the test browser does not draw the
 * page) and how it feels with a screen reader or keyboard; those need a
 * person.
 */

async function violations(): Promise<string[]> {
  const result = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false } },
  })
  return result.violations.map(
    (violation) => `${violation.id}: ${violation.help} — ${violation.nodes.map((node) => node.html.slice(0, 120)).join(' | ')}`,
  )
}

describe('accessibility (axe-core)', () => {
  beforeEach(async () => {
    // The app usage log would add entries while the pages are opened.
    setFeatures({ appOpens: false })
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    db.close()
    await db.delete()
  })

  it('really checks: a picture without a description and an unnamed field are reported', async () => {
    render(<div><img src="x.png" /><input type="text" /><button type="button" /></div>)
    const ids = (await violations()).map((problem) => problem.split(':')[0])
    expect(ids).toEqual(expect.arrayContaining(['image-alt', 'label', 'button-name']))
  })

  it('finds no problems on any page', async () => {
    const water = await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    await createHabit({ name: 'Meditated', type: 'checkbox' })
    await createHabit({ name: 'Reading', type: 'stopwatch' })
    await createHabit({ name: 'Mood', type: 'label', labelOptions: ['Good', 'Bad'] })
    await createEntry({ habitId: water.id, value: 750, occurredStart: '2026-11-09T08:00:00.000Z' })

    render(<App />)
    await screen.findByLabelText('Value for Water')
    // [menu, button]: main menu, or the sub-menu of Log / Dashboard.
    const open = (menu: string, name: string) =>
      userEvent.click(within(screen.getByRole('navigation', { name: menu })).getByRole('button', { name }))

    const pages: [string, string, () => Promise<unknown>][] = [
      ['Main navigation', 'Log', () => screen.findByRole('heading', { name: 'Your habits' })],
      ['Log pages', 'History', () => screen.findByText(/^Showing 1–1 of 1 entry/)],
      ['Main navigation', 'Dashboard', () => screen.findByRole('button', { name: '30 days' })],
      ['Dashboard pages', 'Analysis', () => screen.findByText(/Do two of your measures move together/)],
      ['Dashboard pages', 'Goals', () => screen.findByRole('button', { name: 'Add a goal' })],
      ['Dashboard pages', 'Review', () => screen.findByText(/^What to include/)],
      ['Main navigation', 'CRM', () => screen.findByRole('heading', { level: 2, name: /CRM|contacts/i })],
      ['Main navigation', 'Settings & Data', () => screen.findByText(/^Everything works without internet/)],
    ]
    const found: string[] = []
    for (const [menu, name, ready] of pages) {
      await open(menu, name)
      await ready()
      for (const problem of await violations()) found.push(`${name} → ${problem}`)
    }

    // The create-habit form and a goal form, opened.
    await open('Main navigation', 'Log')
    await open('Log pages', 'Log')
    await userEvent.click(await screen.findByRole('button', { name: '＋ Create a habit' }))
    for (const problem of await violations()) found.push(`Create a habit → ${problem}`)
    await open('Main navigation', 'Dashboard')
    await open('Dashboard pages', 'Goals')
    await userEvent.click(await screen.findByRole('button', { name: 'Add a goal' }))
    for (const problem of await violations()) found.push(`Add a goal → ${problem}`)
    // History with a delete question open in a row.
    await open('Main navigation', 'Log')
    await open('Log pages', 'History')
    await userEvent.click(await screen.findByRole('button', { name: /^Delete Water/ }))
    await screen.findByRole('group', { name: /^Delete Water · / })
    for (const problem of await violations()) found.push(`Delete question → ${problem}`)

    expect(found).toEqual([])
  }, 30_000)
})
