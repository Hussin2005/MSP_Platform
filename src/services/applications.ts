import { db, dbError } from './db'

export type ApplicationStatus = 'pending' | 'interview_scheduled' | 'waiting' | 'accepted' | 'rejected'

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  pending: 'Pending',
  interview_scheduled: 'Interview scheduled',
  waiting: 'Waiting',
  accepted: 'Accepted',
  rejected: 'Rejected',
}

/** A student's own application (the database returns only the signed-in student's rows). */
export interface MyApplication {
  id: string
  trackId: string
  trackTitle: string
  status: ApplicationStatus
  statement: string
  hasPriorActivity: boolean | null
  priorActivityDetails: string | null
  experience: string | null
  comments: string | null
  interviewAt: string | null
  interviewLocation: string | null
  decisionNote: string | null
  decidedAt: string | null
  createdAt: string
  /** When the application reached its current status: the decision date for accepted/rejected, the deferral date for waiting. */
  statusChangedAt: string
}

/** The reviewer view of an application: instructors of the track and admins only (checked in the database). */
export interface ReviewApplication {
  id: string
  trackId: string
  trackTitle: string
  studentId: string
  studentName: string
  studentEmail: string
  studentPhone: string | null
  university: string | null
  department: string | null
  statement: string
  hasPriorActivity: boolean | null
  priorActivityDetails: string | null
  experience: string | null
  comments: string | null
  academicYear: string | null
  status: ApplicationStatus
  interviewAt: string | null
  interviewLocation: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionNote: string | null
  createdAt: string
  /** When the application reached its current status: the decision date for accepted/rejected, the deferral date for waiting. */
  statusChangedAt: string
}

export interface ApplicationNote {
  id: string
  authorId: string | null
  body: string
  createdAt: string
}

export interface ApplicationEvent {
  id: string
  fromStatus: ApplicationStatus | null
  toStatus: ApplicationStatus
  note: string | null
  createdAt: string
}

export async function getMyApplications(): Promise<MyApplication[]> {
  const { data, error } = await db().rpc('list_my_applications')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    trackId: r.track_id as string,
    trackTitle: (r.track_title as string) || 'Track',
    status: r.status as ApplicationStatus,
    statement: r.statement as string,
    hasPriorActivity: (r.has_prior_activity as boolean | null) ?? null,
    priorActivityDetails: (r.prior_activity_details as string | null) ?? null,
    experience: (r.experience as string | null) ?? null,
    comments: (r.comments as string | null) ?? null,
    interviewAt: (r.interview_at as string | null) ?? null,
    interviewLocation: (r.interview_location as string | null) ?? null,
    decisionNote: (r.decision_note as string | null) ?? null,
    decidedAt: (r.decided_at as string | null) ?? null,
    createdAt: r.created_at as string,
    statusChangedAt: (r.status_changed_at as string | null) ?? (r.created_at as string),
  }))
}

export interface ApplicationAnswers {
  statement: string
  experience: string
  hasPriorActivity: boolean
  priorActivityDetails: string
  comments: string
}

export async function applyToTrack(trackId: string, a: ApplicationAnswers): Promise<void> {
  const { error } = await db().rpc('apply_to_track', {
    _track: trackId,
    _statement: a.statement,
    _experience: a.experience,
    _has_prior_activity: a.hasPriorActivity,
    _prior_activity_details: a.hasPriorActivity ? a.priorActivityDetails : 'N/A',
    _comments: a.comments || null,
  })
  if (error) throw dbError(error)
}

function mapReview(r: Record<string, unknown>): ReviewApplication {
  return {
    id: r.id as string,
    trackId: r.track_id as string,
    trackTitle: r.track_title as string,
    studentId: r.student_id as string,
    studentName: (r.student_name as string) || 'Student',
    studentEmail: r.student_email as string,
    studentPhone: (r.student_phone as string | null) ?? null,
    university: (r.university as string | null) ?? null,
    department: (r.department as string | null) ?? null,
    statement: r.statement as string,
    hasPriorActivity: (r.has_prior_activity as boolean | null) ?? null,
    priorActivityDetails: (r.prior_activity_details as string | null) ?? null,
    experience: (r.experience as string | null) ?? null,
    comments: (r.comments as string | null) ?? null,
    academicYear: (r.academic_year as string | null) ?? null,
    status: r.status as ApplicationStatus,
    interviewAt: (r.interview_at as string | null) ?? null,
    interviewLocation: (r.interview_location as string | null) ?? null,
    decidedByName: (r.decided_by_name as string | null) ?? null,
    decidedAt: (r.decided_at as string | null) ?? null,
    decisionNote: (r.decision_note as string | null) ?? null,
    createdAt: r.created_at as string,
    statusChangedAt: (r.status_changed_at as string | null) ?? (r.created_at as string),
  }
}

