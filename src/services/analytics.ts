import { buildWorkbook, sheetDate, type ReportSheet } from '@/utils/xlsx'
import { STATUS_LABEL, type ApplicationStatus } from './applications'
import { db, dbError } from './db'

export interface AppCounts { total: number; pending: number; interview_scheduled: number; waiting: number; accepted: number; rejected: number }
export interface AttendanceCounts { marked: number; present: number; late: number; absent: number; excused: number; rate: number | null }

export interface AdminOverview {
  students: number
  instructors: number
  active_tracks: number
  total_tracks: number
  applications: AppCounts
  active_enrollments: number
  enrolled_students: number
  attendance: AttendanceCounts
  assignments: { published: number; total: number }
  submissions: { total: number; evaluated: number; late: number }
  points_total: number
  activity_7d: { applications: number; enrollments: number; submissions: number; attendance: number }
  email: { pending: number; sent: number; failed: number }
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const { data, error } = await db().rpc('admin_overview')
  if (error) throw dbError(error)
  return data as AdminOverview
}

export interface TrendPoint { day: string; applied: number; accepted: number; rejected: number }

export async function getApplicationTrend(trackId: string | null, days = 30): Promise<TrendPoint[]> {
  const { data, error } = await db().rpc('application_trend', { _track: trackId, _days: days })
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({ day: r.day as string, applied: Number(r.applied), accepted: Number(r.accepted), rejected: Number(r.rejected) }))
}

export interface DistributionRow { trackId: string; title: string; status: string; active: number; completed: number; dropped: number; applications: number }

export async function getEnrollmentDistribution(): Promise<DistributionRow[]> {
  const { data, error } = await db().rpc('admin_enrollment_distribution')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    trackId: r.track_id as string, title: r.title as string, status: r.status as string,
    active: Number(r.active), completed: Number(r.completed), dropped: Number(r.dropped), applications: Number(r.applications),
  }))
}

export interface ActivityRow { id: string; action: string; tableName: string; actorName: string | null; createdAt: string; totalCount: number }

export async function getActivity(limit: number, offset: number): Promise<ActivityRow[]> {
  const { data, error } = await db().rpc('admin_activity', { _limit: limit, _offset: offset })
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string, action: r.action as string, tableName: r.table_name as string,
    actorName: (r.actor_name as string | null) ?? null, createdAt: r.created_at as string, totalCount: Number(r.total_count),
  }))
}

export interface TrackSummary {
  trackId: string
  title: string
  status: string
  applicants: number
  pending: number
  accepted: number
  rejected: number
  activeStudents: number
  sessions: number
  attendanceRate: number | null
  publishedAssignments: number
  expectedSubmissions: number
  submissions: number
  evaluated: number
  completionRate: number | null
  pointsTotal: number
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

export async function listTrackSummaries(): Promise<TrackSummary[]> {
  const { data, error } = await db().rpc('track_analytics_list')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    trackId: r.track_id as string, title: r.title as string, status: r.status as string,
    applicants: Number(r.applicants), pending: Number(r.pending), accepted: Number(r.accepted), rejected: Number(r.rejected),
    activeStudents: Number(r.active_students), sessions: Number(r.sessions), attendanceRate: num(r.attendance_rate),
    publishedAssignments: Number(r.published_assignments), expectedSubmissions: Number(r.expected_submissions),
    submissions: Number(r.submissions), evaluated: Number(r.evaluated), completionRate: num(r.completion_rate), pointsTotal: Number(r.points_total),
  }))
}

export interface TrackAnalytics {
  track: { id: string; title: string; status: string }
  applicants: AppCounts
  enrollments: { active: number; completed: number; dropped: number; accepted_students: number }
  sessions: { count: number; held: number }
  attendance: AttendanceCounts
  session_attendance: { id: string; number: number; title: string; starts_at: string | null; marked: number; present: number; late: number; absent: number; excused: number }[]
  assignments: { id: string; title: string; status: string; due_at: string | null; expected: number; submitted: number; evaluated: number; late: number }[]
  completion: { published_assignments: number; expected: number; submitted: number; evaluated: number; pending_evaluation: number; rate: number | null; evaluation_rate: number | null }
  points_total: number
}

