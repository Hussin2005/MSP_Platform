import { db, dbError } from './db'

export interface CatalogTrack {
  id: string
  title: string
  description: string
}
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export interface EnrollmentRequest {
  id: string
  trackId: string
  trackTitle: string
  status: RequestStatus
  createdAt: string
  decisionNote: string | null
}

/** Published tracks the student can request, plus any track they belong to. RLS returns nothing else. */
export async function getCatalog(): Promise<CatalogTrack[]> {
  const { data, error } = await db().from('tracks').select('id, title, description').order('title')
  if (error) throw dbError(error)
  return (data ?? []).map((t) => ({ id: t.id, title: t.title, description: t.description ?? '' }))
}

export async function getMyRequests(): Promise<EnrollmentRequest[]> {
  const { data, error } = await db().from('enrollment_requests').select('id, track_id, status, created_at, decision_note, tracks(title)').order('created_at', { ascending: false })
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const track = r.tracks as unknown as { title: string } | { title: string }[] | null
    const title = Array.isArray(track) ? track[0]?.title : track?.title
    return { id: r.id, trackId: r.track_id, trackTitle: title ?? 'Track', status: r.status, createdAt: r.created_at, decisionNote: r.decision_note }
  })
}

export async function getMyEnrolledTrackIds(): Promise<string[]> {
  const { data, error } = await db().from('track_enrollments').select('track_id, status').in('status', ['active', 'completed'])
  if (error) throw dbError(error)
  return (data ?? []).map((r) => r.track_id)
}

export async function requestEnrollment(trackId: string, studentId: string, message?: string): Promise<void> {
  const { error } = await db().from('enrollment_requests').insert({ track_id: trackId, student_id: studentId, message: message || null })
  if (error) throw dbError(error)
}

export async function cancelRequest(id: string): Promise<void> {
  const { error } = await db().rpc('cancel_enrollment_request', { _request: id })
  if (error) throw dbError(error)
}

/** The track an instructor teaches (an instructor has exactly one). Null while no track is assigned. */
export async function getMyTeachingTrack(): Promise<{ id: string; title: string } | null> {
  const { data, error } = await db().from('track_instructors').select('track_id, tracks(title)').limit(1)
  if (error) throw dbError(error)
  const row = (data ?? [])[0]
  if (!row) return null
  const track = row.tracks as unknown as { title: string } | { title: string }[] | null
  const title = Array.isArray(track) ? track[0]?.title : track?.title
  return { id: row.track_id, title: title ?? 'Track' }
}
