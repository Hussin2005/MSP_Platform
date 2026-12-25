import { db, dbError } from './db'

export type TrackStatus = 'draft' | 'published' | 'closed' | 'archived'

export interface TrackStats {
  trackId: string
  title: string
  category: string | null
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

export interface TrackDetails {
  description: string
  requirements: string
  imagePath: string | null
  category: string | null
}

export interface TrackEnrollment {
  studentId: string
  fullName: string
  email: string
  status: 'active' | 'completed' | 'dropped'
  enrolledAt: string
}

export async function getTrackStats(): Promise<TrackStats[]> {
  const { data, error } = await db().rpc('get_track_stats')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    trackId: r.track_id as string,
    title: r.title as string,
    category: (r.category as string | null) ?? null,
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

export interface TrackOption {
  id: string
  title: string
}

/**
 * Every track a filter can offer the signed-in user: all published tracks for anyone, plus any track they
 * belong to (the database policies return exactly that), so the leaderboard's track filter works for
 * students and instructors too, not only for admins.
 */
export async function listTrackOptions(): Promise<TrackOption[]> {
  const { data, error } = await db().from('tracks').select('id, title, status').order('title')
  if (error) throw dbError(error)
  return (data ?? []).map((r) => ({ id: r.id as string, title: r.title as string }))
}

export async function getTrackDetails(id: string): Promise<TrackDetails> {
  const { data, error } = await db().from('tracks').select('description, requirements, image_path, category').eq('id', id).single()
  if (error) throw dbError(error)
  return {
    description: data?.description ?? '',
    requirements: data?.requirements ?? '',
    imagePath: (data?.image_path as string | null) ?? null,
    category: (data?.category as string | null) ?? null,
  }
}

/** Creates a track and returns its id (so an image can be uploaded right after). */
export async function createTrack(title: string, description: string, status: TrackStatus, requirements: string, category: string | null): Promise<string> {
  const { data, error } = await db()
    .from('tracks')
    .insert({ title, description: description || null, requirements: requirements || null, status, category })
    .select('id')
    .single()
  if (error) throw dbError(error)
  return data.id as string
}

export async function updateTrack(
  id: string,
  patch: { title?: string; description?: string; status?: TrackStatus; requirements?: string; image_path?: string | null; category?: string | null },
): Promise<void> {
  const { error } = await db().from('tracks').update(patch).eq('id', id)
  if (error) throw dbError(error)
}

/**
 * Saves the catalog details of a track: description, requirements and image.
 * Instructors may change only these three fields, and only for their own track (enforced in the database).
 */
export async function updateTrackDetails(
  id: string,
  details: { description: string; requirements: string; imagePath: string | null },
): Promise<void> {
  const { error } = await db().rpc('update_track_details', {
    _track: id,
    _description: details.description,
    _requirements: details.requirements,
    _image_path: details.imagePath,
  })
  if (error) throw dbError(error)
}

/** Uploads a track image to the public track-images bucket and returns its object path. */
export async function uploadTrackImage(trackId: string, file: File): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80)
  const path = `${trackId}/${Date.now()}-${safeName}`
  const { error } = await db().storage.from('track-images').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw dbError(error)
  return path
}

/** Public URL for a track image (the bucket is public; an empty path gives an empty URL). */
export function trackImageUrl(path: string | null): string {
  if (!path) return ''
  return db().storage.from('track-images').getPublicUrl(path).data.publicUrl
}

export async function listTrackInstructors(trackId: string): Promise<TrackInstructor[]> {
  const { data, error } = await db().from('track_instructors').select('instructor_id, profiles!track_instructors_instructor_id_fkey(username, full_name)').eq('track_id', trackId)
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const p = r.profiles as unknown as { username: string | null; full_name: string } | { username: string | null; full_name: string }[] | null
    const pr = Array.isArray(p) ? p[0] : p
    const name = pr?.username || pr?.full_name
    return { instructorId: r.instructor_id, name: name || 'Instructor' }
  })
}

/** admin_list_users returns at most 100 rows per call, so page through every user of one role. */
async function listAllUsersByRole(role: 'student' | 'instructor'): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let offset = 0; offset < 5000; offset += 100) {
    const { data, error } = await db().rpc('admin_list_users', { _search: null, _limit: 100, _offset: offset, _role: role })
    if (error) throw dbError(error)
    const rows = (data ?? []) as Record<string, unknown>[]
    out.push(...rows)
    if (rows.length < 100) break
  }
  return out
}

/** Instructors who have no track yet (an instructor can teach only one track). */
export async function listAssignableInstructors(): Promise<{ id: string; name: string }[]> {
  const [users, taken] = await Promise.all([
    listAllUsersByRole('instructor'),
    db().from('track_instructors').select('instructor_id'),
  ])
  if (taken.error) throw dbError(taken.error)
  const used = new Set((taken.data ?? []).map((r) => r.instructor_id))
  return users
    .filter((u) => u.role === 'instructor' && u.is_active && !used.has(u.id as string))
    .map((u) => ({ id: u.id as string, name: ((u.username as string) || (u.full_name as string) || (u.email as string)) }))
}

export async function assignInstructor(trackId: string, instructorId: string): Promise<void> {
  const { error } = await db().rpc('assign_instructor', { _track: trackId, _instructor: instructorId })
  if (error) throw dbError(error)
}

export async function unassignInstructor(trackId: string, instructorId: string): Promise<void> {
  const { error } = await db().rpc('unassign_instructor', { _track: trackId, _instructor: instructorId })
  if (error) throw dbError(error)
}

// --- Enrollment management (admin) ---------------------------------------------------------------

export async function listTrackEnrollments(trackId: string): Promise<TrackEnrollment[]> {
  const { data, error } = await db().rpc('admin_list_track_enrollments', { _track: trackId })
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    studentId: r.student_id as string,
    fullName: (r.full_name as string) || 'Student',
    email: (r.email as string) || '',
    status: r.status as TrackEnrollment['status'],
    enrolledAt: r.enrolled_at as string,
  }))
}

/** Students who could be added to this track: student accounts, active, profile complete, not already enrolled. */
export async function listEnrollableStudents(trackId: string): Promise<{ id: string; name: string }[]> {
  const [users, enrolled] = await Promise.all([
    listAllUsersByRole('student'),
    db().rpc('admin_list_track_enrollments', { _track: trackId }),
  ])
  if (enrolled.error) throw dbError(enrolled.error)
  const taken = new Set(
    ((enrolled.data ?? []) as Record<string, unknown>[])
      .filter((r) => r.status === 'active' || r.status === 'completed')
      .map((r) => r.student_id as string),
  )
  return users
    .filter((u) => u.role === 'student' && u.is_active && u.profile_completed && !taken.has(u.id as string))
    .map((u) => ({ id: u.id as string, name: ((u.username as string) || (u.full_name as string) || (u.email as string)) }))
}

export async function enrollStudent(trackId: string, studentId: string): Promise<void> {
  const { error } = await db().rpc('admin_enroll_student', { _track: trackId, _student: studentId })
  if (error) throw dbError(error)
}

export async function dropEnrollment(trackId: string, studentId: string): Promise<void> {
  const { error } = await db().rpc('admin_drop_enrollment', { _track: trackId, _student: studentId })
  if (error) throw dbError(error)
}
