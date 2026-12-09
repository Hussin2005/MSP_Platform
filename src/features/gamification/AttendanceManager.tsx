import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheckIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, DataTable, EmptyState, Input, Select, Skeleton, type Column } from '@/components/ui'
import { formatWhen } from '@/features/content/TrackContentManager'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { ATTENDANCE_STATUSES, getAttendanceRoster, getTrackAttendanceOverview, getTrackStudents, saveAttendance, type AttendanceStatus, type RosterRow, type TrackStudentRow } from '@/services/attendance'
import { listSessions } from '@/services/content'
import { formatDate } from '@/utils/format'

const STATUS_LABEL: Record<AttendanceStatus, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' }

interface Draft {
  status: AttendanceStatus
  note: string
}

/**
 * Attendance of one track: pick a session, mark the enrolled students, save, and read the track totals.
 * Who may read and write is enforced by the database, never here.
 */
export function AttendanceManager({ trackId, studentLink, requireSessionPick }: { trackId: string; studentLink?: (studentId: string) => string; requireSessionPick?: boolean }) {
  const { toast } = useToast()
  const sessions = useAsyncData(() => listSessions(trackId), [trackId])
  const overview = useAsyncData(() => getTrackAttendanceOverview(trackId), [trackId])
  const students = useAsyncData(() => getTrackStudents(trackId), [trackId])
  const [sessionId, setSessionId] = useState('')
  const [draft, setDraft] = useState<Record<string, Draft>>({})
  const [awardPoints, setAwardPoints] = useState(true)
  const [saving, setSaving] = useState(false)

  const activeSessions = useMemo(() => (sessions.data ?? []).filter((s) => s.status === 'active'), [sessions.data])
  // requireSessionPick: no implicit session — students stay hidden until one is chosen.
  const selected = requireSessionPick ? sessionId : sessionId || activeSessions[0]?.id || ''
  const roster = useAsyncData(() => (selected ? getAttendanceRoster(selected) : Promise.resolve([] as RosterRow[])), [selected])

  useEffect(() => {
    setDraft({})
  }, [selected])

  const rows = (roster.data ?? []).map((r) => ({
    ...r,
    draftStatus: draft[r.studentId]?.status ?? r.status,
    draftNote: draft[r.studentId]?.note ?? r.note ?? '',
  }))
  const markedCount = rows.filter((r) => r.draftStatus !== null).length

  function setMark(studentId: string, patch: Partial<Draft>) {
    setDraft((prev) => {
      const current = prev[studentId]
      const row = rows.find((r) => r.studentId === studentId)
      return {
        ...prev,
        [studentId]: {
          status: patch.status ?? current?.status ?? row?.draftStatus ?? 'present',
          note: patch.note ?? current?.note ?? row?.draftNote ?? '',
        },
      }
    })
  }

  function markAll(status: AttendanceStatus) {
    setDraft(Object.fromEntries(rows.map((r) => [r.studentId, { status, note: r.draftNote }])))
  }

  async function save() {
    const marks = rows.filter((r) => r.draftStatus !== null).map((r) => ({ studentId: r.studentId, status: r.draftStatus as AttendanceStatus, note: r.draftNote }))
    if (marks.length === 0) return toast({ title: 'Mark at least one student', tone: 'error' })
    setSaving(true)
    try {
      const count = await saveAttendance(selected, marks, awardPoints)
      toast({ title: `Attendance saved for ${count} student(s)`, description: awardPoints ? 'Points were applied through the ledger.' : 'Points were not changed.', tone: 'success' })
      await Promise.all([roster.reload(), overview.reload(), students.reload()])
      setDraft({})
    } catch (e) {
      toast({ title: 'Could not save attendance', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const sessionOptions = activeSessions.map((s) => ({ value: s.id, label: `Session ${s.sessionNumber} · ${s.title} · ${formatWhen(s)}` }))

  const rosterColumns: Column<(typeof rows)[number]>[] = [
    { key: 'student', header: 'Student', sortValue: (r) => r.fullName,
      cell: (r) => (studentLink ? <Link className="font-medium text-brand hover:underline" to={studentLink(r.studentId)}>{r.fullName}</Link> : <span className="font-medium text-fg">{r.fullName}</span>) },
    {
      key: 'status', header: 'Status', sortValue: (r) => r.draftStatus,
      cell: (r) => (
        <Select aria-label={`Attendance for ${r.fullName}`} className="w-36" value={r.draftStatus ?? ''} placeholder="Not marked"
          options={ATTENDANCE_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          onChange={(e) => setMark(r.studentId, { status: e.target.value as AttendanceStatus })} />
      ),
    },
    {
      key: 'note', header: 'Note', sortValue: (r) => r.draftNote,
      cell: (r) => (
        <Input aria-label={`Note for ${r.fullName}`} className="w-56" maxLength={500} placeholder="Optional" value={r.draftNote}
          onChange={(e) => setMark(r.studentId, { note: e.target.value })} />
      ),
    },
    {
      key: 'points', header: 'Points', align: 'end', sortValue: (r) => r.points, cell: (r) => (r.points === 0 ? <span className="text-fg-subtle">—</span> : <Badge tone={r.points > 0 ? 'success' : 'danger'}>{r.points > 0 ? `+${r.points}` : r.points}</Badge>),
    },
    { key: 'marked', header: 'Last marked', sortValue: (r) => r.markedAt, sortFirst: 'desc',
      cell: (r) => <span className="text-fg-muted">{r.markedAt ? `${formatDate(r.markedAt)}${r.markedByName ? ` · ${r.markedByName}` : ''}` : '—'}</span> },
  ]

  const studentColumns: Column<TrackStudentRow>[] = [
    { key: 'name', header: 'Student', sortValue: (r) => r.fullName,
      cell: (r) => (studentLink ? <Link className="font-medium text-brand hover:underline" to={studentLink(r.studentId)}>{r.fullName}</Link> : <span className="font-medium text-fg">{r.fullName}</span>) },
    { key: 'present', header: 'Present', align: 'center', sortValue: (r) => r.present, sortFirst: 'desc', cell: (r) => r.present },
    { key: 'late', header: 'Late', align: 'center', sortValue: (r) => r.late, sortFirst: 'desc', cell: (r) => r.late },
    { key: 'absent', header: 'Absent', align: 'center', sortValue: (r) => r.absent, sortFirst: 'desc', cell: (r) => r.absent },
    { key: 'excused', header: 'Excused', align: 'center', sortValue: (r) => r.excused, sortFirst: 'desc', cell: (r) => r.excused },
    { key: 'rate', header: 'Rate', align: 'end', sortValue: (r) => r.attendanceRate, sortFirst: 'desc',
      cell: (r) => (r.attendanceRate === null ? <span className="text-fg-subtle">—</span> : <Badge tone={r.attendanceRate >= 75 ? 'success' : r.attendanceRate >= 50 ? 'warning' : 'danger'}>{r.attendanceRate}%</Badge>) },
    { key: 'points', header: 'Track points', align: 'end', sortValue: (r) => r.points, sortFirst: 'desc', cell: (r) => r.points },
  ]

  if (sessions.loading && !sessions.data) return <Skeleton className="h-64 w-full" />
  if (sessions.error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{sessions.error}</p>

  return (
    <div className="space-y-4">
      {activeSessions.length === 0 ? (
        <Card><EmptyState icon={<CalendarCheckIcon width={24} height={24} />} title="No active session" description="Create a session in the track content page first, then record attendance here." /></Card>
      ) : (
        <Card>
          <CardHeader title="Record attendance" description="One record per student and session. Saving again updates the same record." />
          <CardBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select aria-label="Session" value={selected} options={sessionOptions} placeholder={requireSessionPick ? 'Choose a session' : undefined} onChange={(e) => setSessionId(e.target.value)} />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => markAll('present')}>Mark all present</Button>
                <Button variant="ghost" size="sm" onClick={() => setDraft({})}>Clear</Button>
                <Checkbox label="Award attendance points" checked={awardPoints} onChange={(e) => setAwardPoints(e.target.checked)} />
              </div>
            </div>
            {roster.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{roster.error}</p>}
            {requireSessionPick && !selected ? (
              <EmptyState icon={<CalendarCheckIcon width={24} height={24} />} title="Choose a session" description="Students appear here once you pick the open session above." />
            ) : (
              <>
                <DataTable columns={rosterColumns} rows={rows} rowKey={(r) => r.studentId} caption="Session roster" loading={roster.loading && !roster.data}
                  emptyTitle="Nobody is enrolled in this track yet" emptyDescription="Students appear here once they are enrolled." />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-fg-muted">{markedCount} of {rows.length} student(s) marked</p>
                  <Button onClick={() => void save()} loading={saving} data-testid="save-attendance">Save attendance</Button>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      )}

      {(!requireSessionPick || selected) && (
        <Card>
          <CardHeader title="Track attendance" description={overview.data ? `${overview.data.marked} record(s) over ${overview.data.sessions} active session(s) · ${overview.data.attendanceRate ?? 0}% attendance` : undefined} />
          <CardBody>
            <DataTable columns={studentColumns} rows={students.data ?? []} rowKey={(r) => r.studentId} caption="Attendance per student" loading={students.loading && !students.data}
              emptyTitle="No students yet" />
          </CardBody>
        </Card>
      )}
    </div>
  )
}
