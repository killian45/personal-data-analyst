import { useSyncExternalStore } from 'react'

/**
 * True on screens narrower than Tailwind's "sm" breakpoint (40rem = 640 px),
 * i.e. phones held upright. Follows changes (rotation, window resize).
 * Without matchMedia (tests, very old browsers): false.
 */

const QUERY = '(max-width: 639.98px)'

function media(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null
}

function subscribe(listener: () => void): () => void {
  const list = media()
  if (!list) return () => undefined
  list.addEventListener('change', listener)
  return () => list.removeEventListener('change', listener)
}

function isSmall(): boolean {
  return media()?.matches ?? false
}

export function useSmallScreen(): boolean {
  return useSyncExternalStore(subscribe, isSmall, () => false)
}
