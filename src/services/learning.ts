import { db, dbError } from './db'

export interface CatalogCourse {
  id: string
  trackId: string
  title: string
  description: string
  startsOn: string | null
  endsOn: string | null
}
export interface CatalogTrack {
  id: string
  title: string
  description: string
  courses: CatalogCourse[]
}
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export interface EnrollmentRequest {
  id: string
  courseId: string
  courseTitle: string
  status: RequestStatus
  createdAt: string
  decisionNote: string | null
}

/** Active tracks with their published courses. RLS returns nothing else to a student. */
export async function getCatalog(): Promise<CatalogTrack[]> {
  const c = db()
  const [tracks, courses] = await Promise.all([
    c.from('tracks').select('id, title, description').order('title'),
    c.from('courses').select('id, track_id, title, description, starts_on, ends_on').order('title'),
  ])
  if (tracks.error) throw dbError(tracks.error)
  if (courses.error) throw dbError(courses.error)
  return (tracks.data ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description ?? '',
    courses: (courses.data ?? [])
      .filter((x) => x.track_id === t.id)
      .map((x) => ({ id: x.id, trackId: x.track_id, title: x.title, description: x.description ?? '', startsOn: x.starts_on, endsOn: x.ends_on })),
  }))
}

export async function getMyRequests(): Promise<EnrollmentRequest[]> {
  const { data, error } = await db().from('enrollment_requests').select('id, course_id, status, created_at, decision_note, courses(title)').order('created_at', { ascending: false })
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const course = r.courses as unknown as { title: string } | { title: string }[] | null
    const title = Array.isArray(course) ? course[0]?.title : course?.title
    return { id: r.id, courseId: r.course_id, courseTitle: title ?? 'Course', status: r.status, createdAt: r.created_at, decisionNote: r.decision_note }
  })
}

export async function getMyEnrolledCourseIds(): Promise<string[]> {
  const { data, error } = await db().from('course_enrollments').select('course_id, status').in('status', ['active', 'completed'])
  if (error) throw dbError(error)
  return (data ?? []).map((r) => r.course_id)
}

export async function requestEnrollment(courseId: string, studentId: string, message?: string): Promise<void> {
  const { error } = await db().from('enrollment_requests').insert({ course_id: courseId, student_id: studentId, message: message || null })
  if (error) throw dbError(error)
}

export async function cancelRequest(id: string): Promise<void> {
  const { error } = await db().rpc('cancel_enrollment_request', { _request: id })
  if (error) throw dbError(error)
}

export async function countAssignedCourses(): Promise<number> {
  const { count, error } = await db().from('course_instructors').select('course_id', { count: 'exact', head: true })
  if (error) throw dbError(error)
  return count ?? 0
}
