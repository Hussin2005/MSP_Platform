import { BellIcon, BookIcon, CalendarCheckIcon, ClipboardIcon, HomeIcon, LayersIcon, PaletteIcon, SettingsIcon, TrophyIcon } from '@/components/icons'
import type { NavGroup } from '@/types/nav'

/**
 * Sidebar structure. Role-based filtering is added in Phase 4 together with auth;
 * the real feature pages replace these placeholder routes in later phases.
 */
export const navGroups: NavGroup[] = [
  {
    items: [{ label: 'Overview', to: '/', icon: HomeIcon, end: true }],
  },
  {
    label: 'Learning',
    items: [
      { label: 'Tracks', to: '/tracks', icon: LayersIcon },
      { label: 'Courses', to: '/courses', icon: BookIcon },
      { label: 'Assignments', to: '/assignments', icon: ClipboardIcon },
      { label: 'Attendance', to: '/attendance', icon: CalendarCheckIcon },
      { label: 'Leaderboard', to: '/leaderboard', icon: TrophyIcon },
    ],
  },
  {
    label: 'Account',
    items: [
      { label: 'Notifications', to: '/notifications', icon: BellIcon },
      { label: 'Settings', to: '/settings', icon: SettingsIcon },
    ],
  },
  {
    label: 'Developer',
    items: [{ label: 'Design system', to: '/design-system', icon: PaletteIcon }],
  },
]
