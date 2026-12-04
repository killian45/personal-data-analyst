import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setFeatures } from '../settings/features'
import { VOICE_BUTTON_STORAGE_KEY, voiceButtonShown } from '../settings/voiceButton'

const platform = vi.hoisted(() => ({ name: 'android' }))
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>()
  return { ...actual, Capacitor: { ...actual.Capacitor, getPlatform: () => platform.name } }
})

import { FeaturesPanel } from './FeaturesPanel'

afterEach(() => {
  cleanup()
  platform.name = 'android'
})

describe('Settings & Data → Features: "Show the voice button"', () => {
  const label = 'Show the voice button on the Log page'

  it('is on by default and can be turned off and on again on this device', async () => {
    const user = userEvent.setup()
    render(<FeaturesPanel />)
    const box = screen.getByRole('checkbox', { name: new RegExp(label) })
    expect(box).toBeChecked()

    await user.click(box)
    expect(box).not.toBeChecked()
    expect(localStorage.getItem(VOICE_BUTTON_STORAGE_KEY)).toBe('off')
    expect(voiceButtonShown()).toBe(false)

    await user.click(box)
    expect(voiceButtonShown()).toBe(true)
  })

  it('is not offered when voice logging is off, nor outside the Android app', () => {
    setFeatures({ voice: false })
    const { unmount } = render(<FeaturesPanel />)
    expect(screen.queryByRole('checkbox', { name: new RegExp(label) })).not.toBeInTheDocument()
    unmount()

    setFeatures({ voice: true })
    platform.name = 'web'
    render(<FeaturesPanel />)
    expect(screen.queryByRole('checkbox', { name: new RegExp(label) })).not.toBeInTheDocument()
  })
})
