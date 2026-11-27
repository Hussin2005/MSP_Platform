import { PageHeader } from '@/components/PageHeader'
import { SectionCard, StatCard, TrackSummaryTable, pct } from '@/features/analytics/widgets'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listTrackSummaries } from '@/services/analytics'

/** Analytics for the tracks the instructor is assigned to. The database filters; the page never asks for others. */
export function InstructorAnalyticsPage() {
  const { data, loading, error } = useAsyncData(listTrackSummaries, [])
  const rows = data ?? []
  const sum = (f: (t: (typeof rows)[number]) => number) => rows.reduce((a, t) => a + f(t), 0)
  return (
    <>
      <PageHeader title="Analytics" description="Applications, students, attendance and assignments for your tracks." />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Applications received" value={data ? sum((t) => t.applicants) : undefined} hint={data ? `${sum((t) => t.pending)} open` : undefined} testId="ia-applicants" />
        <StatCard label="Enrolled students" value={data ? sum((t) => t.activeStudents) : undefined} />
        <StatCard label="Submissions" value={data ? sum((t) => t.submissions) : undefined} hint={data ? `${sum((t) => t.evaluated)} evaluated` : undefined} />
        <StatCard label="Attendance rate" value={data ? pct(rows.length ? avg(rows.map((t) => t.attendanceRate)) : null) : undefined} hint="Average across your tracks" />
      </div>
      <SectionCard title="Your tracks" description="Open a track for sessions, assignments and its leaderboard.">
        <TrackSummaryTable rows={rows} linkBase="/analytics/tracks" loading={loading && !data} />
      </SectionCard>
    </>
  )
}

function avg(v: (number | null)[]): number | null {
  const x = v.filter((n): n is number => n !== null)
  return x.length ? Math.round((x.reduce((a, n) => a + n, 0) / x.length) * 10) / 10 : null
}
