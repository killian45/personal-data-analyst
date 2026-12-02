import type { ReactNode } from 'react'

/** A button of the main navigation (top of the app). */

interface NavigationButtonProps {
  active: boolean
  onClick: () => void
  children: ReactNode
}

export function NavigationButton({
  active,
  onClick,
  children,
}: NavigationButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors sm:px-4 ${
        active
          ? 'bg-blue-600 text-white'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      {children}
    </button>
  )
}
