import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookIcon, UserIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, ConfirmDialog, DataTable, Dialog, EmptyState, FormField, Input, Select, Textarea, type BadgeTone } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import {
  assignInstructor, createTrack, dropEnrollment, enrollStudent, getTrackDetails, getTrackStats,
  listAssignableInstructors, listEnrollableStudents, listTrackEnrollments, listTrackInstructors,
  trackImageUrl, unassignInstructor, updateTrack, uploadTrackImage, type TrackStats, type TrackStatus,
} from '@/services/tracks'
import { formatDate } from '@/utils/format'

const statusTone: Record<TrackStatus, BadgeTone> = { draft: 'neutral', published: 'success', closed: 'danger', archived: 'warning' }
const statusOptions: { value: TrackStatus; label: string }[] = [
  { value: 'draft', label: 'Draft (hidden)' },
  { value: 'published', label: 'Published (students can apply)' },
  { value: 'closed', label: 'Closed (students see it, no new applications)' },
  { value: 'archived', label: 'Archived' },
]

interface Editing {
  id: string | null
  title: string
  category: string
  description: string
  requirements: string
  status: TrackStatus
  imagePath: string | null
  imageFile: File | null
}

export function AdminTracksPage() {
  const { toast } = useToast()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [archive, setArchive] = useState<TrackStats | null>(null)
  const [staffing, setStaffing] = useState<TrackStats | null>(null)
  const [studentsOf, setStudentsOf] = useState<TrackStats | null>(null)
  const stats = useAsyncData(getTrackStats, [])

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ title: success, tone: 'success' })
      await stats.reload()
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
      const d = await getTrackDetails(t.trackId)
      setEditing({ id: t.trackId, title: t.title, category: d.category ?? '', description: d.description, requirements: d.requirements, status: t.status, imagePath: d.imagePath, imageFile: null })
    } catch (e) {
      toast({ title: 'Could not load the track', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    }
  }

  async function save() {
    if (!editing) return
    const title = editing.title.trim()
    if (!title) return setFormError('Enter a track title')
    if (editing.category.trim().length > 100) return setFormError('Keep the category under 100 characters.')
    if (editing.requirements.length > 2000) return setFormError('Keep the requirements under 2000 characters.')
    setFormError(null)
    const category = editing.category.trim() || null
    const ok = await run(
      async () => {
        const trackId = editing.id
          ? await updateTrack(editing.id, { title, category, description: editing.description.trim(), requirements: editing.requirements.trim(), status: editing.status }).then(() => editing.id!)
          : await createTrack(title, editing.description.trim(), editing.status, editing.requirements.trim(), category)
        if (editing.imageFile) {
          const path = await uploadTrackImage(trackId, editing.imageFile)
          await updateTrack(trackId, { image_path: path })
        }
      },
      editing.id ? 'Track updated' : 'Track created',
    )
    if (ok) setEditing(null)
  }

  return (
    <>
      <PageHeader
        title="Tracks"
        description="A track is the main learning unit: its own instructors, students, sessions, materials, assignments and attendance."
        actions={<Button onClick={() => { setFormError(null); setEditing({ id: null, title: '', category: '', description: '', requirements: '', status: 'draft', imagePath: null, imageFile: null }) }}>New track</Button>}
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
            { key: 'title', header: 'Track', sortValue: (t) => t.title,
              cell: (t) => <Link className="font-medium text-brand hover:underline" to={`/admin/tracks/${t.trackId}`}>{t.title}</Link> },
            { key: 'cat', header: 'Category', sortValue: (t) => t.category,
              cell: (t) => (t.category ? <Badge tone="brand">{t.category}</Badge> : <span className="text-fg-muted">-</span>) },
            { key: 'status', header: 'Status', sortValue: (t) => t.status,
              cell: (t) => <Badge tone={statusTone[t.status]} className="capitalize">{t.status}</Badge> },
            { key: 'ins', header: 'Instructors', align: 'end', sortValue: (t) => t.instructors, cell: (t) => t.instructors },
            { key: 'stu', header: 'Students', align: 'end', sortValue: (t) => t.students, cell: (t) => t.students },
            { key: 'ses', header: 'Sessions', align: 'end', sortValue: (t) => t.sessions, cell: (t) => t.sessions },
            { key: 'asg', header: 'Assignments', align: 'end', sortValue: (t) => t.assignments, cell: (t) => t.assignments },
            { key: 'att', header: 'Attendance', align: 'end', sortValue: (t) => t.attendanceRate, cell: (t) => (t.attendanceRate === null ? '-' : `${t.attendanceRate}%`) },
            { key: 'pts', header: 'Points', align: 'end', sortValue: (t) => t.totalPoints, cell: (t) => t.totalPoints },
            {
              key: 'act',
              header: '',
              align: 'end',
              cell: (t) => (
                <div className="flex justify-end gap-1">
                  <Link to={`/admin/tracks/${t.trackId}/content`}><Button size="sm" variant="ghost">Content</Button></Link>
                  <Link to={`/admin/tracks/${t.trackId}/assignments`}><Button size="sm" variant="ghost">Assignments</Button></Link>
                  <Button size="sm" variant="ghost" onClick={() => setStudentsOf(t)}>Students</Button>
                  <Button size="sm" variant="ghost" onClick={() => setStaffing(t)}>Instructors</Button>
                  <Button size="sm" variant="ghost" onClick={() => void openEdit(t)}>Edit</Button>
                  {t.status !== 'archived' && <Button size="sm" variant="ghost" onClick={() => setArchive(t)}>Archive</Button>}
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
            <FormField label="Category" hint="Groups the track under a section in the catalog and this list, e.g. OC, Creative, AC. Leave empty for no group.">
              <Input value={editing.category} maxLength={100} placeholder="OC, Creative, AC..." onChange={(e) => setEditing({ ...editing, category: e.target.value })} />
            </FormField>
            <FormField label="Description">
              <Textarea rows={3} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </FormField>
            <FormField label="Requirements" hint={`${editing.requirements.length}/2000. Shown to students in the catalog.`}>
              <Textarea rows={3} maxLength={2000} value={editing.requirements} onChange={(e) => setEditing({ ...editing, requirements: e.target.value })} />
            </FormField>
            <FormField label="Image" hint="PNG, JPEG or WebP, up to 5 MB. Shown in the student catalog.">
              <div className="space-y-2">
                {(editing.imagePath || editing.imageFile) && (
                  <img
                    src={editing.imageFile ? URL.createObjectURL(editing.imageFile) : trackImageUrl(editing.imagePath)}
                    alt="Track image"
                    className="h-24 w-auto rounded-md border border-border object-cover"
                  />
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="text-sm text-fg-muted file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-fg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null
                    if (f && f.size > 5 * 1024 * 1024) {
                      setFormError('The image must be 5 MB or smaller.')
                      e.target.value = ''
                      return
                    }
                    setFormError(null)
                    setEditing({ ...editing, imageFile: f })
                  }}
                />
              </div>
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
      {studentsOf && <StudentsDialog track={studentsOf} onClose={() => { setStudentsOf(null); void stats.reload() }} />}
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

function StudentsDialog({ track, onClose }: { track: TrackStats; onClose: () => void }) {
  const { toast } = useToast()
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const enrollments = useAsyncData(() => listTrackEnrollments(track.trackId), [track.trackId])
  const enrollable = useAsyncData(() => listEnrollableStudents(track.trackId), [track.trackId])

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ title: success, tone: 'success' })
      setPick('')
      await Promise.all([enrollments.reload(), enrollable.reload()])
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} title={`Students of ${track.title}`} description="Enrolled students. Adding or removing a student takes effect immediately and notifies them." footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        {enrollments.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{enrollments.error}</p>}
        {enrollments.data && enrollments.data.length === 0 ? (
          <EmptyState icon={<UserIcon width={24} height={24} />} title="No students yet" description="Students appear here when their application is accepted, or when you enroll them directly." />
        ) : (
          <ul className="divide-y divide-border">
            {(enrollments.data ?? []).map((s) => (
              <li key={s.studentId} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-fg">{s.fullName}</p>
                  <p className="truncate text-xs text-fg-muted">{s.email} · since {formatDate(s.enrolledAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={s.status === 'active' ? 'success' : s.status === 'completed' ? 'brand' : 'neutral'} className="capitalize">{s.status}</Badge>
                  {s.status === 'active' && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => dropEnrollment(track.trackId, s.studentId), `${s.fullName} removed from the track`)}>Remove</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {track.status !== 'archived' && (
          <div className="flex items-end gap-2">
            <FormField label="Enroll a student directly" className="flex-1">
              <Select
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                placeholder={(enrollable.data ?? []).length === 0 ? 'No students to add' : 'Choose a student'}
                options={(enrollable.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
              />
            </FormField>
            <Button disabled={!pick || busy} loading={busy} onClick={() => void run(() => enrollStudent(track.trackId, pick), 'Student enrolled')}>Enroll</Button>
          </div>
        )}
      </div>
    </Dialog>
  )
}
