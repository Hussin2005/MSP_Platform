import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, CardBody, CardHeader, EmptyState, Select } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { REPORT_LABELS, buildReportCsv, listTrackSummaries, type ReportKind } from '@/services/analytics'
import { downloadCsv, safeFileName } from '@/utils/csv'

const DESCRIPTIONS: Record<ReportKind, string> = {
  applications: 'Student name, phone number, status and application/interview dates. No email or application text.',
  attendance: 'Every attendance record by session and student.',
  submissions: 'Submissions with lateness, evaluation status and score.',
  students: 'Enrolled students with points and attendance totals.',
}

/** CSV reports for the tracks the signed-in admin or instructor may manage. The database enforces that. */
export function ReportsPage() {
  const { toast } = useToast()
  const [params] = useSearchParams()
  const tracks = useAsyncData(listTrackSummaries, [])
  const [picked, setPicked] = useState(params.get('track') ?? '')
  const [busy, setBusy] = useState<ReportKind | null>(null)
  const list = tracks.data ?? []
  const trackId = picked && list.some((t) => t.trackId === picked) ? picked : list[0]?.trackId ?? ''
  const track = list.find((t) => t.trackId === trackId)

  async function run(kind: ReportKind) {
    if (!track) return
    setBusy(kind)
    try {
      const { csv, rows } = await buildReportCsv(kind, track.trackId)
      downloadCsv(`${safeFileName(track.title)}-${kind}.csv`, csv)
      toast({ title: `${REPORT_LABELS[kind]}: ${rows} rows exported`, tone: 'success' })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Could not build the report', tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Reports" description="Export CSV reports for your tracks." />
      {tracks.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{tracks.error}</p>}
      {list.length === 0 && !tracks.loading ? (
        <Card><EmptyState title="No tracks to report on" description="Reports are available for tracks you manage." /></Card>
      ) : (
        <>
          <Select aria-label="Track" className="mb-4 w-72" value={trackId} options={list.map((t) => ({ value: t.trackId, label: t.title }))} onChange={(e) => setPicked(e.target.value)} />
          <div className="grid gap-4 sm:grid-cols-2">
            {(Object.keys(REPORT_LABELS) as ReportKind[]).map((k) => (
              <Card key={k}>
                <CardHeader title={REPORT_LABELS[k]} description={DESCRIPTIONS[k]} />
                <CardBody>
                  <Button variant="secondary" loading={busy === k} disabled={!track || busy !== null} onClick={() => void run(k)} data-testid={`report-${k}`}>Download CSV</Button>
                </CardBody>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  )
}
