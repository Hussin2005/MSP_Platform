import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, DataTable, Skeleton, type Column } from '@/components/ui'
import { BarList, SectionCard, StatCard, TrendBars, pct } from '@/features/analytics/widgets'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getApplicationTrend, getTrackAnalytics, type TrackAnalytics } from '@/services/analytics'
import { getLeaderboard, type LeaderboardRow } from '@/services/gamification'

type AssignmentRow = TrackAnalytics['assignments'][number]
type SessionRow = TrackAnalytics['session_attendance'][number]

/** One track's overview. The database only answers for admins and for instructors assigned to this track. */
export function TrackAnalyticsPage() {
  const { trackId = '' } = useParams()
  const { context } = useAuth()
  const base = context?.role === 'admin' ? '/admin' : '/instructor'
  const a = useAsyncData(() => getTrackAnalytics(trackId), [trackId])
  const trend = useAsyncData(() => getApplicationTrend(trackId, 30), [trackId])
  const board = useAsyncData(() => getLeaderboard(trackId, 10, 0), [trackId])
  const d = a.data

  const asgColumns: Column<AssignmentRow>[] = [
    { key: 't', header: 'Assignment', sortValue: (r) => r.title, cell: (r) => <span className="font-medium text-fg">{r.title}</span> },
    { key: 's', header: 'Status', sortValue: (r) => r.status, cell: (r) => <Badge tone={r.status === 'published' ? 'success' : 'neutral'}>{r.status}</Badge> },
    { key: 'sub', header: 'Submitted', align: 'end', sortValue: (r) => r.submitted, sortFirst: 'desc', cell: (r) => `${r.submitted} / ${r.expected}` },
    { key: 'ev', header: 'Evaluated', align: 'end', sortValue: (r) => r.evaluated, sortFirst: 'desc', cell: (r) => `${r.evaluated} / ${r.submitted}` },
    { key: 'l', header: 'Late', align: 'end', sortValue: (r) => r.late, sortFirst: 'desc', cell: (r) => r.late },
  ]
  const sesColumns: Column<SessionRow>[] = [
    { key: 'n', header: '#', sortValue: (r) => r.number, cell: (r) => r.number },
    { key: 't', header: 'Session', sortValue: (r) => r.title, cell: (r) => <span className="font-medium text-fg">{r.title}</span> },
    { key: 'm', header: 'Marked', align: 'end', sortValue: (r) => r.marked, sortFirst: 'desc', cell: (r) => r.marked },
    { key: 'p', header: 'Present', align: 'end', sortValue: (r) => r.present, sortFirst: 'desc', cell: (r) => r.present },
    { key: 'l', header: 'Late', align: 'end', sortValue: (r) => r.late, sortFirst: 'desc', cell: (r) => r.late },
    { key: 'a', header: 'Absent', align: 'end', sortValue: (r) => r.absent, sortFirst: 'desc', cell: (r) => r.absent },
    { key: 'e', header: 'Excused', align: 'end', sortValue: (r) => r.excused, sortFirst: 'desc', cell: (r) => r.excused },
  ]
  const boardColumns: Column<LeaderboardRow>[] = [
    { key: 'r', header: 'Rank', sortValue: (r) => r.rank, cell: (r) => <Badge tone={r.rank <= 3 ? 'brand' : 'neutral'}>#{r.rank}</Badge> },
    { key: 'n', header: 'Student', sortValue: (r) => r.fullName, cell: (r) => <span className="font-medium text-fg">{r.fullName}</span> },
    { key: 'p', header: 'Points', align: 'end', sortValue: (r) => r.totalPoints, sortFirst: 'desc', cell: (r) => r.totalPoints },
  ]

  return (
    <>
      <PageHeader
        title={d?.track.title ?? 'Track analytics'}
        description="Applications, students, attendance, assignments and points for this track."
        actions={<>
          <Link to={`/reports?track=${trackId}`}><Button size="sm" variant="secondary">Reports</Button></Link>
          <Link to={base === '/admin' ? '/admin' : '/instructor/analytics'}><Button size="sm" variant="ghost">Back</Button></Link>
        </>}
      />
      {a.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{a.error}</p>}
      {!d && !a.error && <Skeleton className="h-32" />}
      {d && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Applicants" value={d.applicants.total} hint={`${d.applicants.pending + d.applicants.interview_scheduled + d.applicants.waiting} open`} testId="ta-applicants" />
            <StatCard label="Accepted students" value={d.enrollments.accepted_students} hint="Active or completed" testId="ta-accepted" />
            <StatCard label="Active students" value={d.enrollments.active} testId="ta-active" />
            <StatCard label="Sessions" value={d.sessions.count} hint={`${d.sessions.held} already held`} testId="ta-sessions" />
            <StatCard label="Attendance rate" value={pct(d.attendance.rate)} hint="Present or late, of all marked" testId="ta-attendance" />
            <StatCard label="Assignment completion" value={pct(d.completion.rate)} hint={`${d.completion.submitted} of ${d.completion.expected} expected submissions`} testId="ta-completion" />
            <StatCard label="Evaluated" value={pct(d.completion.evaluation_rate)} hint={`${d.completion.pending_evaluation} waiting for evaluation`} />
            <StatCard label="Track points" value={d.points_total} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <SectionCard title="Applications" description="Status of every application to this track.">
              <BarList caption="Applications by status" items={[
                { label: 'Pending', value: d.applicants.pending, tone: 'bg-warning' }, { label: 'Interview', value: d.applicants.interview_scheduled }, { label: 'Waiting', value: d.applicants.waiting },
                { label: 'Accepted', value: d.applicants.accepted, tone: 'bg-success' }, { label: 'Rejected', value: d.applicants.rejected, tone: 'bg-danger' }]} />
            </SectionCard>
            <SectionCard title="Applications, last 30 days">
              {trend.data ? <TrendBars points={trend.data} /> : <Skeleton className="h-28" />}
            </SectionCard>
          </div>
          <SectionCard title="Session attendance">
            <DataTable columns={sesColumns} rows={d.session_attendance} rowKey={(r) => r.id} caption="Attendance per session" emptyTitle="No sessions yet" />
          </SectionCard>
          <SectionCard title="Assignments" description="Submissions count students with an active enrollment.">
            <DataTable columns={asgColumns} rows={d.assignments} rowKey={(r) => r.id} caption="Assignment submissions" emptyTitle="No published assignments yet" />
          </SectionCard>
          <SectionCard title="Track leaderboard" description="Top 10 by points earned in this track.">
            <DataTable columns={boardColumns} rows={board.data ?? []} rowKey={(r) => r.studentId} caption="Track leaderboard" loading={board.loading && !board.data} emptyTitle="Nobody is ranked yet" />
          </SectionCard>
        </div>
      )}
    </>
  )
}
