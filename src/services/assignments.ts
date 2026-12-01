import { db, dbError } from './db'
import {
  attachmentPath, submissionPath, validateAssignmentFile, isHttpsLink,
  type AssignmentStatus, type SubmissionType,
} from '@/utils/assignments'

const BUCKET = 'assignment-files'
type Row = Record<string, unknown>

export interface Assignment {
  id: string
  trackId: string
  trackTitle: string
  sessionId: string | null
  title: string
  description: string
  instructions: string
  startsAt: string | null
  dueAt: string | null
  maxScore: number
  maxPoints: number
  allowLate: boolean
  allowResubmission: boolean
  submissionTypes: SubmissionType[]
  allowedExtensions: string[]
  status: AssignmentStatus
  createdAt: string
  updatedAt: string
}

const mapAssignment = (r: Row): Assignment => {
  const t = r.tracks as { title: string } | { title: string }[] | null
  const track = Array.isArray(t) ? t[0] : t
  return {
    id: r.id as string, trackId: r.track_id as string, trackTitle: track?.title ?? '', sessionId: (r.session_id as string | null) ?? null,
    title: r.title as string, description: (r.description as string) ?? '', instructions: (r.instructions as string) ?? '',
    startsAt: (r.starts_at as string | null) ?? null, dueAt: (r.due_at as string | null) ?? null,
    maxScore: Number(r.max_score), maxPoints: Number(r.max_points), allowLate: r.allow_late as boolean,
    allowResubmission: r.allow_resubmission as boolean, submissionTypes: r.submission_types as SubmissionType[],
    allowedExtensions: r.allowed_extensions as string[], status: r.status as AssignmentStatus,
    createdAt: r.created_at as string, updatedAt: r.updated_at as string,
  }
}
const SELECT = '*, tracks(title)'

export async function getAssignment(id: string): Promise<Assignment | null> {
  const { data, error } = await db().from('assignments').select(SELECT).eq('id', id).maybeSingle()
  if (error) throw dbError(error)
  return data ? mapAssignment(data) : null
}

/** Assignments of one track (staff see every status, students only what RLS allows). */
export async function listAssignments(trackId: string): Promise<Assignment[]> {
  const { data, error } = await db().from('assignments').select(SELECT).eq('track_id', trackId).order('created_at', { ascending: false })
  if (error) throw dbError(error)
  return (data ?? []).map(mapAssignment)
}

// ---- instructor / admin ---------------------------------------------------------------------------------------
export interface AssignmentInput {
  title: string
  description: string
  instructions: string
  sessionId: string | null
  startsAt: string | null
  dueAt: string | null
  maxScore: number
  maxPoints: number
  allowLate: boolean
  allowResubmission: boolean
  submissionTypes: SubmissionType[]
  allowedExtensions: string[]
}

function toRow(i: AssignmentInput): Row {
  return {
    title: i.title.trim(), description: i.description.trim() || null, instructions: i.instructions.trim() || null,
    session_id: i.sessionId, starts_at: i.startsAt, due_at: i.dueAt, max_score: i.maxScore, max_points: i.maxPoints,
    allow_late: i.allowLate, allow_resubmission: i.allowResubmission, submission_types: i.submissionTypes, allowed_extensions: i.allowedExtensions,
  }
}

export async function createAssignment(trackId: string, input: AssignmentInput): Promise<string> {
  const { data, error } = await db().from('assignments').insert({ ...toRow(input), track_id: trackId, status: 'draft' }).select('id').single()
  if (error) throw dbError(error)
  return data.id as string
}

export async function updateAssignment(id: string, input: AssignmentInput): Promise<void> {
  const { error } = await db().from('assignments').update(toRow(input)).eq('id', id)
  if (error) throw dbError(error)
}

export async function setAssignmentStatus(id: string, status: AssignmentStatus): Promise<void> {
  const { error } = await db().from('assignments').update({ status }).eq('id', id)
  if (error) throw dbError(error)
}

/** Only drafts can be deleted. Their attachment files are removed afterwards. */
export async function deleteAssignment(id: string): Promise<void> {
  const files = await listAttachments(id)
  const { error } = await db().from('assignments').delete().eq('id', id)
  if (error) throw dbError(error)
  if (files.length > 0) await db().storage.from(BUCKET).remove(files.map((f) => f.storagePath))
}

export interface Attachment { id: string; fileName: string; storagePath: string; sizeBytes: number | null }

export async function listAttachments(assignmentId: string): Promise<Attachment[]> {
  const { data, error } = await db().from('assignment_attachments').select('id, file_name, storage_path, size_bytes').eq('assignment_id', assignmentId).order('created_at')
  if (error) throw dbError(error)
  return (data ?? []).map((a) => ({ id: a.id, fileName: a.file_name, storagePath: a.storage_path, sizeBytes: a.size_bytes ?? null }))
}

