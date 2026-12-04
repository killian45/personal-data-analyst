import type { ReactNode } from 'react'

/**
 * A button of the main menu ("main") or of a sub-menu ("sub", smaller and
 * lighter). The active one carries aria-current="page", which screen
 * readers announce as the current page.
 */

interface NavigationButtonProps {
  active: boolean
  onClick: () => void
  children: ReactNode
  variant?: 'main' | 'sub'
}

const STYLES = {
  main: {
    base: 'rounded-lg px-2.5 py-2 text-sm font-medium sm:px-4',
    active: 'bg-blue-600 text-white',
    idle: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  },
  sub: {
    base: 'rounded-md border px-2.5 py-1.5 text-sm font-medium sm:px-3',
    active: 'border-blue-200 bg-blue-50 text-blue-700',
    idle: 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  },
}

export function NavigationButton({
  active,
  onClick,
  children,
  variant = 'main',
}: NavigationButtonProps) {
  const style = STYLES[variant]
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors ${style.base} ${
        active ? style.active : style.idle
      }`}
    >
      {children}
    </button>
  )
}

/** Gear icon for Settings & Data (decorative: the button's text names it). */
export function GearIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  )
}
