import { BellIcon, BookIcon, ClipboardIcon, HomeIcon, PaletteIcon, SettingsIcon, UserIcon, UsersIcon } from '@/components/icons'
import type { Role } from '@/features/auth/types'
import type { NavGroup } from '@/types/nav'

const account: NavGroup = {
  label: 'Account',
  items: [
    { label: 'Profile', to: '/profile', icon: UserIcon },
    { label: 'Notifications', to: '/notifications', icon: BellIcon },
    { label: 'Settings', to: '/settings', icon: SettingsIcon },
  ],
}

/**
 * Sidebar per role. This only decides what to SHOW. Access is enforced by the database and the route guards,
 * so hiding a link is never the security boundary.
 */
export function getNavGroups(role: Role | null): NavGroup[] {
  switch (role) {
    case 'admin':
      return [
        { items: [{ label: 'Dashboard', to: '/admin', icon: HomeIcon, end: true }] },
        { label: 'Administration', items: [{ label: 'Tracks', to: '/admin/tracks', icon: BookIcon }, { label: 'Applications', to: '/admin/applications', icon: ClipboardIcon }, { label: 'Users', to: '/admin/users', icon: UsersIcon }] },
        account,
        { label: 'Developer', items: [{ label: 'Design system', to: '/design-system', icon: PaletteIcon }] },
      ]
    case 'instructor':
      return [{ items: [{ label: 'Dashboard', to: '/instructor', icon: HomeIcon, end: true }, { label: 'My track', to: '/instructor/track', icon: BookIcon }, { label: 'Assignments', to: '/instructor/assignments', icon: ClipboardIcon }, { label: 'Applications', to: '/instructor/applications', icon: ClipboardIcon }] }, account]
    case 'student':
      return [
        { items: [{ label: 'Dashboard', to: '/student', icon: HomeIcon, end: true }] },
        { label: 'Learning', items: [{ label: 'My tracks', to: '/student/tracks', icon: BookIcon }, { label: 'Assignments', to: '/student/assignments', icon: ClipboardIcon }, { label: 'Browse tracks', to: '/student/catalog', icon: BookIcon }, { label: 'My applications', to: '/student/applications', icon: ClipboardIcon }] },
        account,
      ]
    default:
      return [account]
  }
}