export async function getTrackAnalytics(trackId: string): Promise<TrackAnalytics> {
  const { data, error } = await db().rpc('track_analytics', { _track: trackId })
  if (error) throw dbError(error)
  return data as TrackAnalytics
}

// ---- Reports (Excel) ---------------------------------------------------------------------------------

export type ReportKind = 'applications' | 'attendance' | 'submissions' | 'students'

interface ReportDef {
  rpc: string
  allRpc: string
  /** The workbook sheet name. */
  sheet: string
  headers: string[]
  row: (r: Record<string, unknown>) => unknown[]
  /** Columns that must stay text even when the value looks like a number, such as a phone number. */
  textHeaders: string[]
  /** Columns that hold timestamps; they are written as real Excel dates. */
  dateHeaders: string[]
}

/** `allRpc` is the same report for every track, admin only, returning the same columns plus `track_title`. */
const REPORTS: Record<ReportKind, ReportDef> = {
  applications: {
    rpc: 'report_applications',
    allRpc: 'report_all_applications',
    sheet: 'Applications',
    headers: ['Student', 'Phone', 'Status', 'Applied at', 'Interview at'],
    row: (r) => [r.student_name, r.phone, r.status, r.applied_at, r.interview_at],
    textHeaders: ['Phone'],
    dateHeaders: ['Applied at', 'Interview at'],
  },
  attendance: {
    rpc: 'report_attendance',
    allRpc: 'report_all_attendance',
    sheet: 'Attendance',
    headers: ['Session number', 'Session', 'Session date', 'Student', 'Phone', 'Status', 'Note', 'Marked at'],
    row: (r) => [r.session_number, r.session_title, r.session_date, r.student_name, r.phone, r.status, r.note, r.marked_at],
    textHeaders: ['Phone'],
    dateHeaders: ['Session date', 'Marked at'],
  },
  submissions: {
    rpc: 'report_submissions',
    allRpc: 'report_all_submissions',
    sheet: 'Submissions',
    headers: ['Assignment', 'Student', 'Phone', 'Submitted at', 'Late', 'Evaluation', 'Score', 'Max score'],
    row: (r) => [r.assignment_title, r.student_name, r.phone, r.submitted_at, r.is_late ? 'yes' : 'no', r.evaluation_status, r.score, r.max_score],
    textHeaders: ['Phone'],
    dateHeaders: ['Submitted at'],
  },
  students: {
    rpc: 'report_students',
    allRpc: 'report_all_students',
    sheet: 'Students',
    headers: ['Student', 'Phone', 'Enrollment', 'Points', 'Present', 'Late', 'Absent', 'Excused', 'Attendance rate %'],
    row: (r) => [r.student_name, r.phone, r.enrollment, r.points, r.present, r.late, r.absent, r.excused, r.attendance_rate],
    textHeaders: ['Phone'],
    dateHeaders: [],
  },
}

export const REPORT_LABELS: Record<ReportKind, string> = {
  applications: 'Applications',
  attendance: 'Attendance',
  submissions: 'Submissions and grades',
  students: 'Students and points',
}

const PAGE = 500
const MAX_ROWS = 50000

/**
 * Collects one report one page at a time (never the whole table in a single request).
 * `trackId === null` means every track: admin only, and the sheet starts with a Track column.
 */
async function collectReport(kind: ReportKind, trackId: string | null): Promise<{ headers: string[]; rows: unknown[][] }> {
  const def = REPORTS[kind]
  const out: unknown[][] = []
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = trackId
      ? await db().rpc(def.rpc, { _track: trackId, _limit: PAGE, _offset: offset })
      : await db().rpc(def.allRpc, { _limit: PAGE, _offset: offset })
    if (error) throw dbError(error)
    const rows = (data ?? []) as Record<string, unknown>[]
    for (const r of rows) out.push(trackId ? def.row(r) : [r.track_title, ...def.row(r)])
    const total = rows.length ? Number(rows[0].total_count) : 0
    if (rows.length < PAGE || out.length >= total) break
  }
  return { headers: trackId ? def.headers : ['Track', ...def.headers], rows: out }
}

