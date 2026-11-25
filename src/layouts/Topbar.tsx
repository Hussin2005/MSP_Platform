import { Link } from 'react-router-dom'
import { BellIcon, ChevronDownIcon, LogOutIcon, MenuIcon, SettingsIcon, SidebarIcon, UserIcon } from '@/components/icons'
import { Avatar, Dropdown, IconButton } from '@/components/ui'
import { ThemeToggle } from '@/features/theme/ThemeToggle'
import { Logo } from './Logo'
import { useNavigate } from 'react-router-dom'

interface TopbarProps {
  onOpenMobileNav: () => void
  onToggleSidebar: () => void
  sidebarCollapsed: boolean
}

export function Topbar({ onOpenMobileNav, onToggleSidebar, sidebarCollapsed }: TopbarProps) {
  const navigate = useNavigate()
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
          aria-label="Notifications"
          title="Notifications"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <BellIcon />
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
              <Avatar name="Guest" size="sm" />
              <ChevronDownIcon width={16} height={16} className="hidden text-fg-subtle sm:block" />
            </button>
          )}
          header={
            <div>
              <p className="text-sm font-semibold text-fg">Guest</p>
              <p className="text-xs text-fg-muted">Sign-in arrives in Phase 4</p>
            </div>
          }
          items={[
            { id: 'profile', label: 'Profile', icon: <UserIcon width={16} height={16} />, disabled: true },
            { id: 'settings', label: 'Settings', icon: <SettingsIcon width={16} height={16} />, onSelect: () => navigate('/settings') },
            { id: 'signout', label: 'Sign out', icon: <LogOutIcon width={16} height={16} />, disabled: true, separatorBefore: true },
          ]}
        />
      </div>
    </header>
  )
}
