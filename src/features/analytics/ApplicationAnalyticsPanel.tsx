import { Button, DataTable, Skeleton, type Column } from '@/components/ui'
import { CollapsibleSection } from './CollapsibleSection'
import { BarList, SectionCard, StatCard } from './widgets'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getApplicationBreakdown, groupByCommittee, sumBreakdown, type ApplicationBreakdownRow, type BreakdownTotals } from '@/services/analytics'
import { downloadSheet } from '@/utils/xlsx'

type Row = { key: string; name: string; bold?: boolean } & BreakdownTotals

const columns: Column<Row>[] = [
  { key: 'name', header: 'Committee / track', cell: (r) => <span className={r.bold ? 'font-semibold text-fg' : 'ps-4 text-fg-muted'}>{r.name}</span> },
  { key: 'total', header: 'Applicants', align: 'end', cell: (r) => <span className={r.bold ? 'font-semibold' : ''}>{r.total}</span> },
  { key: 'pending', header: 'Pending', align: 'end', cell: (r) => r.pending },
  { key: 'interview', header: 'Interview', align: 'end', cell: (r) => r.interviewScheduled },
  { key: 'waiting', header: 'Waiting', align: 'end', cell: (r) => r.waiting },
  { key: 'accepted', header: 'Accepted', align: 'end', cell: (r) => r.accepted },
  { key: 'rejected', header: 'Rejected', align: 'end', cell: (r) => r.rejected },
  { key: 'imported', header: 'Imported, not signed up', align: 'end', cell: (r) => r.importedUnclaimed },
]

export function buildRows(rows: ApplicationBreakdownRow[]): Row[] {
  return groupByCommittee(rows).flatMap((g) => [
    { key: `c:${g.committee}`, name: g.committee, bold: true, ...g.totals },
    ...g.rows.map((t) => ({ key: t.trackId, name: t.title, total: t.total, pending: t.pending, interviewScheduled: t.interviewScheduled, waiting: t.waiting, accepted: t.accepted, rejected: t.rejected, importedUnclaimed: t.importedUnclaimed })),
  ])
}

export function ApplicationAnalyticsPanel() {
  const q = useAsyncData(getApplicationBreakdown, [])
  const rows = q.data
  const totals = rows ? sumBreakdown(rows) : undefined
  const table = rows ? buildRows(rows) : []
  const committees = rows ? groupByCommittee(rows) : []

  const exportExcel = () => {
    void downloadSheet('application-analytics.xlsx', {
      name: 'Applications by track',
      headers: ['Committee', 'Track', 'Applicants', 'Pending', 'Interview scheduled', 'Waiting', 'Accepted', 'Rejected', 'Imported not signed up'],
      rows: (rows ?? []).map((r) => [r.category ?? '', r.title, r.total, r.pending, r.interviewScheduled, r.waiting, r.accepted, r.rejected, r.importedUnclaimed]),
    })
  }

  return (
    <CollapsibleSection title="Application analytics" description="Applicants per committee and track, by status." testId="application-analytics">
      {q.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{q.error}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Applications" value={totals?.total} testId="aa-total" hint={totals ? `${totals.importedUnclaimed} imported applicants not signed up yet (counted separately)` : undefined} />
        <StatCard label="Pending" value={totals?.pending} testId="aa-pending" />
        <StatCard label="Interview scheduled" value={totals?.interviewScheduled} testId="aa-interview" />
        <StatCard label="Waiting" value={totals?.waiting} testId="aa-waiting" />
        <StatCard label="Accepted" value={totals?.accepted} testId="aa-accepted" />
        <StatCard label="Rejected" value={totals?.rejected} testId="aa-rejected" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="Applicants per committee" description="Platform applications only.">
          {rows ? (committees.length ? <BarList caption="Applicants per committee" items={committees.map((g) => ({ label: g.committee, value: g.totals.total }))} /> : <p className="text-sm text-fg-muted">No tracks yet.</p>) : <Skeleton className="h-28" />}
        </SectionCard>
        <SectionCard title="Applications by status" description="All tracks together.">
          {totals ? <BarList caption="Applications by status" items={[
            { label: 'Pending', value: totals.pending }, { label: 'Interview', value: totals.interviewScheduled, tone: 'bg-warning' }, { label: 'Waiting', value: totals.waiting },
            { label: 'Accepted', value: totals.accepted, tone: 'bg-success' }, { label: 'Rejected', value: totals.rejected, tone: 'bg-danger' }]} /> : <Skeleton className="h-28" />}
        </SectionCard>
      </div>
      <div className="mt-4">
        <SectionCard title="By committee and track" description="Imported Google Form applicants have no status until they sign up, so they are counted in their own column and not in Applicants."
          action={<Button size="sm" variant="secondary" disabled={!rows?.length} onClick={exportExcel}>Download Excel</Button>}>
          <DataTable columns={columns} rows={table} rowKey={(r) => r.key} caption="Applications by committee and track" loading={q.loading && !q.data} emptyTitle="No tracks yet" />
        </SectionCard>
      </div>
    </CollapsibleSection>
  )
}
