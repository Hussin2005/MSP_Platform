import { safeFileName } from '@/utils/materials'

/** Rules for assignment files. The database and the private Storage bucket enforce the same limits;
 *  this only gives the user a clear message before anything is uploaded. */
export const MAX_ASSIGNMENT_FILE_BYTES = 25 * 1024 * 1024
export const MAX_SUBMISSION_FILES = 10

export const FILE_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}
export const ALL_EXTENSIONS = Object.keys(FILE_MIME)
export const DEFAULT_EXTENSIONS = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'zip', 'txt', 'png', 'jpg', 'jpeg']

export type SubmissionType = 'file' | 'text' | 'link'
export const SUBMISSION_TYPE_LABEL: Record<SubmissionType, string> = { file: 'Files', text: 'Written answer', link: 'External link' }

export type AssignmentStatus = 'draft' | 'published' | 'closed' | 'archived'
export const ASSIGNMENT_STATUS_LABEL: Record<AssignmentStatus, string> = { draft: 'Draft', published: 'Published', closed: 'Closed', archived: 'Archived' }

export function extensionOf(name: string): string {
  return name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
}

export type FileCheck = { ok: true; mime: string } | { ok: false; error: string }

/** `allowed` is the assignment's own extension list (instructor attachments use every supported extension). */
export function validateAssignmentFile(file: { name: string; size: number }, allowed: string[] = ALL_EXTENSIONS): FileCheck {
  const ext = extensionOf(file.name)
  if (!ext || !FILE_MIME[ext] || !allowed.includes(ext)) {
    return { ok: false, error: `This file type is not allowed here. Allowed: ${allowed.map((e) => '.' + e).join(', ')}.` }
  }
  if (file.size <= 0) return { ok: false, error: 'The file is empty.' }
  if (file.size > MAX_ASSIGNMENT_FILE_BYTES) return { ok: false, error: 'The file is larger than 25 MB.' }
  return { ok: true, mime: FILE_MIME[ext] }
}

export function attachmentPath(trackId: string, assignmentId: string, fileName: string, uid: string): string {
  return `${trackId}/${assignmentId}/instructions/${uid}-${safeFileName(fileName)}`
}
export function submissionPath(trackId: string, assignmentId: string, studentId: string, fileName: string, uid: string): string {
  return `${trackId}/${assignmentId}/submissions/${studentId}/${uid}-${safeFileName(fileName)}`
}

export function isHttpsLink(url: string): boolean {
  try {
    return new URL(url.trim()).protocol === 'https:'
  } catch {
    return false
  }
}

/** What a student sees for one assignment. */
export type StudentState = 'upcoming' | 'open' | 'submitted' | 'evaluated' | 'overdue' | 'closed'
export const STUDENT_STATE_LABEL: Record<StudentState, string> = {
  upcoming: 'Not open yet', open: 'To do', submitted: 'Submitted', evaluated: 'Evaluated', overdue: 'Overdue', closed: 'Closed',
}

export function studentState(
  a: { status: AssignmentStatus; startsAt: string | null; dueAt: string | null; allowLate: boolean },
  sub: { evaluated: boolean } | null,
  now = Date.now(),
): StudentState {
  if (sub) return sub.evaluated ? 'evaluated' : 'submitted'
  if (a.status === 'closed') return 'closed'
  if (a.startsAt && new Date(a.startsAt).getTime() > now) return 'upcoming'
  if (a.dueAt && new Date(a.dueAt).getTime() < now) return a.allowLate ? 'overdue' : 'closed'
  return 'open'
}

/** Whether the student can still send or replace a submission right now (the database makes the final decision). */
export function canSubmitNow(
  a: { status: AssignmentStatus; startsAt: string | null; dueAt: string | null; allowLate: boolean; allowResubmission: boolean },
  sub: { evaluated: boolean } | null,
  now = Date.now(),
): { ok: true } | { ok: false; reason: string } {
  if (a.status !== 'published') return { ok: false, reason: 'This assignment is closed for submissions.' }
  if (a.startsAt && new Date(a.startsAt).getTime() > now) return { ok: false, reason: 'This assignment is not open yet.' }
  if (a.dueAt && new Date(a.dueAt).getTime() < now && !a.allowLate) return { ok: false, reason: 'The deadline has passed.' }
  if (sub?.evaluated) return { ok: false, reason: 'Your submission was evaluated and is locked.' }
  if (sub && !a.allowResubmission) return { ok: false, reason: 'This assignment does not allow replacing a submission.' }
  return { ok: true }
}

/** Points a grade is worth: round(maxPoints * score / maxScore). Mirrors the database function. */
export function pointsForScore(score: number, maxScore: number, maxPoints: number): number {
  if (maxScore <= 0 || maxPoints <= 0) return 0
  return Math.round((maxPoints * score) / maxScore)
}