/** 1-based column numbers for the named headers, skipping any the sheet does not have. */
function columnIndexes(headers: string[], names: string[]): number[] {
  return names.map((n) => headers.indexOf(n) + 1).filter((i) => i > 0)
}

/** One report as a workbook sheet: same rows as before, with phones kept as text and dates written as dates. */
async function reportSheet(kind: ReportKind, trackId: string | null): Promise<{ sheet: ReportSheet; rows: number }> {
  const def = REPORTS[kind]
  const { headers, rows } = await collectReport(kind, trackId)
  const dateColumns = columnIndexes(headers, def.dateHeaders)
  for (const r of rows) for (const c of dateColumns) r[c - 1] = sheetDate(r[c - 1])
  return {
    sheet: { name: def.sheet, headers, rows, textColumns: columnIndexes(headers, def.textHeaders), dateColumns },
    rows: rows.length,
  }
}

/** Builds one report as an Excel workbook: every report on the page downloads the same way. */
export async function buildReportWorkbook(kind: ReportKind, trackId: string | null): Promise<{ blob: Blob; rows: number }> {
  const { sheet, rows } = await reportSheet(kind, trackId)
  return { blob: await buildWorkbook([sheet]), rows }
}

// ---- Applications report: Excel workbook, second sheet for the old Google Form ------------------------

/** One person who applied through the old Google Form, as the report shows them (reviewers only; checked in the database). */
export interface LegacyReportRow {
  fullName: string
  phone: string
  whatsapp: string | null
  university: string | null
  academicYear: string | null
  trackTitle: string
  submittedAt: string
  signedUp: boolean
  signedUpAt: string | null
  applicationStatus: ApplicationStatus | null
  applicationCreatedAt: string | null
}

const digits = (s: string | null): string => (s ?? '').replace(/\D/g, '')
/** The same last-10-digits rule the database uses (phone_key), so 01062687810 and +20 106 268 7810 match. */
const phoneKey = (s: string | null): string => { const d = digits(s); return d.length >= 10 ? d.slice(-10) : d }

/** Every imported Google Form application the caller may review, one page at a time. */
export async function listLegacyReportRows(trackId: string | null): Promise<LegacyReportRow[]> {
  const out: LegacyReportRow[] = []
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = await db().rpc('report_legacy_applications', { _track: trackId, _limit: PAGE, _offset: offset })
    if (error) throw dbError(error)
    const rows = (data ?? []) as Record<string, unknown>[]
    for (const r of rows) {
      out.push({
        fullName: r.full_name as string,
        phone: r.phone as string,
        whatsapp: (r.whatsapp as string | null) ?? null,
        university: (r.university as string | null) ?? null,
        academicYear: (r.academic_year as string | null) ?? null,
        trackTitle: r.track_title as string,
        submittedAt: r.submitted_at as string,
        signedUp: r.signed_up === true,
        signedUpAt: (r.signed_up_at as string | null) ?? null,
        applicationStatus: (r.application_status as ApplicationStatus | null) ?? null,
        applicationCreatedAt: (r.application_created_at as string | null) ?? null,
      })
    }
    const total = rows.length ? Number(rows[0].total_count) : 0
    if (rows.length < PAGE || out.length >= total) break
  }
  return out
}

/**
 * The Google Form sheet: who they are and which track they picked first, then what the platform knows about
 * them since: their profile details, whether the account was claimed, and where the application stands.
 */
export const LEGACY_SHEET_HEADERS = [
  'Name', 'Phone', 'Track', 'WhatsApp (if different)', 'University', 'Academic year',
  'Form submitted', 'Signed up', 'Signed up on', 'Application status', 'Application submitted',
]