export async function addAttachment(a: Pick<Assignment, 'id' | 'trackId'>, file: File): Promise<void> {
  const check = validateAssignmentFile(file)
  if (!check.ok) throw new Error(check.error)
  const path = attachmentPath(a.trackId, a.id, file.name, crypto.randomUUID())
  const up = await db().storage.from(BUCKET).upload(path, file, { contentType: check.mime, upsert: false })
  if (up.error) throw new Error(`Upload failed: ${up.error.message}`)
  const { error } = await db().from('assignment_attachments').insert({
    assignment_id: a.id, file_name: file.name.slice(0, 255), storage_path: path, mime_type: check.mime, size_bytes: file.size,
  })
  if (error) {
    await db().storage.from(BUCKET).remove([path])
    throw dbError(error)
  }
}

export async function removeAttachment(att: Attachment): Promise<void> {
  const { error } = await db().from('assignment_attachments').delete().eq('id', att.id)
  if (error) throw dbError(error)
  await db().storage.from(BUCKET).remove([att.storagePath])
}

/** A 60-second signed link for a private file (never a public URL). */
export async function getFileUrl(path: string, downloadName?: string): Promise<string> {
  const { data, error } = await db().storage.from(BUCKET).createSignedUrl(path, 60, downloadName ? { download: downloadName } : undefined)
  if (error || !data) throw new Error('The file is not available. It may have been removed.')
  return data.signedUrl
}

// ---- submissions (instructor / admin view) ----------------------------------------------------------------------
export type EvaluationStatus = 'submitted' | 'evaluated'

export interface SubmissionFile { id: string; fileName: string; storagePath: string; sizeBytes: number | null; version: number }
export interface Submission {
  id: string
  assignmentId: string
  studentId: string
  studentName: string
  body: string
  linkUrl: string | null
  version: number
  isLate: boolean
  submittedAt: string
  evaluationStatus: EvaluationStatus
  evaluatedAt: string | null
  score: number | null
  files: SubmissionFile[]
  feedback: { id: string; body: string; createdAt: string }[]
}

