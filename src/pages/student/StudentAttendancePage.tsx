import { Link, useSearchParams } from 'react-router-dom'
import { CalendarCheckIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, DataTable, EmptyState, Skeleton, type BadgeTone, type Column } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getAttendanceHistory, getAttendanceSummary, type AttendanceHistoryRow, type AttendanceSummaryRow } from '@/services/attendance'
import { StudentCheckinCard } from '@/features/attendance/StudentCheckinCard'
import { normaliseCheckinCode } from '@/services/checkin'
import { formatDateTime } from '@/utils/format'

const tone: Record<string, BadgeTone> = { present: 'success', late: 'warning', absent: 'danger', excused: 'neutral' }

/** The signed-in student's own attendance: totals per track and the full record history. */
export function StudentAttendancePage() {
  // A scanned QR opens this page with ?code=..., so the code arrives already typed in.
  const [params] = useSearchParams()
  const scannedCode = normaliseCheckinCode(params.get('code') ?? '')
  const { data, loading, error, reload } = useAsyncData(async () => {
    const [summary, history] = await Promise.all([getAttendanceSummary(), getAttendanceHistory()])
    return { summary, history }
  }, [])

  if (loading && !data) return <Skeleton className="h-64 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>

  const summary: AttendanceSummaryRow[] = data?.summary ?? []
  const history: AttendanceHistoryRow[] = data?.history ?? []

  const columns: Column<AttendanceHistoryRow>[] = [
    { key: 'session', header: 'Session', sortValue: (r) => r.sessionTitle,
      cell: (r) => <div><p className="font-medium text-fg">{r.sessionTitle}</p><p className="text-xs text-fg-muted">{r.trackTitle} · session {r.sessionNumber}</p></div> },
    { key: 'when', header: 'Date', sortValue: (r) => r.startsAt, sortFirst: 'desc',
      cell: (r) => <span className="whitespace-nowrap text-fg-muted">{formatDateTime(r.startsAt)}</span> },
    { key: 'status', header: 'Status', sortValue: (r) => r.status, cell: (r) => <Badge tone={tone[r.status] ?? 'neutral'}>{r.status}</Badge> },
    { key: 'note', header: 'Note', sortValue: (r) => r.note, cell: (r) => <span className="text-fg-muted">{r.note ?? '—'}</span> },
    { key: 'points', header: 'Points', align: 'end', sortValue: (r) => r.points, sortFirst: 'desc', cell: (r) => (r.points === 0 ? <span className="text-fg-subtle">—</span> : <Badge tone={r.points > 0 ? 'success' : 'danger'}>{r.points > 0 ? `+${r.points}` : r.points}</Badge>) },
    { key: 'by', header: 'Recorded by', sortValue: (r) => r.markedByName, cell: (r) => <span className="text-fg-muted">{r.markedByName ?? 'Staff'}</span> },
  ]

  return (
    <>
      <PageHeader title="My attendance" description="Check in to a session with the code your instructor shows, then read what was recorded."
        actions={<Link to="/student/achievements"><Button variant="secondary">Achievements</Button></Link>} />
      <div className="mb-4">
        <StudentCheckinCard initialCode={scannedCode} onCheckedIn={() => void reload()} />
      </div>
      {summary.length === 0 ? (
        <Card><EmptyState icon={<CalendarCheckIcon width={24} height={24} />} title="No attendance yet" description="Records appear here after your instructor marks a session." /></Card>
      ) : (
        <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {summary.map((t) => (
            <Card key={t.trackId}>
              <CardHeader title={t.trackTitle} description={`${t.marked} of ${t.sessions} session(s) recorded`} />
              <CardBody>
                <p className="text-2xl font-semibold text-fg">{t.attendanceRate === null ? '—' : `${t.attendanceRate}%`}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  <Badge tone="success">{t.present} present</Badge>
                  <Badge tone="warning">{t.late} late</Badge>
                  <Badge tone="danger">{t.absent} absent</Badge>
                  <Badge>{t.excused} excused</Badge>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      <Card>
        <CardHeader title="History" description="Newest first." />
        <CardBody>
          <DataTable columns={columns} rows={history} rowKey={(r) => r.recordId} caption="Attendance history" emptyTitle="No records yet" />
        </CardBody>
      </Card>
    </>
  )
}
