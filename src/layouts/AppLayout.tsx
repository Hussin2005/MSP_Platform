import { useCallback, useEffect, useState } from 'react'
import { Outlet, useLocation, useMatches } from 'react-router-dom'
import { Breadcrumbs } from '@/components/ui'
import { useLocalStorage } from '@/hooks/useLocalStorage'
import type { Crumb } from '@/types/nav'
import { MobileNav } from './MobileNav'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

interface RouteHandle {
  crumb?: string
}

export function AppLayout() {
  const [collapsed, setCollapsed] = useLocalStorage('msp-sidebar-collapsed', false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const closeMobile = useCallback(() => setMobileOpen(false), [])
  const location = useLocation()
  const matches = useMatches()

  // Breadcrumbs come from route `handle.crumb`, so pages never build them by hand.
  const crumbs: Crumb[] = matches
    .filter((m) => (m.handle as RouteHandle | undefined)?.crumb)
    .map((m) => ({ label: (m.handle as RouteHandle).crumb as string, to: m.pathname }))

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-[70] rounded-md bg-brand px-4 py-2 text-brand-fg focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        Skip to main content
      </a>
      <Sidebar collapsed={collapsed} />
      <MobileNav open={mobileOpen} onClose={closeMobile} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onOpenMobileNav={() => setMobileOpen(true)} onToggleSidebar={() => setCollapsed((v) => !v)} sidebarCollapsed={collapsed} />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {crumbs.length > 1 && (
            <div className="mb-4">
              <Breadcrumbs items={crumbs} />
            </div>
          )}
          <Outlet />
        </main>
        <footer className="border-t border-border px-4 py-4 text-center text-xs text-fg-subtle sm:px-6">MSP Platform · Phase 3 UI foundation</footer>
      </div>
    </div>
  )
}
