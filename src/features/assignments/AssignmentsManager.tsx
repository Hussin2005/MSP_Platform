import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardIcon, PlusIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, Checkbox, ConfirmDialog, Dialog, EmptyState, FormField, Input, Select, Skeleton, SortSelect, Textarea, type BadgeTone } from '@/components/ui'
import { toLocalInput } from '@/features/content/TrackContentManager'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { sortRows } from '@/lib/sort'
import {
  addAttachment, createAssignment, deleteAssignment, listAssignments, listAttachments, removeAttachment, setAssignmentStatus,
  submissionCounts, updateAssignment, type Assignment, type AssignmentInput,
} from '@/services/assignments'
import { listSessions } from '@/services/content'
import {
  ALL_EXTENSIONS, ASSIGNMENT_STATUS_LABEL, DEFAULT_EXTENSIONS, SUBMISSION_TYPE_LABEL, validateAssignmentFile, type AssignmentStatus, type SubmissionType,
} from '@/utils/assignments'
import { formatDateTime } from '@/utils/format'
import { formatBytes } from '@/utils/materials'

const statusTone: Record<AssignmentStatus, BadgeTone> = { draft: 'neutral', published: 'success', closed: 'warning', archived: 'neutral' }

/** Assignments of one track for its instructors and admins. Access is enforced by the database. */
export function AssignmentsManager({ trackId, basePath }: { trackId: string; basePath: string }) {
  const { toast } = useToast()
  const list = useAsyncData(async () => {
    const items = await listAssignments(trackId)
    const counts = await submissionCounts(items.map((a) => a.id))
    return { items, counts }
  }, [trackId])
  const sessions = useAsyncData(() => listSessions(trackId), [trackId])
  const [editing, setEditing] = useState<{ assignment: Assignment | null } | null>(null)
  const [removing, setRemoving] = useState<Assignment | null>(null)
  const [busy, setBusy] = useState(false)

  async function setStatus(a: Assignment, status: AssignmentStatus, message: string) {
    setBusy(true)
    try {
      await setAssignmentStatus(a.id, status)
      toast({ title: message, tone: 'success' })
      await list.reload()
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  async function confirmDelete() {
    if (!removing) return
    setBusy(true)
    try {
      await deleteAssignment(removing.id)
      toast({ title: 'Draft deleted', tone: 'success' })
      setRemoving(null)
      await list.reload()
    } catch (e) {
      toast({ title: 'Could not delete', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const [sortBy, setSortBy] = usePersistedState('assignments.sort', 'newest')
  const items = sortRows(list.data?.items ?? [], {
    newest: (a) => a.createdAt,
    deadline: (a) => a.dueAt,
    title: (a) => a.title,
    status: (a) => a.status,
  }, { key: sortBy, direction: sortBy === 'newest' ? 'desc' : 'asc' })
  const counts = list.data?.counts ?? {}
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">Create assignments for the track. A new assignment is published to students straight away unless you save it as a draft.</p>
        <div className="flex flex-wrap items-center gap-3">
          <SortSelect value={sortBy} onChange={setSortBy} options={[{ value: 'newest', label: 'Newest created first' }, { value: 'deadline', label: 'Deadline soonest' }, { value: 'title', label: 'Title A to Z' }, { value: 'status', label: 'Status' }]} />
          <Button onClick={() => setEditing({ assignment: null })} data-testid="new-assignment"><PlusIcon width={16} height={16} /> New assignment</Button>
        </div>
      </div>
      {list.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{list.error}</p>}
      {list.loading && !list.data ? <Skeleton className="h-28 w-full" /> : items.length === 0 ? (
        <Card><EmptyState icon={<ClipboardIcon width={24} height={24} />} title="No assignments yet" description="Create the first assignment of this track." /></Card>
      ) : (
        <ul className="space-y-3">
          {items.map((a) => {
            const c = counts[a.id] ?? { total: 0, evaluated: 0 }
            const session = (sessions.data ?? []).find((s) => s.id === a.sessionId)
            return (
              <li key={a.id} data-testid="assignment-card">
                <Card>
                  <CardBody>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={statusTone[a.status]}>{ASSIGNMENT_STATUS_LABEL[a.status]}</Badge>
                          {session && <Badge tone="brand">Session {session.sessionNumber}</Badge>}
                          <h3 className="font-semibold text-fg">{a.title}</h3>
                        </div>
                        <p className="mt-1 text-sm text-fg-muted">
                          {a.dueAt ? `Deadline ${formatDateTime(a.dueAt)}` : 'No deadline'} · max grade {a.maxScore}{a.maxPoints > 0 ? ` · ${a.maxPoints} points` : ''}
                          {a.startsAt ? ` · opens ${formatDateTime(a.startsAt)}` : ''}
                        </p>
                        <p className="mt-1 text-xs text-fg-muted">{c.total} submission(s), {c.evaluated} evaluated · accepts {a.submissionTypes.map((t) => SUBMISSION_TYPE_LABEL[t].toLowerCase()).join(', ')}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Link to={`${basePath}/${a.id}`}><Button size="sm" variant="secondary">Submissions</Button></Link>
                        <Button size="sm" variant="ghost" onClick={() => setEditing({ assignment: a })}>Edit</Button>
                        {a.status === 'draft' && <Button size="sm" disabled={busy} onClick={() => void setStatus(a, 'published', 'Published. Students were notified.')}>Publish</Button>}
                        {a.status === 'published' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(a, 'closed', 'Closed. Students can no longer submit.')}>Close</Button>}
                        {a.status === 'closed' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(a, 'published', 'Reopened for submissions')}>Reopen</Button>}
                        {a.status === 'archived' ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(a, 'closed', 'Moved back to closed')}>Restore</Button>
                          : a.status !== 'draft' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(a, 'archived', 'Archived. Students no longer see it.')}>Archive</Button>}
                        {a.status === 'draft' && <Button size="sm" variant="ghost" onClick={() => setRemoving(a)}>Delete</Button>}
                      </div>
                    </div>
                  </CardBody>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
      {editing && <AssignmentDialog trackId={trackId} sessions={sessions.data ?? []} assignment={editing.assignment} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await list.reload() }} />}
      <ConfirmDialog open={removing !== null} title="Delete this draft?" description={removing ? `${removing.title} and its attachments will be deleted. Published assignments cannot be deleted, archive them instead.` : ''} confirmLabel="Delete" destructive loading={busy} onConfirm={() => void confirmDelete()} onCancel={() => setRemoving(null)} />
    </div>
  )
}

function AssignmentDialog({ trackId, sessions, assignment, onClose, onSaved }: {
  trackId: string; sessions: { id: string; title: string; sessionNumber: number }[]; assignment: Assignment | null; onClose: () => void; onSaved: () => Promise<void>
}) {
  const { toast } = useToast()
  const [title, setTitle] = useState(assignment?.title ?? '')
  const [description, setDescription] = useState(assignment?.description ?? '')
  const [instructions, setInstructions] = useState(assignment?.instructions ?? '')
  const [sessionId, setSessionId] = useState(assignment?.sessionId ?? '')
  const [starts, setStarts] = useState(toLocalInput(assignment?.startsAt ?? null))
  const [due, setDue] = useState(toLocalInput(assignment?.dueAt ?? null))
  const [maxScore, setMaxScore] = useState(String(assignment?.maxScore ?? 100))
  const [maxPoints, setMaxPoints] = useState(String(assignment?.maxPoints ?? 0))
  const [allowLate, setAllowLate] = useState(assignment?.allowLate ?? false)
  const [allowResub, setAllowResub] = useState(assignment?.allowResubmission ?? true)
  const [types, setTypes] = useState<SubmissionType[]>(assignment?.submissionTypes ?? ['file', 'text', 'link'])
  const [exts, setExts] = useState<string[]>(assignment?.allowedExtensions ?? DEFAULT_EXTENSIONS)
  const [pending, setPending] = useState<File[]>([])
  const [asDraft, setAsDraft] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const attachments = useAsyncData(() => (assignment ? listAttachments(assignment.id) : Promise.resolve([])), [assignment?.id])

  const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...list, v] : list.filter((x) => x !== v))

  function addPending(files: FileList | null) {
    if (!files) return
    const next: File[] = []
    for (const f of Array.from(files)) {
      const c = validateAssignmentFile(f)
      if (!c.ok) { setError(`${f.name}: ${c.error}`); return }
      next.push(f)
    }
    setError(null)
    if (assignment) {
      void (async () => {
        setBusy(true)
        try {
          for (const f of next) await addAttachment(assignment, f)
          await attachments.reload()
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Upload failed')
        } finally {
          setBusy(false)
        }
      })()
    } else {
      setPending((p) => [...p, ...next])
    }
  }

  async function save() {
    if (!title.trim()) return setError('Give the assignment a title.')
    const ms = Number(maxScore)
    const mp = Number(maxPoints)
    if (!Number.isFinite(ms) || ms <= 0 || ms > 9999) return setError('The maximum grade must be a number above 0.')
    if (!Number.isInteger(mp) || mp < 0 || mp > 10000) return setError('Maximum points must be a whole number from 0 up.')
    if (types.length === 0) return setError('Choose at least one way students can submit.')
    if (types.includes('file') && exts.length === 0) return setError('Choose at least one allowed file type.')
    if (starts && due && new Date(due) <= new Date(starts)) return setError('The deadline must be after the start date.')
    setError(null)
    setBusy(true)
    try {
      const input: AssignmentInput = {
        title, description, instructions, sessionId: sessionId || null,
        startsAt: starts ? new Date(starts).toISOString() : null, dueAt: due ? new Date(due).toISOString() : null,
        maxScore: ms, maxPoints: mp, allowLate, allowResubmission: allowResub, submissionTypes: types, allowedExtensions: exts.length ? exts : DEFAULT_EXTENSIONS,
      }
      if (assignment) {
        await updateAssignment(assignment.id, input)
      } else {
        const id = await createAssignment(trackId, input)
        try {
          for (const f of pending) await addAttachment({ id, trackId }, f)
          if (!asDraft) await setAssignmentStatus(id, 'published')
        } catch (e) {
          toast({ title: asDraft ? 'Could not save the draft' : 'Saved as a draft, not published', description: e instanceof Error ? e.message : undefined, tone: 'error' })
          await onSaved()
          return
        }
      }
      toast({
        title: assignment ? 'Assignment updated' : asDraft ? 'Saved as a draft. Students cannot see it yet.' : 'Assignment published. Students were notified.',
        tone: 'success',
      })
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the assignment')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} size="lg" title={assignment ? 'Edit assignment' : 'New assignment'}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} loading={busy}>{assignment ? 'Save' : asDraft ? 'Save draft' : 'Publish'}</Button></>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <FormField label="Title" required><Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-autofocus aria-label="Title" /></FormField>
        <FormField label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} aria-label="Description" /></FormField>
        <FormField label="Instructions"><Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={4} aria-label="Instructions" /></FormField>
        <FormField label="Session (optional)" hint="Leave empty for an assignment of the whole track.">
          <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)} aria-label="Session"
            options={[{ value: '', label: 'Whole track' }, ...sessions.map((s) => ({ value: s.id, label: `Session ${s.sessionNumber}: ${s.title}` }))]} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Opens (optional)" hint="Students see a published assignment as upcoming until this time."><Input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} /></FormField>
          <FormField label="Deadline (optional)"><Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></FormField>
          <FormField label="Maximum grade" required><Input type="number" min={1} step="0.5" value={maxScore} onChange={(e) => setMaxScore(e.target.value)} aria-label="Maximum grade" /></FormField>
          <FormField label="Maximum points" hint="Points a full grade is worth. 0 means no points."><Input type="number" min={0} step={1} value={maxPoints} onChange={(e) => setMaxPoints(e.target.value)} aria-label="Maximum points" /></FormField>
        </div>
        {!assignment && (
          <div className="space-y-1">
            <Checkbox label="Save as draft (students will not see it until you publish)" checked={asDraft} onChange={(e) => setAsDraft(e.target.checked)} />
            <p className="text-xs text-fg-subtle">Leave it unticked to publish now. You can also publish a draft later from the assignments list.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Checkbox label="Allow late submissions" checked={allowLate} onChange={(e) => setAllowLate(e.target.checked)} />
          <Checkbox label="Students can replace their submission" checked={allowResub} onChange={(e) => setAllowResub(e.target.checked)} />
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-fg">Allowed submission formats</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {(['file', 'text', 'link'] as SubmissionType[]).map((t) => (
              <Checkbox key={t} label={SUBMISSION_TYPE_LABEL[t]} checked={types.includes(t)} onChange={(e) => setTypes(toggle(types, t, e.target.checked))} />
            ))}
          </div>
        </fieldset>
        {types.includes('file') && (
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-fg">Allowed file types (up to 25 MB each)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {ALL_EXTENSIONS.map((x) => <Checkbox key={x} label={`.${x}`} checked={exts.includes(x)} onChange={(e) => setExts(toggle(exts, x, e.target.checked))} />)}
            </div>
          </fieldset>
        )}
        <FormField label="Attachments for students" hint="Files are private. Only enrolled students and the track staff can open them.">
          <input type="file" multiple accept={ALL_EXTENSIONS.map((x) => '.' + x).join(',')} onChange={(e) => { addPending(e.target.files); e.target.value = '' }} aria-label="Add attachments" className="block w-full text-sm text-fg-muted file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-fg" />
        </FormField>
        <ul className="space-y-1 text-sm">
          {(attachments.data ?? []).map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2"><span className="truncate text-fg">{a.fileName}{a.sizeBytes ? ` · ${formatBytes(a.sizeBytes)}` : ''}</span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void removeAttachment(a).then(() => attachments.reload()).catch((e) => setError(e instanceof Error ? e.message : 'Could not remove'))}>Remove</Button></li>
          ))}
          {pending.map((f, i) => (
            <li key={i} className="flex items-center justify-between gap-2"><span className="truncate text-fg">{f.name} · {formatBytes(f.size)} (uploads when you save)</span>
              <Button size="sm" variant="ghost" onClick={() => setPending(pending.filter((_, j) => j !== i))}>Remove</Button></li>
          ))}
        </ul>
      </div>
    </Dialog>
  )
}
