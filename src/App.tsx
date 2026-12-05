import { createBrowserRouter, RouterProvider, Navigate, type RouteObject } from 'react-router-dom'
import { RouteError } from '@/components/RouteError'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { PublicOnly, RequireAuth, RequireCompletedProfile, RequireRole, RootRedirect } from '@/features/auth/guards'
import { AppLayout } from '@/layouts/AppLayout'
import { AuthLayout } from '@/layouts/AuthLayout'
import { ApplicationDetailPage } from '@/pages/applications/ApplicationDetailPage'
import { ApplicationsListPage } from '@/pages/applications/ApplicationsListPage'
import { AdminDashboardPage } from '@/pages/admin/AdminDashboardPage'
import { AdminTrackAssignmentsPage } from '@/pages/admin/AdminTrackAssignmentsPage'
import { AssignmentSubmissionsPage } from '@/pages/AssignmentSubmissionsPage'
import { InstructorAssignmentsPage } from '@/pages/instructor/InstructorAssignmentsPage'
import { InstructorStudentPage } from '@/pages/instructor/InstructorStudentPage'
import { StudentAssignmentsPage } from '@/pages/student/StudentAssignmentsPage'
import { StudentAssignmentPage } from '@/pages/student/StudentAssignmentPage'
import { AdminTrackContentPage } from '@/pages/admin/AdminTrackContentPage'
import { AdminTrackViewPage } from '@/pages/admin/AdminTrackViewPage'
import { AdminTracksPage } from '@/pages/admin/AdminTracksPage'
import { AdminUsersPage } from '@/pages/admin/AdminUsersPage'
import { AdminUserDetailPage } from '@/pages/admin/AdminUserDetailPage'
import { ConfirmEmailActionPage } from '@/pages/auth/ConfirmEmailActionPage'
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'
import { ResendConfirmationPage } from '@/pages/auth/ResendConfirmationPage'
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage'
import { DesignSystemPage } from '@/pages/DesignSystemPage'
import { ForbiddenPage } from '@/pages/ForbiddenPage'
import { InstructorDashboardPage } from '@/pages/instructor/InstructorDashboardPage'
import { InstructorTrackPage } from '@/pages/instructor/InstructorTrackPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { NotificationsPage } from '@/pages/NotificationsPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { SettingsPage } from '@/pages/SettingsPage'
import { StudentCatalogPage } from '@/pages/student/StudentCatalogPage'
import { StudentTrackPage } from '@/pages/student/StudentTrackPage'
import { StudentTracksPage } from '@/pages/student/StudentTracksPage'
import { StudentDashboardPage } from '@/pages/student/StudentDashboardPage'
import { StudentApplicationsPage } from '@/pages/student/StudentApplicationsPage'
import { StudentAttendancePage } from '@/pages/student/StudentAttendancePage'
import { AchievementsPage } from '@/pages/student/AchievementsPage'
import { InstructorAttendancePage } from '@/pages/instructor/InstructorAttendancePage'
import { InstructorPointsPage } from '@/pages/instructor/InstructorPointsPage'
import { AdminAttendancePage } from '@/pages/admin/AdminAttendancePage'
import { AdminPointsPage } from '@/pages/admin/AdminPointsPage'
import { AdminBadgesPage } from '@/pages/admin/AdminBadgesPage'
import { AdminEmailsPage } from '@/pages/admin/AdminEmailsPage'
import { InstructorAnalyticsPage } from '@/pages/instructor/InstructorAnalyticsPage'
import { AdminAnalyticsPage } from '@/pages/admin/AdminAnalyticsPage'
import { TrackAnalyticsPage } from '@/pages/analytics/TrackAnalyticsPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { LeaderboardPage } from '@/pages/LeaderboardPage'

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
          { path: 'resend-confirmation', element: <ResendConfirmationPage /> },
        ],
      },
      { path: 'reset-password', element: <ResetPasswordPage /> },
      { path: 'auth/confirm', element: <ConfirmEmailActionPage /> },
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
          { path: 'leaderboard', element: <LeaderboardPage />, handle: { crumb: 'Leaderboard' } },
          {
            element: <RequireRole roles={['admin', 'instructor']} />,
            children: [
              { path: 'analytics/tracks/:trackId', element: <TrackAnalyticsPage />, handle: { crumb: 'Track analytics' } },
              { path: 'instructor/students/:studentId', element: <InstructorStudentPage />, handle: { crumb: 'Student' } },
              { path: 'reports', element: <ReportsPage />, handle: { crumb: 'Reports' } },
            ],
          },
          {
            element: <RequireRole roles={['admin']} />,
            children: [
              { path: 'admin/analytics', element: <AdminAnalyticsPage />, handle: { crumb: 'Analytics' } },
              { path: 'admin/emails', element: <AdminEmailsPage />, handle: { crumb: 'Email delivery' } },
              { path: 'admin', element: <AdminDashboardPage />, handle: { crumb: 'Admin' } },
              { path: 'admin/users', element: <AdminUsersPage />, handle: { crumb: 'Users' } },
              { path: 'admin/users/:userId', element: <AdminUserDetailPage />, handle: { crumb: 'User' } },
              { path: 'admin/tracks', element: <AdminTracksPage />, handle: { crumb: 'Tracks' } },
              { path: 'admin/tracks/:trackId', element: <AdminTrackViewPage />, handle: { crumb: 'Track' } },
              { path: 'admin/tracks/:trackId/content', element: <AdminTrackContentPage />, handle: { crumb: 'Track content' } },
              { path: 'admin/tracks/:trackId/assignments', element: <AdminTrackAssignmentsPage />, handle: { crumb: 'Assignments' } },
              { path: 'admin/attendance', element: <AdminAttendancePage />, handle: { crumb: 'Attendance' } },
              { path: 'admin/points', element: <AdminPointsPage />, handle: { crumb: 'Points' } },
              { path: 'admin/badges', element: <AdminBadgesPage />, handle: { crumb: 'Badges' } },
              { path: 'admin/assignments/:assignmentId', element: <AssignmentSubmissionsPage backTo={(t) => `/admin/tracks/${t}/assignments`} studentLink={(id) => `/admin/users/${id}`} />, handle: { crumb: 'Submissions' } },
              { path: 'admin/applications/analytics', element: <Navigate to="/admin/applications" replace /> },
              { path: 'admin/applications', element: <ApplicationsListPage basePath="/admin/applications" />, handle: { crumb: 'Applications' } },
              { path: 'admin/applications/:id', element: <ApplicationDetailPage backTo="/admin/applications" />, handle: { crumb: 'Application' } },
              { path: 'design-system', element: <DesignSystemPage />, handle: { crumb: 'Design system' } },
            ],
          },
          {
            element: <RequireRole roles={['instructor']} />,
            children: [
              { path: 'instructor', element: <InstructorDashboardPage />, handle: { crumb: 'Instructor' } },
              { path: 'instructor/analytics', element: <InstructorAnalyticsPage />, handle: { crumb: 'Analytics' } },
              { path: 'instructor/track', element: <InstructorTrackPage />, handle: { crumb: 'My track' } },
              { path: 'instructor/assignments', element: <InstructorAssignmentsPage />, handle: { crumb: 'Assignments' } },
              { path: 'instructor/assignments/:assignmentId', element: <AssignmentSubmissionsPage backTo={() => '/instructor/assignments'} studentLink={(id) => `/instructor/students/${id}`} />, handle: { crumb: 'Submissions' } },
              { path: 'instructor/attendance', element: <InstructorAttendancePage />, handle: { crumb: 'Attendance' } },
              { path: 'instructor/points', element: <InstructorPointsPage />, handle: { crumb: 'Points' } },
              { path: 'instructor/applications', element: <ApplicationsListPage basePath="/instructor/applications" />, handle: { crumb: 'Applications' } },
              { path: 'instructor/applications/:id', element: <ApplicationDetailPage backTo="/instructor/applications" />, handle: { crumb: 'Application' } },
            ],
          },
          {
            element: <RequireRole roles={['student']} />,
            children: [
              {
                element: <RequireCompletedProfile />,
                children: [
                  { path: 'student', element: <StudentDashboardPage />, handle: { crumb: 'Student' } },
                  { path: 'student/tracks', element: <StudentTracksPage />, handle: { crumb: 'My tracks' } },
                  { path: 'student/tracks/:trackId', element: <StudentTrackPage />, handle: { crumb: 'Track' } },
                  { path: 'student/assignments', element: <StudentAssignmentsPage />, handle: { crumb: 'Assignments' } },
                  { path: 'student/assignments/:assignmentId', element: <StudentAssignmentPage />, handle: { crumb: 'Assignment' } },
                  { path: 'student/catalog', element: <StudentCatalogPage />, handle: { crumb: 'Browse tracks' } },
                  { path: 'student/applications', element: <StudentApplicationsPage />, handle: { crumb: 'My applications' } },
                  { path: 'student/achievements', element: <AchievementsPage />, handle: { crumb: 'Achievements' } },
                  { path: 'student/attendance', element: <StudentAttendancePage />, handle: { crumb: 'My attendance' } },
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

const router = createBrowserRouter(routes.map((r) => ({ ...r, errorElement: <RouteError /> })))

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
