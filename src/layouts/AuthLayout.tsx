import { Link, Outlet } from 'react-router-dom'
import { ThemeToggle } from '@/features/theme/ThemeToggle'
import { Logo } from './Logo'

/** Centered card layout for the public pages (login, register, reset). */
export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <a href="#main" className="sr-only z-[70] rounded-md bg-brand px-4 py-2 text-brand-fg focus:not-sr-only focus:fixed focus:start-3 focus:top-3">
        Skip to main content
      </a>
      <header className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Link to="/" aria-label="MSP Platform home" className="rounded-md">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 items-start justify-center px-4 pb-12 pt-4 sm:items-center sm:pt-0">
        <div className="w-full max-w-md">
          <Outlet />
        </div>
      </main>
      <footer className="px-4 py-4 text-center text-xs text-fg-subtle">MSP Platform</footer>
    </div>
  )
}
