import { Link, useParams } from 'react-router-dom'
import { CalendarCheckIcon, LockIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Skeleton, type BadgeTone } from '@/components/ui'
import { MaterialItem } from '@/features/content/MaterialItem'
import { formatWhen } from '@/features/content/TrackContentManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import {
  getLearningSummary, getMyAttendance, getTrackBasics, listMaterials, listSessions, listTrackAnnouncements, listTrackAssignments,
} from '@/services/content'
import { trackImageUrl } from '@/services/tracks'
import { formatDate } from '@/utils/format'

const attendanceTone: Record<string, BadgeTone> = { present: 'success', late: 'warning', absent: 'danger', excused: 'neutral' }

/** The learning dashboard of one track. Everything here is read through RLS: without an active enrollment nothing loads. */
export function StudentTrackPage() {
  const { trackId = '' } = useParams()
  const { data, loading, error } = useAsyncData(async () => {
    // the summary fails for anyone who is not actively enrolled, so it gates the rest of the page
    const summary = await getLearningSummary(trackId)
    const [track, sessions, materials, assignments, announcements, attendance] = await Promise.all([
      getTrackBasics(trackId), listSessions(trackId), listMaterials(trackId), listTrackAssignments(trackId), listTrackAnnouncements(trackId), getMyAttendance(trackId),
    ])
    return { summary, track, sessions, materials, assignments, announcements, attendance }
  }, [trackId])

  if (loading) return <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
  if (error || !data || !data.track) {
    return (
      <Card>
        <EmptyState icon={<LockIcon width={24} height={24} />} title="You do not have access to this track" description="Learning content is available only to students with an active enrollment in the track." action={<Link to="/student/tracks"><Button>My tracks</Button></Link>} />
      </Card>
    )
  }
  const { summary, track, sessions, materials, assignments, announcements, attendance } = data
  const now = Date.now()
  const trackMaterials = materials.filter((m) => !m.sessionId)
  const att = summary.attendance

  return (
    <>
      <PageHeader title={track.title} description={track.description || undefined} actions={<Link to="/student/tracks"><Button variant="secondary">My tracks</Button></Link>} />
      {track.imagePath && <img src={trackImageUrl(track.imagePath)} alt="" className="mb-4 h-40 w-full rounded-lg object-cover" />}

      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader title="Progress" description={`${summary.sessionsCompleted} of ${summary.sessionsTotal} sessions completed`} />
          <CardBody>
            <p className="text-3xl font-semibold text-fg" data-testid="progress-pct">{summary.progressPct}%</p>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={summary.progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Track progress">
              <div className="h-full bg-brand" style={{ width: `${summary.progressPct}%` }} />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Attendance" description={att && att.marked > 0 ? `${att.marked} session(s) recorded` : 'Nothing recorded yet'} />
          <CardBody>
            {att && att.marked > 0 ? (
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge tone="success">{att.present} present</Badge><Badge tone="warning">{att.late} late</Badge><Badge tone="danger">{att.absent} absent</Badge><Badge>{att.excused} excused</Badge>
              </div>
            ) : <p className="text-sm text-fg-muted">Your instructor records attendance after each session.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Assignments" description={summary.assignments && summary.assignments.total > 0 ? `${summary.assignments.submitted} of ${summary.assignments.total} submitted` : 'None published yet'} />
          <CardBody>
            {assignments.length === 0 ? <p className="text-sm text-fg-muted">No assignments yet.</p> : (
              <ul className="space-y-1 text-sm">
                {assignments.slice(0, 4).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <Link to={`/student/assignments/${a.id}`} className="truncate text-fg hover:underline">{a.title}</Link>
                    <Badge tone={a.submitted ? 'success' : 'neutral'}>{a.submitted ? 'Submitted' : a.dueAt ? `Due ${formatDate(a.dueAt)}` : 'Open'}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader title="Instructors" />
          <CardBody>
            {summary.instructors.length === 0 ? <p className="text-sm text-fg-muted">No instructor assigned yet.</p> : (
              <ul className="space-y-1 text-sm text-fg">{summary.instructors.map((i) => <li key={i.id}>{i.name ?? 'Instructor'}</li>)}</ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Announcements" />
          <CardBody>
            {announcements.length === 0 ? <p className="text-sm text-fg-muted">No announcements.</p> : (
              <ul className="space-y-3">
                {announcements.slice(0, 3).map((a) => (
                  <li key={a.id}><p className="text-sm font-medium text-fg">{a.title}</p><p className="whitespace-pre-wrap text-sm text-fg-muted">{a.body}</p><p className="text-xs text-fg-subtle">{formatDate(a.publishedAt)}</p></li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      {trackMaterials.length > 0 && (
        <Card className="mb-4">
          <CardHeader title="Track materials" description="For the whole track." />
          <CardBody><ul className="divide-y divide-border">{trackMaterials.map((m) => <MaterialItem key={m.id} material={m} />)}</ul></CardBody>
        </Card>
      )}

      <h2 className="mb-3 text-lg font-semibold text-fg">Sessions</h2>
      {sessions.length === 0 ? (
        <Card><EmptyState icon={<CalendarCheckIcon width={24} height={24} />} title="No sessions yet" description="Your instructor has not added sessions to this track yet." /></Card>
      ) : (
        <ol className="space-y-3">
          {sessions.map((s) => {
            const done = new Date(s.endsAt ?? s.startsAt).getTime() < now
            const items = materials.filter((m) => m.sessionId === s.id)
            const mine = attendance[s.id]
            return (
              <li key={s.id} data-testid="session-card">
                <Card>
                  <CardBody>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand">Session {s.sessionNumber}</Badge>
                      <Badge tone={done ? 'neutral' : 'success'}>{done ? 'Completed' : 'Upcoming'}</Badge>
                      {mine && <Badge tone={attendanceTone[mine] ?? 'neutral'} className="capitalize">{mine}</Badge>}
                      <h3 className="font-semibold text-fg">{s.title}</h3>
                    </div>
                    <p className="mt-1 text-sm text-fg-muted">{formatWhen(s)}</p>
                    {s.description && <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{s.description}</p>}
                    {items.length > 0 && <ul className="mt-2 divide-y divide-border border-t border-border">{items.map((m) => <MaterialItem key={m.id} material={m} />)}</ul>}
                  </CardBody>
                </Card>
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}
