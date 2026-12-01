import type { Role } from '@/features/auth/types'
import { db, dbError } from './db'

export interface AdminUser {
  id: string
  email: string
  fullName: string
  username: string | null
  role: Role | null
  isActive: boolean
  /** The platform owner account. Comes from the database; nobody else can deactivate it or change its role. */
  isOwner: boolean
  emailConfirmed: boolean
  profileCompleted: boolean
  createdAt: string
  lastSignInAt: string | null
}

/**
 * Which controls apply to one row of the admin users table.
 * The platform owner account is read-only here: no other admin can deactivate it or change its role,
 * and the owner cannot do either to itself. The database refuses these changes anyway; this keeps
 * the buttons from offering something that would fail.
 */
export function accountControls(
  user: Pick<AdminUser, 'id' | 'isOwner'>,
  viewer: { userId?: string; isOwner?: boolean },
): { isSelf: boolean; canChangeRole: boolean; canToggleActive: boolean; canDelete: boolean } {
  const isSelf = viewer.userId !== undefined && user.id === viewer.userId
  const manageable = !isSelf && !user.isOwner
  return {
    isSelf,
    canChangeRole: manageable,
    canToggleActive: manageable,
    canDelete: manageable && viewer.isOwner === true,
  }
}

/** The Users page filters. `role` keeps one role, `trackId` keeps that track's instructors and students. */
export interface UserFilters {
  role: Role | null
  trackId: string | null
}

export const noUserFilters: UserFilters = { role: null, trackId: null }

export interface TrackOption {
  id: string
  title: string
  status: string
}

const roleNoun: Record<Role, string> = { admin: 'Admins', instructor: 'Instructors', student: 'Students' }

/**
 * Plain-language description of the active Users filters, or null when none is set.
 * `trackTitle` is the selected track's title (null while it is still loading).
 */
export function userFilterSummary(filters: UserFilters, trackTitle: string | null): string | null {
  if (!filters.role && !filters.trackId) return null
  if (filters.trackId) {
    const who = filters.role ? roleNoun[filters.role] : 'Instructors and students'
    return trackTitle ? `${who} in ${trackTitle}` : who
  }
  return filters.role ? roleNoun[filters.role] : null
}

export async function listUsers(search: string, filters: UserFilters, page: number, pageSize: number): Promise<{ users: AdminUser[]; total: number }> {
  const { data, error } = await db().rpc('admin_list_users', {
    _search: search || null,
    _limit: pageSize,
    _offset: (page - 1) * pageSize,
    _role: filters.role,
    _track: filters.trackId,
  })
  if (error) throw dbError(error)
  const rows = (data ?? []) as Record<string, unknown>[]
  return {
    total: rows.length ? Number(rows[0].total) : 0,
    users: rows.map((r) => ({
      id: r.id as string,
      email: r.email as string,
      fullName: (r.full_name as string) ?? '',
      username: (r.username as string | null) ?? null,
      role: (r.role as Role | null) ?? null,
      isActive: r.is_active as boolean,
      isOwner: r.is_owner === true,
      emailConfirmed: r.email_confirmed as boolean,
      profileCompleted: r.profile_completed as boolean,
      createdAt: r.created_at as string,
      lastSignInAt: (r.last_sign_in_at as string | null) ?? null,
    })),
  }
}

/** Every track, for the Users page track filter. */
export async function listTrackOptions(): Promise<TrackOption[]> {
  const { data, error } = await db().from('tracks').select('id, title, status').order('title')
  if (error) throw dbError(error)
  return (data ?? []).map((t) => ({ id: t.id as string, title: t.title as string, status: t.status as string }))
}

export async function setUserRole(userId: string, role: Role): Promise<void> {
  const { error } = await db().rpc('set_user_role', { _user: userId, _role: role })
  if (error) throw dbError(error)
}

export async function setUserActive(userId: string, active: boolean): Promise<void> {
  const { error } = await db().rpc('set_user_active', { _user: userId, _active: active })
  if (error) throw dbError(error)
}

/** Permanently delete an account. Only the platform owner can call this; the database refuses anyone else. */
export async function deleteUserAccount(userId: string): Promise<void> {
  const { error } = await db().rpc('delete_user_account', { _user: userId })
  if (error) throw dbError(error)
}

export interface Invite {
  id: string
  email: string
  status: 'pending' | 'accepted' | 'revoked'
  expiresAt: string
  createdAt: string
}

export async function listInvites(): Promise<Invite[]> {
  const { data, error } = await db().from('instructor_invites').select('id, email, status, expires_at, created_at').order('created_at', { ascending: false }).limit(50)
  if (error) throw dbError(error)
  return (data ?? []).map((r) => ({ id: r.id, email: r.email, status: r.status, expiresAt: r.expires_at, createdAt: r.created_at }))
}

export async function inviteInstructor(email: string): Promise<void> {
  const { error } = await db().rpc('invite_instructor', { _email: email })
  if (error) throw dbError(error)
}

export async function resendInvite(id: string): Promise<void> {
  const { error } = await db().rpc('resend_instructor_invite', { _invite: id })
  if (error) throw dbError(error)
}

export async function revokeInvite(id: string): Promise<void> {
  const { error } = await db().rpc('revoke_instructor_invite', { _invite: id })
  if (error) throw dbError(error)
}

export async function adminStats(): Promise<{ users: number; pendingInvites: number; openApplications: number }> {
  const c = db()
  const [users, invites, requests] = await Promise.all([
    c.rpc('admin_list_users', { _limit: 1, _offset: 0 }),
    c.from('instructor_invites').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    c.from('track_applications').select('id', { count: 'exact', head: true }).in('status', ['pending', 'interview_scheduled', 'waiting']),
  ])
  if (users.error) throw dbError(users.error)
  if (invites.error) throw dbError(invites.error)
  if (requests.error) throw dbError(requests.error)
  const rows = (users.data ?? []) as { total: number }[]
  return { users: rows.length ? Number(rows[0].total) : 0, pendingInvites: invites.count ?? 0, openApplications: requests.count ?? 0 }
}
