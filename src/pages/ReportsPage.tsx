import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, CardBody, CardHeader, EmptyState, Select } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { REPORT_LABELS, buildApplicationsWorkbook, buildReportCsv, listTrackSummaries, type ReportKind } from '@/services/analytics'
import { downloadCsv, safeFileName } from '@/utils/csv'
import { downloadWorkbook } from '@/utils/xlsx'

const DESCRIPTIONS: Record<ReportKind, string> = {
  applications: 'Student name, phone number, status and application/interview dates. A second sheet lists everyone who applied through the old Google Form, with whether they have signed up and where their application stands. No email or application text.',
  attendance: 'Every attendance record by session and student.',
  submissions: 'Submissions with lateness, evaluation status and score.',
  students: 'Enrolled students with points and attendance totals.',
}

/** The picker value for "every track". Admin only; the database enforces that too. */
const ALL_TRACKS = '__all__'

/**
 * CSV reports for the tracks the signed-in admin or instructor may manage. An admin can also export one report
 * covering every track at once, which adds a Track column to the same sheet. The database enforces who may see what.
 */
export function ReportsPage() {
  const { toast } = useToast()
  const { context } = useAuth()
  const [params] = useSearchParams()
  const tracks = useAsyncData(listTrackSummaries, [])
  const isAdmin = context?.role === 'admin'
  const [picked, setPicked] = usePersistedState('reports.track', params.get('track') ?? '')
  // A ?track= link still wins over the remembered track.
  const linkedTrack = params.get('track')
  useEffect(() => {
    if (linkedTrack) setPicked(linkedTrack)
  }, [linkedTrack, setPicked])
  const [busy, setBusy] = useState<ReportKind | null>(null)
  const list = tracks.data ?? []
  const options = [...(isAdmin ? [{ value: ALL_TRACKS, label: 'All tracks' }] : []), ...list.map((t) => ({ value: t.trackId, label: t.title }))]
  const valid = picked === ALL_TRACKS && isAdmin ? ALL_TRACKS : list.some((t) => t.trackId === picked) ? picked : ''
  // An admin opens on All tracks; an instructor on their first track.
  const selection = valid || (isAdmin ? ALL_TRACKS : list[0]?.trackId ?? '')
  const allTracks = selection === ALL_TRACKS
  const track = allTracks ? undefined : list.find((t) => t.trackId === selection)
  const ready = allTracks || Boolean(track)

  async function run(kind: ReportKind) {
    if (!ready) return
    setBusy(kind)
    try {
      const base = allTracks ? `all-tracks-${kind}` : `${safeFileName(track!.title)}-${kind}`
      if (kind === 'applications') {
        const { blob, rows, legacyRows } = await buildApplicationsWorkbook(allTracks ? null : track!.trackId)
        downloadWorkbook(`${base}.xlsx`, blob)
        toast({ title: `${REPORT_LABELS[kind]}: ${rows} rows exported, plus ${legacyRows} Google Form rows`, tone: 'success' })
      } else {
        const { csv, rows } = await buildReportCsv(kind, allTracks ? null : track!.trackId)
        downloadCsv(`${base}.csv`, csv)
        toast({ title: `${REPORT_LABELS[kind]}: ${rows} rows exported`, tone: 'success' })
      }
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Could not build the report', tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Reports" description={isAdmin ? 'Export reports for one track or for every track at once.' : 'Export reports for your tracks.'} />
      {tracks.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{tracks.error}</p>}
      {list.length === 0 && !isAdmin && !tracks.loading ? (
        <Card><EmptyState title="No tracks to report on" description="Reports are available for tracks you manage." /></Card>
      ) : (
        <>
          <Select aria-label="Track" className="mb-2 w-72" value={selection} options={options} onChange={(e) => setPicked(e.target.value)} />
          {allTracks && <p className="mb-4 text-sm text-fg-muted">Every track in one sheet. The first column is the track name; the other columns are the same as a single-track report.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            {(Object.keys(REPORT_LABELS) as ReportKind[]).map((k) => (
              <Card key={k}>
                <CardHeader title={REPORT_LABELS[k]} description={DESCRIPTIONS[k]} />
                <CardBody>
                  <Button variant="secondary" loading={busy === k} disabled={!ready || busy !== null} onClick={() => void run(k)} data-testid={`report-${k}`}>{k === 'applications' ? 'Download Excel' : 'Download CSV'}</Button>
                </CardBody>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  )
}
