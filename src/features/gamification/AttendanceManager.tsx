import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheckIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, DataTable, EmptyState, Input, Select, Skeleton, type Column } from '@/components/ui'
import { formatWhen } from '@/features/content/TrackContentManager'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { ATTENDANCE_STATUSES, getAttendanceRoster, getTrackAttendanceOverview, getTrackStudents, saveAttendance, type AttendanceStatus, type RosterRow, type TrackStudentRow } from '@/services/attendance'
import { listSessions } from '@/services/content'
import { formatDate, formatDateTime } from '@/utils/format'
import { CheckinCodeCard } from '@/features/attendance/CheckinCodeCard'

const STATUS_LABEL: Record<AttendanceStatus, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' }

/** How often the roster reloads while a check-in code is open, so the instructor sees students arrive. */
const LIVE_REFRESH_MS = 20000

interface Draft {
  status: AttendanceStatus
  note: string
}

const isCheckedIn = (status: AttendanceStatus | null) => status === 'present' || status === 'late'

/**
 * Attendance of one track: open a check-in code for the session, watch who checks in, and mark the rest by hand.
 * Who may read and write is enforced by the database, never here.
 */
export function AttendanceManager({ trackId, studentLink, requireSessionPick }: { trackId: string; studentLink?: (studentId: string) => string; requireSessionPick?: boolean }) {
  const { toast } = useToast()
  const sessions = useAsyncData(() => listSessions(trackId), [trackId])
  const overview = useAsyncData(() => getTrackAttendanceOverview(trackId), [trackId])
  const students = useAsyncData(() => getTrackStudents(trackId), [trackId])
  const [sessionId, setSessionId] = usePersistedState(`attendance.session.${trackId}`, '')
  const [draft, setDraft] = useState<Record<string, Draft>>({})
  const [awardPoints, setAwardPoints] = useState(true)
  const [saving, setSaving] = useState(false)
  const [codeLive, setCodeLive] = useState(false)

  const activeSessions = useMemo(() => (sessions.data ?? []).filter((s) => s.status === 'active'), [sessions.data])
  // A remembered session that is no longer active is ignored rather than shown as an empty roster.
  const rememberedSession = activeSessions.some((s) => s.id === sessionId) ? sessionId : ''
  // requireSessionPick: no implicit session — students stay hidden until one is chosen.
  const selected = requireSessionPick ? rememberedSession : rememberedSession || activeSessions[0]?.id || ''
  const selectedSession = activeSessions.find((s) => s.id === selected) ?? null
  const roster = useAsyncData(() => (selected ? getAttendanceRoster(selected) : Promise.resolve([] as RosterRow[])), [selected])

  useEffect(() => {
    setDraft({})
  }, [selected])

  // While a code is open, students are checking in on their phones: keep the roster moving without a reload.
  const reloadRoster = roster.reload
  useEffect(() => {
    if (!codeLive || !selected) return
    const id = window.setInterval(() => {
      void reloadRoster()
    }, LIVE_REFRESH_MS)
    return () => window.clearInterval(id)
  }, [codeLive, selected, reloadRoster])

  const rows = (roster.data ?? []).map((r) => ({
    ...r,
    draftStatus: draft[r.studentId]?.status ?? r.status,
    draftNote: draft[r.studentId]?.note ?? r.note ?? '',
  }))
  const checkedInRows = rows.filter((r) => isCheckedIn(r.draftStatus))
  const waitingRows = rows.filter((r) => !isCheckedIn(r.draftStatus))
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

  function markAll(status: AttendanceStatus, only?: string[]) {
    setDraft((prev) => {
      const next = { ...prev }
      for (const r of rows) {
        if (only && !only.includes(r.studentId)) continue
        next[r.studentId] = { status, note: prev[r.studentId]?.note ?? r.draftNote }
      }
      return next
    })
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
  const studentCell = (r: { studentId: string; fullName: string }) =>
    studentLink ? <Link className="font-medium text-brand hover:underline" to={studentLink(r.studentId)}>{r.fullName}</Link> : <span className="font-medium text-fg">{r.fullName}</span>
  const statusCell = (r: { studentId: string; fullName: string; draftStatus: AttendanceStatus | null }) => (
    <Select aria-label={`Attendance for ${r.fullName}`} className="w-36" value={r.draftStatus ?? ''} placeholder="Not marked"
      options={ATTENDANCE_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
      onChange={(e) => setMark(r.studentId, { status: e.target.value as AttendanceStatus })} />
  )

  const checkedInColumns: Column<(typeof rows)[number]>[] = [
    { key: 'student', header: 'Student', sortValue: (r) => r.fullName, cell: studentCell },
    { key: 'status', header: 'Status', sortValue: (r) => r.draftStatus, cell: statusCell },
    { key: 'checkedIn', header: 'Checked in', sortValue: (r) => r.checkedInAt, sortFirst: 'desc',
      cell: (r) => (r.checkedInAt ? <span className="whitespace-nowrap text-fg-muted">{formatDateTime(r.checkedInAt)}</span> : <span className="text-fg-subtle">by hand</span>) },
    { key: 'note', header: 'Note', sortValue: (r) => r.draftNote,
      cell: (r) => (
        <Input aria-label={`Note for ${r.fullName}`} className="w-56" maxLength={500} placeholder="Optional" value={r.draftNote}
          onChange={(e) => setMark(r.studentId, { note: e.target.value })} />
      ) },
    { key: 'points', header: 'Points', align: 'end', sortValue: (r) => r.points,
      cell: (r) => (r.points === 0 ? <span className="text-fg-subtle">—</span> : <Badge tone={r.points > 0 ? 'success' : 'danger'}>{r.points > 0 ? `+${r.points}` : r.points}</Badge>) },
  ]

  const waitingColumns: Column<(typeof rows)[number]>[] = [
    { key: 'student', header: 'Student', sortValue: (r) => r.fullName, cell: studentCell },
    { key: 'status', header: 'Set by hand', sortValue: (r) => r.draftStatus, cell: statusCell },
    { key: 'note', header: 'Note', sortValue: (r) => r.draftNote,
      cell: (r) => (
        <Input aria-label={`Note for ${r.fullName}`} className="w-56" maxLength={500} placeholder="Optional" value={r.draftNote}
          onChange={(e) => setMark(r.studentId, { note: e.target.value })} />
      ) },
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
        <>
          <Card>
            <CardBody className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select aria-label="Session" value={selected} options={sessionOptions} placeholder={requireSessionPick ? 'Choose a session' : undefined} onChange={(e) => setSessionId(e.target.value)} />
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => markAll('present')}>Mark all present</Button>
                  <Button variant="ghost" size="sm" onClick={() => setDraft({})}>Clear</Button>
                  <Checkbox label="Award attendance points" checked={awardPoints} onChange={(e) => setAwardPoints(e.target.checked)} />
                </div>
              </div>
              {requireSessionPick && !selected && <p className="text-sm text-fg-muted">Choose a session to open its check-in code and see its roster.</p>}
            </CardBody>
          </Card>

          {selected && (
            <CheckinCodeCard
              sessionId={selected}
              sessionStartsAt={selectedSession?.startsAt ?? null}
              onLiveChange={setCodeLive}
              onChanged={() => void roster.reload()}
            />
          )}

          {requireSessionPick && !selected ? null : (
            <Card>
              <CardHeader
                title="Session roster"
                description="Students who check in with the code appear here. Everyone else is below, for you to set by hand. One record per student and session: saving again updates the same record."
                action={<Button variant="secondary" size="sm" onClick={() => void roster.reload()} loading={roster.loading}>Refresh</Button>}
              />
              <CardBody className="space-y-5">
                {roster.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{roster.error}</p>}

                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-fg">Checked in ({checkedInRows.length})</h4>
                  <DataTable columns={checkedInColumns} rows={checkedInRows} rowKey={(r) => r.studentId} caption="Students checked in to this session"
                    loading={roster.loading && !roster.data}
                    emptyTitle="Nobody checked in yet" emptyDescription="Open the check-in code above, or mark students by hand below." />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-fg">Not checked in ({waitingRows.length})</h4>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="ghost" size="sm" disabled={waitingRows.length === 0} onClick={() => markAll('absent', waitingRows.map((r) => r.studentId))}>Mark the rest absent</Button>
                      <Button variant="ghost" size="sm" disabled={waitingRows.length === 0} onClick={() => markAll('present', waitingRows.map((r) => r.studentId))}>Mark the rest present</Button>
                    </div>
                  </div>
                  <DataTable columns={waitingColumns} rows={waitingRows} rowKey={(r) => r.studentId} caption="Students who have not checked in"
                    emptyTitle="Everyone is accounted for" emptyDescription="Every enrolled student checked in or was marked by hand." />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-fg-muted">{markedCount} of {rows.length} student(s) marked</p>
                  <Button onClick={() => void save()} loading={saving} data-testid="save-attendance">Save attendance</Button>
                </div>
              </CardBody>
            </Card>
          )}
        </>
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
