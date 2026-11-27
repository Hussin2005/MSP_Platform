import { db, dbError } from './db'

export type TrackStatus = 'draft' | 'published' | 'archived'

export interface TrackStats {
  trackId: string
  title: string
  status: TrackStatus
  instructors: number
  students: number
  sessions: number
  assignments: number
  submissions: number
  attendanceRate: number | null
  totalPoints: number
}

export interface TrackInstructor {
  instructorId: string
  name: string
}

export interface PendingRequest {
  id: string
  trackId: string
  trackTitle: string
  studentName: string
  createdAt: string
}

export async function getTrackStats(): Promise<TrackStats[]> {
  const { data, error } = await db().rpc('get_track_stats')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    trackId: r.track_id as string,
    title: r.title as string,
    status: r.status as TrackStatus,
    instructors: Number(r.instructors),
    students: Number(r.students),
    sessions: Number(r.sessions),
    assignments: Number(r.assignments),
    submissions: Number(r.submissions),
    attendanceRate: r.attendance_rate === null ? null : Number(r.attendance_rate),
    totalPoints: Number(r.total_points),
  }))
}

export async function getTrackDescription(id: string): Promise<string> {
  const { data, error } = await db().from('tracks').select('description').eq('id', id).single()
  if (error) throw dbError(error)
  return data?.description ?? ''
}

export async function createTrack(title: string, description: string, status: TrackStatus): Promise<void> {
  const { error } = await db().from('tracks').insert({ title, description: description || null, status })
  if (error) throw dbError(error)
}

export async function updateTrack(id: string, patch: { title?: string; description?: string; status?: TrackStatus }): Promise<void> {
  const { error } = await db().from('tracks').update(patch).eq('id', id)
  if (error) throw dbError(error)
}

export async function listTrackInstructors(trackId: string): Promise<TrackInstructor[]> {
  const { data, error } = await db().from('track_instructors').select('instructor_id, profiles(full_name)').eq('track_id', trackId)
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const p = r.profiles as unknown as { full_name: string } | { full_name: string }[] | null
    const name = Array.isArray(p) ? p[0]?.full_name : p?.full_name
    return { instructorId: r.instructor_id, name: name || 'Instructor' }
  })
}

/** Instructors who have no track yet (an instructor can teach only one track). */
export async function listAssignableInstructors(): Promise<{ id: string; name: string }[]> {
  const [users, taken] = await Promise.all([
    db().rpc('admin_list_users', { _search: null, _limit: 200, _offset: 0 }),
    db().from('track_instructors').select('instructor_id'),
  ])
  if (users.error) throw dbError(users.error)
  if (taken.error) throw dbError(taken.error)
  const used = new Set((taken.data ?? []).map((r) => r.instructor_id))
  return ((users.data ?? []) as Record<string, unknown>[])
    .filter((u) => u.role === 'instructor' && u.is_active && !used.has(u.id as string))
    .map((u) => ({ id: u.id as string, name: ((u.full_name as string) || (u.email as string)) }))
}

export async function assignInstructor(trackId: string, instructorId: string): Promise<void> {
  const { error } = await db().rpc('assign_instructor', { _track: trackId, _instructor: instructorId })
  if (error) throw dbError(error)
}

export async function unassignInstructor(trackId: string, instructorId: string): Promise<void> {
  const { error } = await db().rpc('unassign_instructor', { _track: trackId, _instructor: instructorId })
  if (error) throw dbError(error)
}

export async function listPendingRequests(): Promise<PendingRequest[]> {
  const { data, error } = await db()
    .from('enrollment_requests')
    .select('id, track_id, created_at, tracks(title), profiles!enrollment_requests_student_id_fkey(full_name)')
    .eq('status', 'pending')
    .order('created_at')
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const t = r.tracks as unknown as { title: string } | { title: string }[] | null
    const p = r.profiles as unknown as { full_name: string } | { full_name: string }[] | null
    return {
      id: r.id,
      trackId: r.track_id,
      trackTitle: (Array.isArray(t) ? t[0]?.title : t?.title) ?? 'Track',
      studentName: (Array.isArray(p) ? p[0]?.full_name : p?.full_name) || 'Student',
      createdAt: r.created_at,
    }
  })
}

export async function decideRequest(id: string, approve: boolean): Promise<void> {
  const { error } = await db().rpc('decide_enrollment_request', { _request: id, _approve: approve })
  if (error) throw dbError(error)
}
