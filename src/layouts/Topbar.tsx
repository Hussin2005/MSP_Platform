import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { unreadCount } from '@/services/notifications'
import { BellIcon, ChevronDownIcon, LogOutIcon, MenuIcon, SettingsIcon, SidebarIcon, UserIcon } from '@/components/icons'
import { Avatar, Dropdown, IconButton } from '@/components/ui'
import { ThemeToggle } from '@/features/theme/ThemeToggle'
import { useAuth } from '@/features/auth/AuthProvider'
import { Logo } from './Logo'
import { useNavigate } from 'react-router-dom'

interface TopbarProps {
  onOpenMobileNav: () => void
  onToggleSidebar: () => void
  sidebarCollapsed: boolean
}

export function Topbar({ onOpenMobileNav, onToggleSidebar, sidebarCollapsed }: TopbarProps) {
  const navigate = useNavigate()
  const { context, email, signOut } = useAuth()
  const name = context?.displayName || email || 'Account'
  const location = useLocation()
  const [unread, setUnread] = useState(0)
  const signedIn = !!context
  // Unread count: on every page change and once a minute. A failure just keeps the last number.
  useEffect(() => {
    if (!signedIn) return
    let alive = true
    const load = () => unreadCount().then((n) => { if (alive) setUnread(n) }).catch(() => undefined)
    void load()
    const t = setInterval(load, 60000)
    return () => { alive = false; clearInterval(t) }
  }, [signedIn, location.pathname])
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border bg-surface/90 px-3 backdrop-blur sm:px-5">
      <IconButton label="Open navigation menu" onClick={onOpenMobileNav} className="lg:hidden">
        <MenuIcon />
      </IconButton>
      <IconButton label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={sidebarCollapsed} onClick={onToggleSidebar} className="hidden lg:inline-flex">
        <SidebarIcon />
      </IconButton>
      <Link to="/" className="rounded-md lg:hidden" aria-label="MSP Platform home">
        <Logo />
      </Link>

      <div className="ms-auto flex items-center gap-1">
        <ThemeToggle />
        <Link
          to="/notifications"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          title="Notifications"
          className="relative inline-flex h-10 w-10 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <BellIcon />
          {unread > 0 && <span data-testid="unread-badge" className="absolute end-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white">{unread > 99 ? '99+' : unread}</span>}
        </Link>
        <Dropdown
          trigger={({ ref, ...props }) => (
            <button
              ref={ref}
              type="button"
              aria-label="Account menu"
              className="ms-1 flex items-center gap-2 rounded-full p-1 pe-2 transition-colors hover:bg-surface-2"
              {...props}
            >
              <Avatar name={name} size="sm" />
              <ChevronDownIcon width={16} height={16} className="hidden text-fg-subtle sm:block" />
            </button>
          )}
          header={
            <div>
              <p className="max-w-[14rem] truncate text-sm font-semibold text-fg">{context?.displayName || 'Your account'}</p>
              <p className="max-w-[14rem] truncate text-xs text-fg-muted">{email}</p>
              {context?.role && <p className="mt-1 text-xs font-medium capitalize text-brand-soft-fg">{context.role}</p>}
            </div>
          }
          items={[
            { id: 'profile', label: 'Profile', icon: <UserIcon width={16} height={16} />, onSelect: () => navigate('/profile') },
            { id: 'settings', label: 'Settings', icon: <SettingsIcon width={16} height={16} />, onSelect: () => navigate('/settings') },
            {
              id: 'signout',
              label: 'Sign out',
              icon: <LogOutIcon width={16} height={16} />,
              separatorBefore: true,
              onSelect: async () => {
                await signOut()
                navigate('/login', { replace: true })
              },
            },
          ]}
        />
      </div>
    </header>
  )
}
