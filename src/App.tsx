import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router-dom'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { PublicOnly, RequireAuth, RequireCompletedProfile, RequireRole, RootRedirect } from '@/features/auth/guards'
import { AppLayout } from '@/layouts/AppLayout'
import { AuthLayout } from '@/layouts/AuthLayout'
import { AdminDashboardPage } from '@/pages/admin/AdminDashboardPage'
import { AdminTracksPage } from '@/pages/admin/AdminTracksPage'
import { AdminUsersPage } from '@/pages/admin/AdminUsersPage'
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage'
import { DesignSystemPage } from '@/pages/DesignSystemPage'
import { ForbiddenPage } from '@/pages/ForbiddenPage'
import { InstructorDashboardPage } from '@/pages/instructor/InstructorDashboardPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { NotificationsPage } from '@/pages/NotificationsPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { SettingsPage } from '@/pages/SettingsPage'
import { StudentCatalogPage } from '@/pages/student/StudentCatalogPage'
import { StudentDashboardPage } from '@/pages/student/StudentDashboardPage'
import { StudentRequestsPage } from '@/pages/student/StudentRequestsPage'

/**
 * Route guards only choose which screen to show. Real access control is in the database (RLS + secure functions),
 * so a user who bypasses these guards still cannot read or change data they are not allowed to.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <RootRedirect /> },
  {
    element: <AuthLayout />,
    children: [
      {
        element: <PublicOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
        ],
      },
      { path: 'reset-password', element: <ResetPasswordPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        handle: { crumb: 'Home' },
        children: [
          { path: 'complete-profile', element: <ProfilePage onboarding />, handle: { crumb: 'Complete profile' } },
          { path: 'profile', element: <ProfilePage />, handle: { crumb: 'Profile' } },
          { path: 'notifications', element: <NotificationsPage />, handle: { crumb: 'Notifications' } },
          { path: 'settings', element: <SettingsPage />, handle: { crumb: 'Settings' } },
          { path: 'forbidden', element: <ForbiddenPage />, handle: { crumb: 'No access' } },
          {
            element: <RequireRole roles={['admin']} />,
            children: [
              { path: 'admin', element: <AdminDashboardPage />, handle: { crumb: 'Admin' } },
              { path: 'admin/users', element: <AdminUsersPage />, handle: { crumb: 'Users' } },
              { path: 'admin/tracks', element: <AdminTracksPage />, handle: { crumb: 'Tracks' } },
              { path: 'design-system', element: <DesignSystemPage />, handle: { crumb: 'Design system' } },
            ],
          },
          {
            element: <RequireRole roles={['instructor']} />,
            children: [{ path: 'instructor', element: <InstructorDashboardPage />, handle: { crumb: 'Instructor' } }],
          },
          {
            element: <RequireRole roles={['student']} />,
            children: [
              {
                element: <RequireCompletedProfile />,
                children: [
                  { path: 'student', element: <StudentDashboardPage />, handle: { crumb: 'Student' } },
                  { path: 'student/catalog', element: <StudentCatalogPage />, handle: { crumb: 'Browse tracks' } },
                  { path: 'student/requests', element: <StudentRequestsPage />, handle: { crumb: 'My requests' } },
                ],
              },
            ],
          },
          { path: '*', element: <NotFoundPage />, handle: { crumb: 'Not found' } },
        ],
      },
    ],
  },
]

const router = createBrowserRouter(routes)

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
