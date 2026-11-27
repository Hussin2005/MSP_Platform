import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardBody, EmptyState, FormField, Select, Skeleton, type BadgeTone } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listMyAssignments } from '@/services/assignments'
import { STUDENT_STATE_LABEL, studentState, type StudentState } from '@/utils/assignments'
import { formatDateTime } from '@/utils/format'

export const stateTone: Record<StudentState, BadgeTone> = { upcoming: 'neutral', open: 'brand', submitted: 'warning', evaluated: 'success', overdue: 'danger', closed: 'neutral' }

export function StudentAssignmentsPage() {
  const { data, loading, error } = useAsyncData(listMyAssignments, [])
  const [track, setTrack] = useState('all')
  const [status, setStatus] = useState('all')
  const items = useMemo(() => (data ?? []).map((x) => ({ ...x, state: studentState(x.assignment, x.submission) })), [data])
  const tracks = useMemo(() => [...new Map(items.map((x) => [x.assignment.trackId, x.assignment.trackTitle])).entries()], [items])
  const shown = items.filter((x) => (track === 'all' || x.assignment.trackId === track) && (status === 'all' || x.state === status))

  return (
    <>
      <PageHeader title="Assignments" description="Assignments of the tracks you are enrolled in." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <FormField label="Track"><Select value={track} onChange={(e) => setTrack(e.target.value)} aria-label="Filter by track" options={[{ value: 'all', label: 'All tracks' }, ...tracks.map(([id, t]) => ({ value: id, label: t }))]} /></FormField>
        <FormField label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" options={[{ value: 'all', label: 'All' }, ...(Object.keys(STUDENT_STATE_LABEL) as StudentState[]).map((k) => ({ value: k, label: STUDENT_STATE_LABEL[k] }))]} /></FormField>
      </div>
      {error && <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      {loading ? <Skeleton className="h-32 w-full" /> : shown.length === 0 ? (
        <Card><EmptyState icon={<ClipboardIcon width={24} height={24} />} title="No assignments" description={items.length === 0 ? 'Nothing has been published in your tracks yet.' : 'No assignment matches the filters.'} /></Card>
      ) : (
        <ul className="space-y-3">
          {shown.map(({ assignment: a, submission: s, state }) => (
            <li key={a.id} data-testid="student-assignment">
              <Link to={`/student/assignments/${a.id}`} className="block">
                <Card><CardBody>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={stateTone[state]}>{STUDENT_STATE_LABEL[state]}</Badge>
                    <h3 className="font-semibold text-fg">{a.title}</h3>
                  </div>
                  <p className="mt-1 text-sm text-fg-muted">{a.trackTitle} · {a.dueAt ? `deadline ${formatDateTime(a.dueAt)}` : 'no deadline'}{s?.evaluated ? ` · grade ${s.score}/${a.maxScore}` : ''}</p>
                </CardBody></Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
