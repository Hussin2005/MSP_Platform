import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Spinner } from '@/components/ui'
import { useAuth } from './AuthProvider'
import { roleHome, type Role } from './types'

function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-live="polite">
      <Spinner />
      <span className="sr-only">Loading</span>
    </div>
  )
}

/**
 * UX guard only. The database enforces every permission with RLS and secure functions; these
 * guards just send people to the right screen. A tampered frontend still cannot read or write data.
 */
const USERNAME_EXEMPT = ['/profile', '/complete-profile']

export function RequireAuth() {
  const { status, context } = useAuth()
  const location = useLocation()
  if (status === 'loading' || (status === 'signed-in' && !context)) return <FullPageSpinner />
  if (status === 'signed-out') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  // Everyone needs a username. Accounts from before usernames existed are sent to their profile until they choose one.
  if (context && !context.username && !USERNAME_EXEMPT.includes(location.pathname)) {
    return <Navigate to={context.role === 'student' && !context.profileCompleted ? '/complete-profile' : '/profile'} replace />
  }
  return <Outlet />
}

export function RequireRole({ roles }: { roles: Role[] }) {
  const { context } = useAuth()
  if (!context?.role || !roles.includes(context.role)) return <Navigate to="/forbidden" replace />
  return <Outlet />
}

/** Students must finish their profile before using student pages. */
export function RequireCompletedProfile() {
  const { context } = useAuth()
  if (context?.role === 'student' && !context.profileCompleted) return <Navigate to="/complete-profile" replace />
  return <Outlet />
}

/** Login/register pages: signed-in users go straight to their dashboard. */
export function PublicOnly() {
  const { status, context } = useAuth()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'signed-in' && context?.role) return <Navigate to={roleHome[context.role]} replace />
  return <Outlet />
}

export function RootRedirect() {
  const { status, context } = useAuth()
  if (status === 'loading' || (status === 'signed-in' && !context)) return <FullPageSpinner />
  if (status === 'signed-in' && context?.role) return <Navigate to={roleHome[context.role]} replace />
  return <Navigate to="/login" replace />
}
