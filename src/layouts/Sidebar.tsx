import { NavLink } from 'react-router-dom'
import { cn } from '@/lib/cn'
import { useAuth } from '@/features/auth/AuthProvider'
import { getNavGroups } from '@/features/navigation/navConfig'
import { Logo } from './Logo'

interface SidebarNavProps {
  collapsed?: boolean
  onNavigate?: () => void
}

/** The nav list, shared by the desktop sidebar and the mobile drawer. */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { context } = useAuth()
  const navGroups = getNavGroups(context?.role ?? null)
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
      {navGroups.map((group, gi) => (
        <div key={gi} className={cn(gi > 0 && 'mt-5')}>
          {group.label && !collapsed && <p className="mb-1.5 px-3 text-xs font-semibold uppercase tracking-wide text-fg-subtle">{group.label}</p>}
          {group.label && collapsed && gi > 0 && <div className="mx-3 mb-2 border-t border-border" aria-hidden="true" />}
          <ul className="space-y-0.5">
            {group.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors',
                      collapsed && 'justify-center px-0',
                      isActive ? 'bg-brand-soft text-brand-soft-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span aria-hidden="true" className="absolute inset-y-2 start-0 w-1 rounded-full bg-brand" />}
                      <item.icon className="shrink-0" />
                      {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

/** Desktop sidebar (lg and up). */
export function Sidebar({ collapsed }: { collapsed: boolean }) {
  return (
    <aside
      className={cn(
        'sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-e border-border bg-surface transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[4.5rem]' : 'w-64',
      )}
    >
      <div className={cn('flex h-16 shrink-0 items-center border-b border-border', collapsed ? 'justify-center' : 'px-5')}>
        <Logo collapsed={collapsed} />
      </div>
      <SidebarNav collapsed={collapsed} />
    </aside>
  )
}