export function legacySheetRows(rows: LegacyReportRow[]): unknown[][] {
  return rows.map((r) => [
    r.fullName,
    r.phone,
    r.trackTitle,
    // Only shown when it is a different number: the form asked for it separately from the phone.
    r.whatsapp && phoneKey(r.whatsapp) !== phoneKey(r.phone) ? r.whatsapp : null,
    r.university,
    r.academicYear,
    sheetDate(r.submittedAt),
    r.signedUp ? 'Yes' : 'No',
    sheetDate(r.signedUpAt),
    r.applicationStatus ? STATUS_LABEL[r.applicationStatus] ?? r.applicationStatus : null,
    sheetDate(r.applicationCreatedAt),
  ])
}

/**
 * The Applications report as an Excel workbook: the sheet it has always been, plus a second sheet listing
 * everyone who came in through the old Google Form. Same rows and permissions as before; the database decides
 * which tracks the caller may see.
 */
export async function buildApplicationsWorkbook(trackId: string | null): Promise<{ blob: Blob; rows: number; legacyRows: number }> {
  const main = await reportSheet('applications', trackId)
  const legacy = await listLegacyReportRows(trackId)
  const sheets: ReportSheet[] = [
    main.sheet,
    {
      name: 'Google Form respondents',
      headers: LEGACY_SHEET_HEADERS,
      rows: legacySheetRows(legacy),
      textColumns: [2, 4],
      dateColumns: [7, 9, 11],
    },
  ]
  const blob = await buildWorkbook(sheets)
  return { blob, rows: main.rows, legacyRows: legacy.length }
}

export const TRACK_SUMMARY_HEADERS = ['Track', 'Status', 'Applicants', 'Open applications', 'Accepted', 'Rejected', 'Active students', 'Sessions', 'Attendance rate %', 'Published assignments', 'Expected submissions', 'Submissions', 'Evaluated', 'Completion %', 'Points']

/** The admin dashboard's tracks table as sheet rows, the same columns the table shows. */
export function trackSummaryRows(rows: TrackSummary[]): unknown[][] {
  return rows.map((t) => [t.title, t.status, t.applicants, t.pending, t.accepted, t.rejected, t.activeStudents, t.sessions, t.attendanceRate, t.publishedAssignments, t.expectedSubmissions, t.submissions, t.evaluated, t.completionRate, t.pointsTotal])
}

// ---- Notifications ----------------------------------------------------------------------------------

export interface EmailDelivery {
  id: string; kind: string; recipientName: string | null; toEmail: string; subject: string; status: string
  attempts: number; lastError: string | null; createdAt: string; sentAt: string | null; totalCount: number
}

export interface EmailSummary {
  pending: number; sent: number; failed: number; total: number
  /** Account emails the auth server sent (see AuthEmail), counted separately from the outbox. */
  authConfirmationSent: number; authWaiting: number; authConfirmed: number; authResetSent: number
}

export async function getEmailSummary(): Promise<EmailSummary> {
  const { data, error } = await db().rpc('admin_email_summary')
  if (error) throw dbError(error)
  return data as EmailSummary
}

export async function listEmailDeliveries(status: string | null, limit: number, offset: number, sort?: { key: string; direction: 'asc' | 'desc' } | null): Promise<EmailDelivery[]> {
  const { data, error } = await db().rpc('admin_email_deliveries', { _status: status, _limit: limit, _offset: offset, _sort: sort?.key ?? null, _dir: sort?.direction ?? 'asc' })
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string, kind: r.kind as string, recipientName: (r.recipient_name as string | null) ?? null, toEmail: r.to_email as string,
    subject: r.subject as string, status: r.status as string, attempts: Number(r.attempts), lastError: (r.last_error as string | null) ?? null,
    createdAt: r.created_at as string, sentAt: (r.sent_at as string | null) ?? null, totalCount: Number(r.total_count),
  }))
}

export async function retryEmail(id: string): Promise<void> {
  const { error } = await db().rpc('admin_retry_email', { _id: id })
  if (error) throw dbError(error)
}

/** Confirmation, password-reset and email-change emails: sent by Supabase Auth, read from its own send times. */
export interface AuthEmail {
  id: string; kind: string; recipientName: string | null; email: string; status: string; sentAt: string; totalCount: number
}