export async function listApplications(status?: ApplicationStatus): Promise<ReviewApplication[]> {
  const { data, error } = await db().rpc('list_applications', { _status: status ?? null })
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map(mapReview)
}

export async function getApplication(id: string): Promise<ReviewApplication | null> {
  const { data, error } = await db().rpc('list_applications', { _id: id })
  if (error) throw dbError(error)
  const rows = (data ?? []) as Record<string, unknown>[]
  return rows.length ? mapReview(rows[0]) : null
}

export async function listNotes(applicationId: string): Promise<ApplicationNote[]> {
  const { data, error } = await db().from('application_notes').select('id, author_id, body, created_at').eq('application_id', applicationId).order('created_at')
  if (error) throw dbError(error)
  return (data ?? []).map((n) => ({ id: n.id, authorId: n.author_id, body: n.body, createdAt: n.created_at }))
}

export async function listEvents(applicationId: string): Promise<ApplicationEvent[]> {
  const { data, error } = await db().from('application_events').select('id, from_status, to_status, note, created_at').eq('application_id', applicationId).order('created_at')
  if (error) throw dbError(error)
  return (data ?? []).map((e) => ({ id: e.id, fromStatus: e.from_status, toStatus: e.to_status, note: e.note, createdAt: e.created_at }))
}

export async function addNote(applicationId: string, body: string): Promise<void> {
  const { error } = await db().rpc('add_application_note', { _application: applicationId, _body: body })
  if (error) throw dbError(error)
}

export async function scheduleInterview(applicationId: string, at: Date, location: string): Promise<void> {
  const { error } = await db().rpc('schedule_interview', { _application: applicationId, _at: at.toISOString(), _location: location || null })
  if (error) throw dbError(error)
}

/**
 * Accept or reject an application. Rejecting also needs an internal note (`internalNote`): it is
 * stored with the application's staff-only notes and the student never sees it. `note` is the
 * separate message to the student and stays optional.
 */
export async function decideApplication(applicationId: string, accept: boolean, note: string, internalNote = ''): Promise<void> {
  const { error } = await db().rpc('decide_application', {
    _application: applicationId,
    _accept: accept,
    _note: note || null,
    _internal_note: internalNote.trim() || null,
  })
  if (error) throw dbError(error)
}

export async function setApplicationWaiting(applicationId: string, note: string): Promise<void> {
  const { error } = await db().rpc('set_application_waiting', { _application: applicationId, _note: note || null })
  if (error) throw dbError(error)
}

export async function setApplicationPending(applicationId: string): Promise<void> {
  const { error } = await db().rpc('set_application_pending', { _application: applicationId })
  if (error) throw dbError(error)
}

export async function pendingApplicationCount(): Promise<number> {
  const { count, error } = await db().from('track_applications').select('id', { count: 'exact', head: true }).in('status', ['pending', 'interview_scheduled', 'waiting'])
  if (error) throw dbError(error)
  return count ?? 0
}

/** An application imported from the old Google Form whose owner has not signed up yet (reviewers only; checked in the database). */
export interface LegacyApplication {
  id: string
  trackTitle: string
  fullName: string
  phone: string
  university: string | null
  academicYear: string | null
  statement: string
  experience: string | null
  hasPriorActivity: boolean | null
  priorActivityDetails: string | null
  comments: string | null
  submittedAt: string
}

export async function listLegacyApplications(): Promise<LegacyApplication[]> {
  const { data, error } = await db().rpc('list_legacy_applications', {})
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    trackTitle: r.track_title as string,
    fullName: r.full_name as string,
    phone: r.phone as string,
    university: (r.university as string | null) ?? null,
    academicYear: (r.academic_year as string | null) ?? null,
    statement: r.statement as string,
    experience: (r.experience as string | null) ?? null,
    hasPriorActivity: (r.has_prior_activity as boolean | null) ?? null,
    priorActivityDetails: (r.prior_activity_details as string | null) ?? null,
    comments: (r.comments as string | null) ?? null,
    submittedAt: r.submitted_at as string,
  }))
}
