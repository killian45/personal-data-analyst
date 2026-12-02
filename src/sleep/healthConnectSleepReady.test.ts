import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEVICE_IMPORTS_STORAGE_KEY, setDeviceImport } from '../settings/deviceImports'

const native = vi.hoisted(() => ({ platform: 'android' }))
const plugin = vi.hoisted(() => ({ status: 'available', sleep: true, fails: false }))

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => native.platform } }))
vi.mock('../import/healthConnectPlugin', () => ({
  healthConnectStatus: async () => {
    if (plugin.fails) throw new Error('plugin broken')
    return plugin.status
  },
  checkSleepPermission: async () => ({ sleep: plugin.sleep, history: true }),
  requestSleepPermission: async () => {
    throw new Error('must never ask')
  },
}))

const { isHealthConnectSleepReady } = await import('./healthConnectSleepReady')

describe('isHealthConnectSleepReady', () => {
  beforeEach(() => {
    native.platform = 'android'
    Object.assign(plugin, { status: 'available', sleep: true, fails: false })
    localStorage.removeItem(DEVICE_IMPORTS_STORAGE_KEY)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    setDeviceImport('healthConnect', true)
    localStorage.removeItem(DEVICE_IMPORTS_STORAGE_KEY)
  })

  it('is true on the Android app with Health Connect allowed to read sleep', async () => {
    expect(await isHealthConnectSleepReady()).toBe(true)
  })

  it('is false when this device does not import Health Connect', async () => {
    setDeviceImport('healthConnect', false)
    expect(await isHealthConnectSleepReady()).toBe(false)
  })

  it('is false on a computer or in a browser', async () => {
    native.platform = 'web'
    expect(await isHealthConnectSleepReady()).toBe(false)
  })

  it('is false without sleep permission, without Health Connect, or when the plugin fails (never asks)', async () => {
    plugin.sleep = false
    expect(await isHealthConnectSleepReady()).toBe(false)
    plugin.sleep = true
    plugin.status = 'not-installed'
    expect(await isHealthConnectSleepReady()).toBe(false)
    plugin.status = 'available'
    plugin.fails = true
    expect(await isHealthConnectSleepReady()).toBe(false)
  })
})
