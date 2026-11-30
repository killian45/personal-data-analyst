import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  platform: 'android',
  used: false,
  handler: null as null | (() => void),
  remove: vi.fn(),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => native.platform } }))
vi.mock('./speechPlugin', () => ({
  voiceShortcutUsed: vi.fn(async () => native.used),
  onVoiceShortcut: vi.fn(async (handler: () => void) => {
    native.handler = handler
    return { remove: native.remove }
  }),
}))

import { useVoiceShortcut } from './useVoiceShortcut'

afterEach(() => {
  native.platform = 'android'
  native.used = false
  native.handler = null
  vi.clearAllMocks()
})

describe('useVoiceShortcut', () => {
  it('asks to record when the app was opened by the shortcut', async () => {
    native.used = true
    const onRequest = vi.fn()
    renderHook(() => useVoiceShortcut(true, onRequest))
    await waitFor(() => expect(onRequest).toHaveBeenCalledTimes(1))
  })

  it('asks to record when the shortcut is used while the app is open; stops listening when unmounted', async () => {
    const onRequest = vi.fn()
    const { unmount } = renderHook(() => useVoiceShortcut(true, onRequest))
    await waitFor(() => expect(native.handler).not.toBeNull())
    expect(onRequest).not.toHaveBeenCalled()
    native.handler?.()
    expect(onRequest).toHaveBeenCalledTimes(1)
    unmount()
    expect(native.remove).toHaveBeenCalled()
  })

  it('does nothing when voice logging is off or outside the Android app', async () => {
    native.used = true
    const onRequest = vi.fn()
    renderHook(() => useVoiceShortcut(false, onRequest))
    native.platform = 'web'
    renderHook(() => useVoiceShortcut(true, onRequest))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(onRequest).not.toHaveBeenCalled()
  })
})
