import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, DataTable, Pagination, Skeleton, type Column } from '@/components/ui'
import { BarList, SectionCard, StatCard, TrackSummaryTable, TrendBars, pct } from '@/features/analytics/widgets'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useClampPage, usePersistedPage } from '@/hooks/usePersistedState'
import { adminStats } from '@/services/admin'
import { getActivity, getAdminOverview, getApplicationTrend, getEnrollmentDistribution, listTrackSummaries, trackSummaryRows, TRACK_SUMMARY_HEADERS, type ActivityRow } from '@/services/analytics'
import { downloadSheet } from '@/utils/xlsx'

const TABLE_LABELS: Record<string, string> = {
  tracks: 'track', track_applications: 'application', track_enrollments: 'enrollment', track_instructors: 'instructor assignment',
  track_sessions: 'session', attendance_records: 'attendance record', grades: 'grade', student_badges: 'badge award', user_roles: 'user role', point_transactions: 'points entry',
}
const VERBS: Record<string, string> = { INSERT: 'Created', UPDATE: 'Updated', DELETE: 'Deleted' }
const describe = (r: ActivityRow) => `${VERBS[r.action.toUpperCase()] ?? r.action} ${TABLE_LABELS[r.tableName] ?? r.tableName}`

const ACT_PAGE = 10

export function AdminDashboardPage() {
  const o = useAsyncData(getAdminOverview, [])
  const stats = useAsyncData(adminStats, [])
  const trend = useAsyncData(() => getApplicationTrend(null, 30), [])
  const dist = useAsyncData(getEnrollmentDistribution, [])
  const tracks = useAsyncData(listTrackSummaries, [])
  const [page, setPage] = usePersistedPage('admin.dashboard.activityPage')
  const act = useAsyncData(() => getActivity(ACT_PAGE, (page - 1) * ACT_PAGE), [page])
  const activityTotal = act.data?.[0]?.totalCount ?? 0
  const pageSafe = useClampPage(page, setPage, activityTotal, ACT_PAGE, !act.loading)
  const d = o.data
  const failed = o.error ?? trend.error ?? dist.error ?? tracks.error ?? act.error

  const actColumns: Column<ActivityRow>[] = [
    { key: 'what', header: 'Activity', cell: (r) => <span className="font-medium text-fg">{describe(r)}</span> },
    { key: 'who', header: 'By', cell: (r) => r.actorName ?? 'System' },
    { key: 'when', header: 'When', cell: (r) => new Date(r.createdAt).toLocaleString() },
  ]

  return (
    <>
      <PageHeader title="Admin dashboard" description="Platform statistics, applications and activity." />
      {failed && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{failed}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Registered students" value={d?.students} to="/admin/users" testId="ov-students" />
        <StatCard label="Instructors" value={d?.instructors} to="/admin/users" hint={stats.data ? `${stats.data.pendingInvites} invites pending` : undefined} testId="ov-instructors" />
        <StatCard label="Active tracks" value={d?.active_tracks} to="/admin/tracks" hint={d ? `${d.total_tracks} in total` : undefined} testId="ov-active-tracks" />
        <StatCard label="Active enrollments" value={d?.active_enrollments} hint={d ? `${d.enrolled_students} students` : undefined} testId="ov-enrollments" />
        <StatCard label="Applications" value={d?.applications.total} to="/admin/applications" testId="ov-applications" />
        <StatCard label="Pending applications" value={d ? d.applications.pending + d.applications.interview_scheduled + d.applications.waiting : undefined} hint="Pending, interview or waiting scheduled" to="/admin/applications" testId="ov-pending" />
        <StatCard label="Accepted" value={d?.applications.accepted} testId="ov-accepted" />
        <StatCard label="Rejected" value={d?.applications.rejected} testId="ov-rejected" />
        <StatCard label="Attendance rate" value={d ? pct(d.attendance.rate) : undefined} hint={d ? `${d.attendance.marked} marked` : undefined} testId="ov-attendance" />
        <StatCard label="Submissions" value={d?.submissions.total} hint={d ? `${d.submissions.evaluated} evaluated, ${d.submissions.late} late` : undefined} testId="ov-submissions" />
        <StatCard label="Published assignments" value={d?.assignments.published} />
        <StatCard label="Emails" value={d ? d.email.sent : undefined} hint={d ? `${d.email.pending} queued, ${d.email.failed} failed` : undefined} to="/admin/emails" testId="ov-emails" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="Application trend" description="New applications per day, last 30 days.">
          {trend.data ? <TrendBars points={trend.data} /> : <Skeleton className="h-28" />}
        </SectionCard>
        <SectionCard title="Enrollment distribution" description="Active students per track.">
          {dist.data ? (dist.data.length ? <BarList caption="Active students per track" items={dist.data.map((t) => ({ label: t.title, value: t.active }))} /> : <p className="text-sm text-fg-muted">No tracks yet.</p>) : <Skeleton className="h-28" />}
        </SectionCard>
        <SectionCard title="Attendance" description="All marked attendance records.">
          {d ? <BarList caption="Attendance by status" items={[
            { label: 'Present', value: d.attendance.present, tone: 'bg-success' }, { label: 'Late', value: d.attendance.late, tone: 'bg-warning' },
            { label: 'Absent', value: d.attendance.absent, tone: 'bg-danger' }, { label: 'Excused', value: d.attendance.excused }]} /> : <Skeleton className="h-28" />}
        </SectionCard>
        <SectionCard title="Last 7 days" description="General platform activity.">
          {d ? <BarList caption="Activity in the last 7 days" items={[
            { label: 'Applications', value: d.activity_7d.applications }, { label: 'Enrollments', value: d.activity_7d.enrollments },
            { label: 'Submissions', value: d.activity_7d.submissions }, { label: 'Attendance', value: d.activity_7d.attendance }]} /> : <Skeleton className="h-28" />}
        </SectionCard>
      </div>
      <div className="mt-4 space-y-4">
        <SectionCard title="Tracks" description="Open a track for its own overview."
          action={<>
            <Link className="me-3 text-sm text-brand hover:underline" to="/admin/applications">Application analytics</Link><Button size="sm" variant="secondary" disabled={!tracks.data?.length} onClick={() => { void downloadSheet('tracks-summary.xlsx', { name: 'Tracks', headers: TRACK_SUMMARY_HEADERS, rows: trackSummaryRows(tracks.data ?? []) }) }}>Download Excel</Button></>}>
          <TrackSummaryTable rows={tracks.data ?? []} linkBase="/analytics/tracks" loading={tracks.loading && !tracks.data} />
        </SectionCard>
        <SectionCard title="Recent activity" description="Who changed what, newest first." action={<Link className="text-sm text-brand hover:underline" to="/reports">Reports</Link>}>
          <DataTable columns={actColumns} rows={act.data ?? []} rowKey={(r) => r.id} caption="Recent platform activity" loading={act.loading && !act.data} emptyTitle="No activity yet" />
          {activityTotal > ACT_PAGE && <Pagination page={pageSafe} pageSize={ACT_PAGE} total={activityTotal} onPageChange={setPage} />}
        </SectionCard>
      </div>
    </>
  )
}
