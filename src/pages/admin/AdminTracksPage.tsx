import { useState } from 'react'
import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, Dialog, EmptyState, FormField, Input, Select, type BadgeTone } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import {
  assignInstructor, createTrack, decideRequest, getTrackDescription, getTrackStats, listAssignableInstructors, listPendingRequests,
  listTrackInstructors, unassignInstructor, updateTrack, type TrackStats, type TrackStatus,
} from '@/services/tracks'
import { formatDate } from '@/utils/format'

const statusTone: Record<TrackStatus, BadgeTone> = { draft: 'neutral', published: 'success', archived: 'warning' }
const statusOptions: { value: TrackStatus; label: string }[] = [
  { value: 'draft', label: 'Draft (hidden)' },
  { value: 'published', label: 'Published (students can request)' },
  { value: 'archived', label: 'Archived' },
]

interface Editing { id: string | null; title: string; description: string; status: TrackStatus }

export function AdminTracksPage() {
  const { toast } = useToast()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [archive, setArchive] = useState<TrackStats | null>(null)
  const [staffing, setStaffing] = useState<TrackStats | null>(null)
  const stats = useAsyncData(getTrackStats, [])
  const requests = useAsyncData(listPendingRequests, [])

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ title: success, tone: 'success' })
      await Promise.all([stats.reload(), requests.reload()])
      return true
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function openEdit(t: TrackStats) {
    setFormError(null)
    try {
      setEditing({ id: t.trackId, title: t.title, description: await getTrackDescription(t.trackId), status: t.status })
    } catch (e) {
      toast({ title: 'Could not load the track', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    }
  }

  async function save() {
    if (!editing) return
    const title = editing.title.trim()
    if (!title) return setFormError('Enter a track title')
    setFormError(null)
    const ok = await run(
      () => (editing.id ? updateTrack(editing.id, { title, description: editing.description.trim(), status: editing.status }) : createTrack(title, editing.description.trim(), editing.status)),
      editing.id ? 'Track updated' : 'Track created',
    )
    if (ok) setEditing(null)
  }

  return (
    <>
      <PageHeader
        title="Tracks"
        description="A track is the main learning unit: its own instructors, students, sessions, materials, assignments and attendance."
        actions={<Button onClick={() => { setFormError(null); setEditing({ id: null, title: '', description: '', status: 'draft' }) }}>New track</Button>}
      />
      {stats.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{stats.error}</p>}
      <Card>
        <DataTable
          caption="Tracks"
          loading={stats.loading}
          rows={stats.data ?? []}
          rowKey={(t) => t.trackId}
          emptyTitle="No tracks yet"
          emptyDescription="Create the first track."
          columns={[
            { key: 'title', header: 'Track', cell: (t) => <span className="font-medium text-fg">{t.title}</span> },
            { key: 'status', header: 'Status', cell: (t) => <Badge tone={statusTone[t.status]} className="capitalize">{t.status}</Badge> },
            { key: 'ins', header: 'Instructors', cell: (t) => t.instructors },
            { key: 'stu', header: 'Students', cell: (t) => t.students },
            { key: 'ses', header: 'Sessions', cell: (t) => t.sessions },
            { key: 'asg', header: 'Assignments', cell: (t) => t.assignments },
            { key: 'att', header: 'Attendance', cell: (t) => (t.attendanceRate === null ? '-' : `${t.attendanceRate}%`) },
            { key: 'pts', header: 'Points', cell: (t) => t.totalPoints },
            {
              key: 'act',
              header: '',
              align: 'end',
              cell: (t) => (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setStaffing(t)}>Instructors</Button>
                  <Button size="sm" variant="ghost" onClick={() => void openEdit(t)}>Edit</Button>
                  {t.status !== 'archived' && <Button size="sm" variant="ghost" onClick={() => setArchive(t)}>Archive</Button>}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Card className="mt-6">
        <CardHeader title="Pending enrollment requests" description="Students get access to a track only after you approve." />
        {requests.error && <p role="alert" className="px-4 pb-3 text-sm text-danger">{requests.error}</p>}
        <DataTable
          caption="Pending requests"
          loading={requests.loading}
          rows={requests.data ?? []}
          rowKey={(r) => r.id}
          emptyTitle="No pending requests"
          columns={[
            { key: 'stu', header: 'Student', cell: (r) => <span className="font-medium text-fg">{r.studentName}</span> },
            { key: 'trk', header: 'Track', cell: (r) => r.trackTitle },
            { key: 'date', header: 'Requested', cell: (r) => formatDate(r.createdAt) },
            {
              key: 'act',
              header: '',
              align: 'end',
              cell: (r) => (
                <div className="flex justify-end gap-1">
                  <Button size="sm" disabled={busy} onClick={() => void run(() => decideRequest(r.id, true), 'Request approved')}>Approve</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => decideRequest(r.id, false), 'Request rejected')}>Reject</Button>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit track' : 'New track'}
        dismissible={!busy}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void save()} loading={busy}>Save</Button>
          </>
        }
      >
        {editing && (
          <div className="space-y-4">
            <FormField label="Title" required>
              <Input data-autofocus value={editing.title} maxLength={200} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </FormField>
            <FormField label="Description">
              <Input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </FormField>
            <FormField label="Status">
              <Select value={editing.status} options={statusOptions} onChange={(e) => setEditing({ ...editing, status: e.target.value as TrackStatus })} />
            </FormField>
            {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={archive !== null}
        title="Archive this track?"
        description={archive ? `${archive.title} disappears from the catalog. Students, sessions and history are kept.` : ''}
        confirmLabel="Archive"
        destructive
        loading={busy}
        onCancel={() => setArchive(null)}
        onConfirm={async () => {
          if (archive) await run(() => updateTrack(archive.trackId, { status: 'archived' }), 'Track archived')
          setArchive(null)
        }}
      />

      {staffing && <InstructorsDialog track={staffing} onClose={() => { setStaffing(null); void stats.reload() }} />}
    </>
  )
}

function InstructorsDialog({ track, onClose }: { track: TrackStats; onClose: () => void }) {
  const { toast } = useToast()
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const assigned = useAsyncData(() => listTrackInstructors(track.trackId), [track.trackId])
  const available = useAsyncData(listAssignableInstructors, [track.trackId])

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ title: success, tone: 'success' })
      setPick('')
      await Promise.all([assigned.reload(), available.reload()])
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} title={`Instructors of ${track.title}`} description="A track can have several instructors. An instructor can teach only one track." footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        {assigned.data && assigned.data.length === 0 ? (
          <EmptyState icon={<BookIcon width={24} height={24} />} title="No instructors yet" />
        ) : (
          <ul className="divide-y divide-border">
            {(assigned.data ?? []).map((i) => (
              <li key={i.instructorId} className="flex items-center justify-between py-2">
                <span className="text-fg">{i.name}</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => unassignInstructor(track.trackId, i.instructorId), 'Instructor removed from the track')}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <FormField label="Add an instructor without a track" className="flex-1">
            <Select
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              placeholder={(available.data ?? []).length === 0 ? 'No free instructors' : 'Choose an instructor'}
              options={(available.data ?? []).map((i) => ({ value: i.id, label: i.name }))}
            />
          </FormField>
          <Button disabled={!pick || busy} loading={busy} onClick={() => void run(() => assignInstructor(track.trackId, pick), 'Instructor assigned')}>Assign</Button>
        </div>
      </div>
    </Dialog>
  )
}
