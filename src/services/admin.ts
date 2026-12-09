import type { Role } from '@/features/auth/types'
import type { ApplicationStatus } from './applications'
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

/** Which column the Users list is ordered by on the server. */
export type UserSortKey = 'user' | 'role' | 'active' | 'last_sign_in'

export async function listUsers(search: string, filters: UserFilters, page: number, pageSize: number, sort?: { key: string; direction: 'asc' | 'desc' } | null): Promise<{ users: AdminUser[]; total: number }> {
  const { data, error } = await db().rpc('admin_list_users', {
    _search: search || null,
    _limit: pageSize,
    _offset: (page - 1) * pageSize,
    _role: filters.role,
    _track: filters.trackId,
    _sort: sort?.key ?? null,
    _dir: sort?.direction ?? 'asc',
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

export interface UserApplication {
  id: string
  trackId: string
  trackTitle: string
  status: ApplicationStatus
  statement: string
  experience: string | null
  hasPriorActivity: boolean | null
  priorActivityDetails: string | null
  comments: string | null
  interviewAt: string | null
  interviewLocation: string | null
  decisionNote: string | null
  decidedAt: string | null
  createdAt: string
}

export interface UserTrackLink {
  trackId: string
  trackTitle: string
  status: string
  at: string
}

export interface AdminUserDetail {
  id: string
  email: string
  fullName: string
  username: string | null
  phone: string | null
  university: string | null
  department: string | null
  academicYear: string | null
  isActive: boolean
  isOwner: boolean
  emailConfirmed: boolean
  profileCompletedAt: string | null
  createdAt: string
  lastSignInAt: string | null
  roles: Role[]
  applications: UserApplication[]
  enrollments: UserTrackLink[]
  instructorTracks: UserTrackLink[]
}

/** One user's profile, applications, enrollments and instructor tracks. Admin only (checked in the database). */
export async function getUserDetail(userId: string): Promise<AdminUserDetail | null> {
  const { data, error } = await db().rpc('admin_get_user', { _user: userId })
  if (error) throw dbError(error)
  if (!data) return null
  const r = data as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const s = (v: unknown) => (v as string | null) ?? null
  return {
    id: r.id,
    email: r.email,
    fullName: r.full_name ?? '',
    username: s(r.username),
    phone: s(r.phone),
    university: s(r.university),
    department: s(r.department),
    academicYear: s(r.academic_year),
    isActive: r.is_active === true,
    isOwner: r.is_owner === true,
    emailConfirmed: r.email_confirmed === true,
    profileCompletedAt: s(r.profile_completed_at),
    createdAt: r.created_at,
    lastSignInAt: s(r.last_sign_in_at),
    roles: (r.roles ?? []) as Role[],
    applications: ((r.applications ?? []) as Record<string, any>[]).map((a) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      id: a.id, trackId: a.track_id, trackTitle: a.track_title, status: a.status as ApplicationStatus, statement: a.statement ?? '',
      experience: s(a.experience), hasPriorActivity: a.has_prior_activity ?? null, priorActivityDetails: s(a.prior_activity_details),
      comments: s(a.comments), interviewAt: s(a.interview_at), interviewLocation: s(a.interview_location),
      decisionNote: s(a.decision_note), decidedAt: s(a.decided_at), createdAt: a.created_at,
    })),
    enrollments: ((r.enrollments ?? []) as Record<string, any>[]).map((e) => ({ trackId: e.track_id, trackTitle: e.track_title, status: e.status, at: e.enrolled_at })), // eslint-disable-line @typescript-eslint/no-explicit-any
    instructorTracks: ((r.instructor_tracks ?? []) as Record<string, any>[]).map((e) => ({ trackId: e.track_id, trackTitle: e.track_title, status: e.status, at: e.assigned_at })), // eslint-disable-line @typescript-eslint/no-explicit-any
  }
}
