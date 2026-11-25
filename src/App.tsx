import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { AppLayout } from '@/layouts/AppLayout'
import { DesignSystemPage } from '@/pages/DesignSystemPage'
import { AssignmentsPage, AttendancePage, CoursesPage, LeaderboardPage, TracksPage } from '@/pages/ModulePages'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { NotificationsPage } from '@/pages/NotificationsPage'
import { OverviewPage } from '@/pages/OverviewPage'
import { SettingsPage } from '@/pages/SettingsPage'

export const routes = [
  {
    path: '/',
    element: <AppLayout />,
    handle: { crumb: 'Home' },
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'tracks', element: <TracksPage />, handle: { crumb: 'Tracks' } },
      { path: 'courses', element: <CoursesPage />, handle: { crumb: 'Courses' } },
      { path: 'assignments', element: <AssignmentsPage />, handle: { crumb: 'Assignments' } },
      { path: 'attendance', element: <AttendancePage />, handle: { crumb: 'Attendance' } },
      { path: 'leaderboard', element: <LeaderboardPage />, handle: { crumb: 'Leaderboard' } },
      { path: 'notifications', element: <NotificationsPage />, handle: { crumb: 'Notifications' } },
      { path: 'settings', element: <SettingsPage />, handle: { crumb: 'Settings' } },
      { path: 'design-system', element: <DesignSystemPage />, handle: { crumb: 'Design system' } },
      { path: '*', element: <NotFoundPage />, handle: { crumb: 'Not found' } },
    ],
  },
]

const router = createBrowserRouter(routes)

export default function App() {
  return <RouterProvider router={router} />
}
