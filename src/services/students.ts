import { db, dbError } from './db'
import type { AttendanceStatus } from './attendance'

export interface StudentAttendanceRow {
  sessionId: string
  sessionNumber: number | null
  title: string
  startsAt: string
  status: AttendanceStatus | null
  note: string | null
}

export interface StudentAssignmentRow {
  assignmentId: string
  title: string
  dueAt: string | null
  maxScore: number
  submittedAt: string | null
  version: number | null
  isLate: boolean | null
  evaluationStatus: string | null
  score: number | null
}

export interface InstructorStudent {
  id: string
  fullName: string
  username: string | null
  phone: string | null
  university: string | null
  department: string | null
  academicYear: string | null
  createdAt: string
  trackId: string | null
  trackTitle: string | null
  enrollmentStatus: string | null
  points: number | null
  attendance: StudentAttendanceRow[]
  assignments: StudentAssignmentRow[]
}

/** One student as seen by their instructor (or an admin): profile, attendance, submissions and points of the shared track. */
export async function getInstructorStudent(studentId: string): Promise<InstructorStudent | null> {
  const { data, error } = await db().rpc('instructor_get_student', { _student: studentId })
  if (error) throw dbError(error)
  if (!data) return null
  const r = data as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const s = (v: unknown) => (v as string | null) ?? null
  return {
    id: r.id,
    fullName: r.full_name ?? '',
    username: s(r.username),
    phone: s(r.phone),
    university: s(r.university),
    department: s(r.department),
    academicYear: s(r.academic_year),
    createdAt: r.created_at,
    trackId: s(r.track_id),
    trackTitle: s(r.track_title),
    enrollmentStatus: s(r.enrollment_status),
    points: r.points ?? null,
    attendance: ((r.attendance ?? []) as Record<string, any>[]).map((a) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      sessionId: a.session_id, sessionNumber: a.session_number ?? null, title: a.title ?? '', startsAt: a.starts_at,
      status: (a.status as AttendanceStatus | null) ?? null, note: s(a.note),
    })),
    assignments: ((r.assignments ?? []) as Record<string, any>[]).map((a) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      assignmentId: a.assignment_id, title: a.title ?? '', dueAt: s(a.due_at), maxScore: Number(a.max_score ?? 0),
      submittedAt: s(a.submitted_at), version: a.version ?? null, isLate: a.is_late ?? null,
      evaluationStatus: s(a.evaluation_status), score: a.score === null || a.score === undefined ? null : Number(a.score),
    })),
  }
}
