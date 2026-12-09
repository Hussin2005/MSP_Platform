import { Link } from 'react-router-dom'
import { Badge, Card, CardBody, CardHeader, DataTable, Skeleton, type Column } from '@/components/ui'
import type { TrackSummary, TrendPoint } from '@/services/analytics'

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '-' : `${v}%`)

export function StatCard({ label, value, hint, to, testId }: { label: string; value: number | string | undefined; hint?: string; to?: string; testId?: string }) {
  const body = (
    <CardBody>
      <p className="text-sm text-fg-muted">{label}</p>
      <div className="mt-1 text-3xl font-semibold text-fg" data-testid={testId}>{value === undefined ? <Skeleton className="h-9 w-16" /> : value}</div>
      {hint && <p className="mt-1 text-xs text-fg-subtle">{hint}</p>}
    </CardBody>
  )
  return <Card className={to ? 'transition-colors hover:border-brand' : undefined}>{to ? <Link to={to}>{body}</Link> : body}</Card>
}

/** Horizontal bars: one row per item, width relative to the largest value. */
export function BarList({ items, caption }: { items: { label: string; value: number; tone?: string }[]; caption: string }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <ul aria-label={caption} className="space-y-2">
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-sm">
          <span className="truncate text-fg-muted" title={i.label}>{i.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-surface-2">
            <span className={`block h-full rounded-full ${i.tone ?? 'bg-brand'}`} style={{ width: `${(i.value / max) * 100}%` }} />
          </span>
          <span className="text-end font-medium text-fg">{i.value}</span>
        </li>
      ))}
    </ul>
  )
}

/** Daily application counts as small bars. Plain markup, no chart library. */
export function TrendBars({ points, unit = 'applications' }: { points: TrendPoint[]; unit?: string }) {
  const max = Math.max(1, ...points.map((p) => p.applied))
  const total = points.reduce((a, p) => a + p.applied, 0)
  return (
    <div>
      <div className="flex h-28 items-end gap-0.5" role="img" aria-label={`${unit} per day, ${total} in the last ${points.length} days`}>
        {points.map((p) => (
          <span key={p.day} title={unit === 'applications' ? `${p.day}: ${p.applied} applied, ${p.accepted} accepted, ${p.rejected} rejected` : `${p.day}: ${p.applied} ${unit}`}
            className="flex-1 rounded-t bg-brand/80" style={{ height: `${Math.max(p.applied ? 6 : 2, (p.applied / max) * 100)}%`, opacity: p.applied ? 1 : 0.25 }} />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-fg-subtle">
        <span>{points[0]?.day}</span>
        <span data-testid="trend-total">{total} {unit}</span>
        <span>{points[points.length - 1]?.day}</span>
      </div>
    </div>
  )
}

export function TrackSummaryTable({ rows, linkBase, loading }: { rows: TrackSummary[]; linkBase: string; loading: boolean }) {
  const columns: Column<TrackSummary>[] = [
    { key: 'title', header: 'Track', sortValue: (t) => t.title,
      cell: (t) => <Link className="font-medium text-brand hover:underline" to={`${linkBase}/${t.trackId}`}>{t.title}</Link> },
    { key: 'status', header: 'Status', sortValue: (t) => t.status, cell: (t) => <Badge tone={t.status === 'published' ? 'success' : 'neutral'}>{t.status}</Badge> },
    { key: 'applicants', header: 'Applicants', align: 'end', sortValue: (t) => t.applicants, cell: (t) => t.applicants },
    { key: 'open', header: 'Open', align: 'end', sortValue: (t) => t.pending, cell: (t) => t.pending },
    { key: 'students', header: 'Active students', align: 'end', sortValue: (t) => t.activeStudents, cell: (t) => t.activeStudents },
    { key: 'sessions', header: 'Sessions', align: 'end', sortValue: (t) => t.sessions, cell: (t) => t.sessions },
    { key: 'att', header: 'Attendance', align: 'end', sortValue: (t) => t.attendanceRate, cell: (t) => pct(t.attendanceRate) },
    { key: 'comp', header: 'Assignments done', align: 'end', sortValue: (t) => t.completionRate, cell: (t) => pct(t.completionRate) },
    { key: 'pts', header: 'Points', align: 'end', sortValue: (t) => t.pointsTotal, cell: (t) => t.pointsTotal },
  ]
  return <DataTable columns={columns} rows={rows} rowKey={(t) => t.trackId} caption="Track analytics" loading={loading} emptyTitle="No tracks to show" emptyDescription="Tracks you manage will appear here." />
}

export function SectionCard({ title, description, children, action }: { title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} action={action} />
      <CardBody>{children}</CardBody>
    </Card>
  )
}
