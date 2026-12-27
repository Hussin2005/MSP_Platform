import { Button, DataTable, Skeleton, type Column } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getUserAnalytics, type UserAnalytics } from '@/services/analytics'
import { downloadSheet } from '@/utils/xlsx'
import { CollapsibleSection } from './CollapsibleSection'
import { SectionCard, StatCard, TrendBars } from './widgets'

type TrackRow = UserAnalytics['perTrack'][number]

const columns: Column<TrackRow>[] = [
  { key: 'title', header: 'Track', sortValue: (r) => r.title, cell: (r) => r.title },
  { key: 'cat', header: 'Committee', sortValue: (r) => r.category, cell: (r) => r.category ?? '-' },
  { key: 'students', header: 'Active students', align: 'end', sortValue: (r) => r.students, cell: (r) => r.students },
  { key: 'instructors', header: 'Instructors', align: 'end', sortValue: (r) => r.instructors, cell: (r) => r.instructors },
]

export const pctOf = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '-')

export function UserAnalyticsPanel() {
  const q = useAsyncData(() => getUserAnalytics(30), [])
  const d = q.data
  const signupTotal = d ? d.signups.reduce((a, s) => a + s.signups, 0) : undefined
  const exportExcel = () => {
    void downloadSheet('user-analytics-by-track.xlsx', {
      name: 'People per track',
      headers: ['Track', 'Committee', 'Active students', 'Instructors'],
      rows: (d?.perTrack ?? []).map((t) => [t.title, t.category ?? '', t.students, t.instructors]),
    })
  }
  return (
    <CollapsibleSection title="User analytics" description="Accounts, roles, sign-ups and profile completion." testId="user-analytics">
      {q.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{q.error}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total users" value={d?.total} testId="ua-total" hint={d ? `${d.active} active, ${d.inactive} deactivated` : undefined} />
        <StatCard label="Students" value={d?.byRole.student} testId="ua-students" />
        <StatCard label="Instructors" value={d?.byRole.instructor} testId="ua-instructors" />
        <StatCard label="Admins" value={d?.byRole.admin} testId="ua-admins" />
        <StatCard label="Email confirmed" value={d ? pctOf(d.emailConfirmed, d.total) : undefined} testId="ua-confirmed" hint={d ? `${d.emailConfirmed} of ${d.total} accounts` : undefined} />
        <StatCard label="Profile completed" value={d ? pctOf(d.profileCompleted, d.total) : undefined} testId="ua-profile" hint={d ? `${d.profileCompleted} of ${d.total} accounts` : undefined} />
        <StatCard label="New in last 30 days" value={signupTotal} testId="ua-new" />
      </div>
      <div className="mt-4">
        <SectionCard title="Sign-ups, last 30 days" description="New accounts per day (Cairo time).">
          {d ? <TrendBars points={d.signups.map((s) => ({ day: s.day, applied: s.signups, accepted: 0, rejected: 0 }))} unit="sign-ups" /> : <Skeleton className="h-28" />}
        </SectionCard>
      </div>
      <div className="mt-4">
        <SectionCard title="People per track" description="Active enrolled students and assigned instructors."
          action={<Button size="sm" variant="secondary" disabled={!d?.perTrack.length} onClick={exportExcel}>Download Excel</Button>}>
          <DataTable columns={columns} rows={d?.perTrack ?? []} rowKey={(r) => r.trackId} caption="People per track" loading={q.loading && !q.data} emptyTitle="No tracks yet" />
        </SectionCard>
      </div>
    </CollapsibleSection>
  )
}
