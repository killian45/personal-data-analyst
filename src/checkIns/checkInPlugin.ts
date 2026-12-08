/**
 * Thin wrapper around this app's own Android plugin "CheckIns"
 * (android/app/src/main/java/com/personaldataanalyst/app/CheckInPlugin.java).
 * Android app only: check-in notifications (Phase 2, 2026-12-03/04).
 */

import { registerPlugin } from '@capacitor/core'

import type { CheckInSchedule } from './checkInSettings'

export type NotificationPermission = 'granted' | 'denied' | 'prompt'

/** One reminder, as the phone needs it while the app is closed. */
export interface NativeCheckInItem {
  /** Stable reminder id (tap addresses; several reminders may share a habit). */
  reminderId: string
  habitId: string
  /** "HH:MM", local time of the phone. */
  times: string[]
  /** Which days (CheckInSchedule.java); missing = every day (settings written before 2026-12-07). */
  schedule: CheckInSchedule
  buttons: { label: string; value: number | string | boolean }[]
  title: string
  text: string
}

export interface NativeCheckInConfig {
  enabled: boolean
  channelName: string
  items: NativeCheckInItem[]
}

interface CheckInPluginApi {
  getState(): Promise<{ notifications: NotificationPermission }>
  requestPermission(): Promise<{ notifications: NotificationPermission }>
  configure(options: { config: string }): Promise<{ nextAt?: number | null }>
  showNow(options: { reminderId: string }): Promise<{ shown: boolean }>
  readTaps(): Promise<{ lines: string[] }>
  removeTaps(options: { lines: string[] }): Promise<void>
  clearAll(): Promise<void>
  openSettings(options: { which: 'notifications' | 'app' }): Promise<void>
}

const CheckIns = registerPlugin<CheckInPluginApi>('CheckIns')

export async function notificationPermission(): Promise<NotificationPermission> {
  return (await CheckIns.getState()).notifications
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  return (await CheckIns.requestPermission()).notifications
}

/** Saves the settings on the phone and sets the next reminder; returns its time (UTC ms) or null. */
export async function configureCheckIns(config: NativeCheckInConfig): Promise<number | null> {
  const result = await CheckIns.configure({ config: JSON.stringify(config) })
  return typeof result.nextAt === 'number' ? result.nextAt : null
}

/** Shows this reminder's check-in now (from the saved settings), to try it. */
export async function showCheckInNow(reminderId: string): Promise<boolean> {
  return (await CheckIns.showNow({ reminderId })).shown
}

export async function readTapLines(): Promise<string[]> {
  const { lines } = await CheckIns.readTaps()
  return Array.isArray(lines) ? lines.filter((line): line is string => typeof line === 'string') : []
}

export async function removeTapLines(lines: readonly string[]): Promise<void> {
  if (lines.length > 0) await CheckIns.removeTaps({ lines: [...lines] })
}

export async function clearCheckInsOnPhone(): Promise<void> {
  await CheckIns.clearAll()
}

export async function openPhoneSettings(which: 'notifications' | 'app'): Promise<void> {
  await CheckIns.openSettings({ which })
}
