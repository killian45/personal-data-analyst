import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import { db } from './database/db'
import { createHabit } from './database/habits'
import { setFeatures } from './settings/features'

// This device gets its sleep from Health Connect (Android app, access given).
vi.mock('./sleep/healthConnectSleepReady', () => ({ isHealthConnectSleepReady: async () => true }))

describe('Log page where Health Connect brings the sleep', () => {
  beforeEach(async () => {
    setFeatures({ appOpens: false })
    await db.delete()
    await db.open()
  })

  afterEach(async () => {
    cleanup()
    db.close()
    await db.delete()
  })

  it('has no sleep logger (it is in the Health Connect panel of Settings & Data instead)', async () => {
    await createHabit({ name: 'Water', type: 'number', unit: 'ml' })
    render(<App />)
    const list = (await screen.findByRole('heading', { name: 'Your habits' })).closest('section')!
    await within(list).findByRole('heading', { name: 'Water' })
    await vi.waitFor(() => expect(within(list).queryByRole('article', { name: 'Sleep' })).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Log sleep' })).not.toBeInTheDocument()
  })
})