export async function listSubmissions(assignmentId: string): Promise<Submission[]> {
  const { data, error } = await db().from('submissions')
    .select('*, student:profiles!submissions_student_id_fkey(username, full_name), submission_files(id, file_name, storage_path, size_bytes, version), grades(score), submission_feedback(id, body, created_at)')
    .eq('assignment_id', assignmentId).order('submitted_at', { ascending: false })
  if (error) throw dbError(error)
  return (data ?? []).map((r: Row) => {
    const st = r.student as { username: string | null; full_name: string } | { username: string | null; full_name: string }[] | null
    const student = Array.isArray(st) ? st[0] : st
    const g = r.grades as { score: number } | { score: number }[] | null
    const grade = Array.isArray(g) ? g[0] : g
    const version = r.version as number
    return {
      id: r.id as string, assignmentId: r.assignment_id as string, studentId: r.student_id as string, studentName: student?.username || student?.full_name || 'Student',
      body: (r.body as string) ?? '', linkUrl: (r.link_url as string | null) ?? null, version, isLate: r.is_late as boolean,
      submittedAt: r.submitted_at as string, evaluationStatus: r.evaluation_status as EvaluationStatus, evaluatedAt: (r.evaluated_at as string | null) ?? null,
      score: grade ? Number(grade.score) : null,
      files: ((r.submission_files as Row[]) ?? []).filter((f) => f.version === version).map((f) => ({ id: f.id as string, fileName: f.file_name as string, storagePath: f.storage_path as string, sizeBytes: (f.size_bytes as number | null) ?? null, version: f.version as number })),
      feedback: ((r.submission_feedback as Row[]) ?? []).map((f) => ({ id: f.id as string, body: f.body as string, createdAt: f.created_at as string })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }
  })
}

export interface GradeChange { revision: number; score: number; previousScore: number | null; feedback: string | null; gradedAt: string; pointsDelta: number }

export async function listGradeHistory(submissionId: string): Promise<GradeChange[]> {
  const { data, error } = await db().from('grade_history').select('revision, score, previous_score, feedback, graded_at, points_delta').eq('submission_id', submissionId).order('revision', { ascending: false })
  if (error) throw dbError(error)
  return (data ?? []).map((h) => ({ revision: h.revision, score: Number(h.score), previousScore: h.previous_score === null ? null : Number(h.previous_score), feedback: h.feedback ?? null, gradedAt: h.graded_at, pointsDelta: h.points_delta }))
}

export async function evaluateSubmission(submissionId: string, score: number, feedback: string): Promise<{ changed: boolean; pointsDelta: number }> {
  const { data, error } = await db().rpc('evaluate_submission', { _submission: submissionId, _score: score, _feedback: feedback.trim() || null })
  if (error) throw dbError(error)
  const d = data as { changed: boolean; points_delta: number }
  return { changed: d.changed, pointsDelta: d.points_delta }
}

// ---- student ----------------------------------------------------------------------------------------------------
export interface MySubmission {
  id: string
  assignmentId: string
  body: string
  linkUrl: string | null
  version: number
  isLate: boolean
  submittedAt: string
  evaluated: boolean
  score: number | null
  files: SubmissionFile[]
  feedback: { id: string; body: string; createdAt: string }[]
}

const MY_SUB_SELECT = '*, submission_files(id, file_name, storage_path, size_bytes, version), grades(score), submission_feedback(id, body, created_at)'
function mapMine(r: Row): MySubmission {
  const g = r.grades as { score: number } | { score: number }[] | null
  const grade = Array.isArray(g) ? g[0] : g
  const version = r.version as number
  return {
    id: r.id as string, assignmentId: r.assignment_id as string, body: (r.body as string) ?? '', linkUrl: (r.link_url as string | null) ?? null, version,
    isLate: r.is_late as boolean, submittedAt: r.submitted_at as string, evaluated: r.evaluation_status === 'evaluated', score: grade ? Number(grade.score) : null,
    files: ((r.submission_files as Row[]) ?? []).filter((f) => f.version === version).map((f) => ({ id: f.id as string, fileName: f.file_name as string, storagePath: f.storage_path as string, sizeBytes: (f.size_bytes as number | null) ?? null, version: f.version as number })),
    feedback: ((r.submission_feedback as Row[]) ?? []).map((f) => ({ id: f.id as string, body: f.body as string, createdAt: f.created_at as string })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }
}

/** Every assignment the student can see (their active tracks) with their own submission, if any. */
export async function listMyAssignments(): Promise<{ assignment: Assignment; submission: MySubmission | null }[]> {
  const [a, s] = await Promise.all([
    db().from('assignments').select(SELECT).eq('is_published', true).order('due_at', { nullsFirst: false }),
    db().from('submissions').select(MY_SUB_SELECT),
  ])
  if (a.error) throw dbError(a.error)
  if (s.error) throw dbError(s.error)
  const mine = new Map((s.data ?? []).map((r: Row) => [r.assignment_id as string, mapMine(r)]))
  return (a.data ?? []).map((r) => {
    const asg = mapAssignment(r)
    return { assignment: asg, submission: mine.get(asg.id) ?? null }
  })
}

export async function getMySubmission(assignmentId: string): Promise<MySubmission | null> {
  const { data, error } = await db().from('submissions').select(MY_SUB_SELECT).eq('assignment_id', assignmentId).maybeSingle()
  if (error) throw dbError(error)
  return data ? mapMine(data) : null
}

export interface SubmitInput { body: string; link: string; files: File[] }

/** Uploads each file into the student's own folder, then records the submission in one database call.
 *  If recording fails, the uploaded files are removed again so nothing is left behind. */
export async function submitAssignment(a: Assignment, studentId: string, input: SubmitInput): Promise<{ version: number; isLate: boolean }> {
  if (input.link.trim() && !isHttpsLink(input.link)) throw new Error('The link must start with https://')
  for (const f of input.files) {
    const check = validateAssignmentFile(f, a.allowedExtensions)
    if (!check.ok) throw new Error(`${f.name}: ${check.error}`)
  }
  const uploaded: { file_name: string; storage_path: string; mime_type: string; size_bytes: number }[] = []
  try {
    for (const f of input.files) {
      const check = validateAssignmentFile(f, a.allowedExtensions)
      const path = submissionPath(a.trackId, a.id, studentId, f.name, crypto.randomUUID())
      const up = await db().storage.from(BUCKET).upload(path, f, { contentType: check.ok ? check.mime : undefined, upsert: false })
      if (up.error) throw new Error(`Upload of ${f.name} failed: ${up.error.message}`)
      uploaded.push({ file_name: f.name.slice(0, 255), storage_path: path, mime_type: check.ok ? check.mime : '', size_bytes: f.size })
    }
    const { data, error } = await db().rpc('submit_assignment', { _assignment: a.id, _body: input.body.trim() || null, _link: input.link.trim() || null, _files: uploaded })
    if (error) throw dbError(error)
    const d = data as { version: number; is_late: boolean }
    return { version: d.version, isLate: d.is_late }
  } catch (e) {
    if (uploaded.length > 0) await db().storage.from(BUCKET).remove(uploaded.map((u) => u.storage_path))
    throw e
  }
}

/** Submitted / evaluated counts per assignment, for the staff list. */
export async function submissionCounts(assignmentIds: string[]): Promise<Record<string, { total: number; evaluated: number }>> {
  if (assignmentIds.length === 0) return {}
  const { data, error } = await db().from('submissions').select('assignment_id, evaluation_status').in('assignment_id', assignmentIds)
  if (error) throw dbError(error)
  const out: Record<string, { total: number; evaluated: number }> = {}
  for (const r of data ?? []) {
    const c = (out[r.assignment_id as string] ??= { total: 0, evaluated: 0 })
    c.total += 1
    if (r.evaluation_status === 'evaluated') c.evaluated += 1
  }
  return out
}