export async function listAuthEmails(kind: string | null, limit: number, offset: number, sort?: { key: string; direction: 'asc' | 'desc' } | null): Promise<AuthEmail[]> {
  const { data, error } = await db().rpc('admin_auth_emails', { _kind: kind, _limit: limit, _offset: offset, _sort: sort?.key ?? null, _dir: sort?.direction ?? 'asc' })
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.row_key as string, kind: r.kind as string, recipientName: (r.recipient_name as string | null) ?? null,
    email: r.email as string, status: r.status as string, sentAt: r.sent_at as string, totalCount: Number(r.total_count),
  }))
}

export interface ApplicationBreakdownRow {
  trackId: string
  title: string
  category: string | null
  trackStatus: string
  pending: number
  interviewScheduled: number
  waiting: number
  accepted: number
  rejected: number
  total: number
  importedUnclaimed: number
}

export async function getApplicationBreakdown(): Promise<ApplicationBreakdownRow[]> {
  const { data, error } = await db().rpc('admin_application_breakdown')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    trackId: r.track_id as string, title: r.title as string, category: (r.category as string | null) ?? null, trackStatus: r.track_status as string,
    pending: Number(r.pending), interviewScheduled: Number(r.interview_scheduled), waiting: Number(r.waiting),
    accepted: Number(r.accepted), rejected: Number(r.rejected), total: Number(r.total), importedUnclaimed: Number(r.imported_unclaimed),
  }))
}

export interface BreakdownTotals { total: number; pending: number; interviewScheduled: number; waiting: number; accepted: number; rejected: number; importedUnclaimed: number }

export const emptyTotals = (): BreakdownTotals => ({ total: 0, pending: 0, interviewScheduled: 0, waiting: 0, accepted: 0, rejected: 0, importedUnclaimed: 0 })

export function sumBreakdown(rows: ApplicationBreakdownRow[]): BreakdownTotals {
  return rows.reduce((a, r) => ({
    total: a.total + r.total, pending: a.pending + r.pending, interviewScheduled: a.interviewScheduled + r.interviewScheduled, waiting: a.waiting + r.waiting,
    accepted: a.accepted + r.accepted, rejected: a.rejected + r.rejected, importedUnclaimed: a.importedUnclaimed + r.importedUnclaimed,
  }), emptyTotals())
}

/** Committee (category) groups in display order; tracks without a category go last as "No committee". */
export function groupByCommittee(rows: ApplicationBreakdownRow[]): { committee: string; rows: ApplicationBreakdownRow[]; totals: BreakdownTotals }[] {
  const map = new Map<string, ApplicationBreakdownRow[]>()
  for (const r of rows) {
    const k = r.category ?? 'No committee'
    map.set(k, [...(map.get(k) ?? []), r])
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === 'No committee' ? 1 : b === 'No committee' ? -1 : a.localeCompare(b)))
    .map(([committee, rs]) => ({ committee, rows: rs, totals: sumBreakdown(rs) }))
}

export interface UserAnalytics {
  total: number; active: number; inactive: number; emailConfirmed: number; profileCompleted: number
  byRole: { student: number; instructor: number; admin: number }
  signups: { day: string; signups: number }[]
  perTrack: { trackId: string; title: string; category: string | null; students: number; instructors: number }[]
}

export async function getUserAnalytics(days = 30): Promise<UserAnalytics> {
  const { data, error } = await db().rpc('admin_user_analytics', { _days: days })
  if (error) throw dbError(error)
  const r = data as Record<string, any>
  return {
    total: Number(r.total), active: Number(r.active), inactive: Number(r.inactive), emailConfirmed: Number(r.email_confirmed), profileCompleted: Number(r.profile_completed),
    byRole: { student: Number(r.by_role.student), instructor: Number(r.by_role.instructor), admin: Number(r.by_role.admin) },
    signups: ((r.signups ?? []) as Record<string, unknown>[]).map((s) => ({ day: s.day as string, signups: Number(s.signups) })),
    perTrack: ((r.per_track ?? []) as Record<string, unknown>[]).map((t) => ({ trackId: t.track_id as string, title: t.title as string, category: (t.category as string | null) ?? null, students: Number(t.students), instructors: Number(t.instructors) })),
  }
}
