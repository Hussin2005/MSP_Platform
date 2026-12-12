import { db, dbError } from './db'

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused'

export const ATTENDANCE_STATUSES: AttendanceStatus[] = ['present', 'late', 'absent', 'excused']

export interface RosterRow {
  studentId: string
  fullName: string
  status: AttendanceStatus | null
  note: string | null
  markedAt: string | null
  markedByName: string | null
  points: number
  /** When the student checked in with a code. Null for a mark the staff set by hand. */
  checkedInAt: string | null
}

export interface AttendanceMark {
  studentId: string
  status: AttendanceStatus
  note: string
}

export interface AttendanceHistoryRow {
  recordId: string
  trackId: string
  trackTitle: string
  sessionId: string
  sessionTitle: string
  sessionNumber: number
  startsAt: string
  status: AttendanceStatus
  note: string | null
  markedAt: string
  markedByName: string | null
  points: number
}

export interface AttendanceSummaryRow {
  trackId: string
  trackTitle: string
  present: number
  late: number
  absent: number
  excused: number
  marked: number
  sessions: number
  attendanceRate: number | null
}

export interface TrackStudentRow {
  studentId: string
  fullName: string
  enrollmentStatus: string
  points: number
  present: number
  late: number
  absent: number
  excused: number
  marked: number
  attendanceRate: number | null
  lastMarkedAt: string | null
}

export interface TrackAttendanceOverview {
  trackId: string
  trackTitle: string
  students: number
  sessions: number
  present: number
  late: number
  absent: number
  excused: number
  marked: number
  attendanceRate: number | null
}

type Row = Record<string, unknown>
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))
const s = (v: unknown) => (v === null || v === undefined ? null : String(v))

/** The roster of one session: every enrolled student with the mark already recorded, if any. */
export async function getAttendanceRoster(sessionId: string): Promise<RosterRow[]> {
  const { data, error } = await db().rpc('attendance_roster', { _session: sessionId })
  if (error) throw dbError(error)
  return ((data ?? []) as Row[]).map((r) => ({
    studentId: r.student_id as string,
    fullName: (r.full_name as string) ?? 'Student',
    status: (r.status as AttendanceStatus | null) ?? null,
    note: s(r.note),
    markedAt: s(r.marked_at),
    markedByName: s(r.marked_by_name),
    points: n(r.points),
    checkedInAt: s(r.checked_in_at),
  }))
}

/**
 * Records (or re-records) attendance. `awardPoints` applies the attendance point rules through the ledger;
 * a status change is compensated there, never paid twice.
 */
export async function saveAttendance(sessionId: string, marks: AttendanceMark[], awardPoints = true): Promise<number> {
  const records = marks.map((m) => ({ student_id: m.studentId, status: m.status, note: m.note.trim() }))
  const { data, error } = await db().rpc('record_attendance', { _session: sessionId, _records: records, _award_points: awardPoints })
  if (error) throw dbError(error)
  return Number(data ?? records.length)
}

export async function getTrackStudents(trackId: string): Promise<TrackStudentRow[]> {
  const { data, error } = await db().rpc('track_students', { _track: trackId })
  if (error) throw dbError(error)
  return ((data ?? []) as Row[]).map((r) => ({
    studentId: r.student_id as string,
    fullName: (r.full_name as string) ?? 'Student',
    enrollmentStatus: (r.enrollment_status as string) ?? 'active',
    points: n(r.points),
    present: n(r.present),
    late: n(r.late),
    absent: n(r.absent),
    excused: n(r.excused),
    marked: n(r.marked),
    attendanceRate: r.attendance_rate === null || r.attendance_rate === undefined ? null : Number(r.attendance_rate),
    lastMarkedAt: s(r.last_marked_at),
  }))
}

export async function getTrackAttendanceOverview(trackId: string): Promise<TrackAttendanceOverview | null> {
  const { data, error } = await db().rpc('track_attendance_overview', { _track: trackId })
  if (error) throw dbError(error)
  const r = ((data ?? []) as Row[])[0]
  if (!r) return null
  return {
    trackId: r.track_id as string,
    trackTitle: (r.track_title as string) ?? '',
    students: n(r.students),
    sessions: n(r.sessions),
    present: n(r.present),
    late: n(r.late),
    absent: n(r.absent),
    excused: n(r.excused),
    marked: n(r.marked),
    attendanceRate: r.attendance_rate === null || r.attendance_rate === undefined ? null : Number(r.attendance_rate),
  }
}

const mapHistory = (r: Row): AttendanceHistoryRow => ({
  recordId: r.record_id as string,
  trackId: r.track_id as string,
  trackTitle: (r.track_title as string) ?? '',
  sessionId: r.session_id as string,
  sessionTitle: (r.session_title as string) ?? '',
  sessionNumber: n(r.session_number),
  startsAt: r.starts_at as string,
  status: r.status as AttendanceStatus,
  note: s(r.note),
  markedAt: r.marked_at as string,
  markedByName: s(r.marked_by_name),
  points: n(r.points),
})

/** Attendance history: the caller's own by default, or one student's for the staff who may read it. */
export async function getAttendanceHistory(studentId?: string, trackId?: string, limit = 100, offset = 0): Promise<AttendanceHistoryRow[]> {
  const { data, error } = await db().rpc('attendance_history', {
    _student: studentId ?? null, _track: trackId ?? null, _limit: limit, _offset: offset,
  })
  if (error) throw dbError(error)
  return ((data ?? []) as Row[]).map(mapHistory)
}

export async function getAttendanceSummary(studentId?: string, trackId?: string): Promise<AttendanceSummaryRow[]> {
  const { data, error } = await db().rpc('attendance_summary', { _student: studentId ?? null, _track: trackId ?? null })
  if (error) throw dbError(error)
  return ((data ?? []) as Row[]).map((r) => ({
    trackId: r.track_id as string,
    trackTitle: (r.track_title as string) ?? '',
    present: n(r.present),
    late: n(r.late),
    absent: n(r.absent),
    excused: n(r.excused),
    marked: n(r.marked),
    sessions: n(r.sessions),
    attendanceRate: r.attendance_rate === null || r.attendance_rate === undefined ? null : Number(r.attendance_rate),
  }))
}
