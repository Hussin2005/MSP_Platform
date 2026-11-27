import { useMemo, useState } from 'react'
import { BookIcon, CalendarCheckIcon, PlusIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, Dialog, EmptyState, FormField, Input, Select, Skeleton, Tabs, Textarea } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import {
  addFileMaterial, addLinkMaterial, createSession, deleteMaterial, deleteSession, listMaterials, listSessions,
  reorderSessions, setSessionStatus, updateMaterial, updateSession, type Material, type Session,
} from '@/services/content'
import { formatDate } from '@/utils/format'
import { ACCEPTED_EXTENSIONS, MATERIAL_TYPE_LABEL, validateFile, validateLink } from '@/utils/materials'
import { MaterialItem } from './MaterialItem'

const pad = (n: number) => String(n).padStart(2, '0')
/** ISO timestamp -> value for <input type="datetime-local"> in the viewer's time zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export function formatWhen(s: { startsAt: string; endsAt: string | null }): string {
  const start = new Date(s.startsAt)
  const t = (d: Date) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d)
  return `${formatDate(start)}, ${t(start)}${s.endsAt ? ` to ${t(new Date(s.endsAt))}` : ''}`
}

/** Sessions and materials of one track, for the track's instructors and admins. Access is enforced by the database. */
export function TrackContentManager({ trackId, trackTitle }: { trackId: string; trackTitle: string }) {
  const sessions = useAsyncData(() => listSessions(trackId), [trackId])
  const materials = useAsyncData(() => listMaterials(trackId), [trackId])
  const reloadAll = () => Promise.all([sessions.reload(), materials.reload()])
  return (
    <Tabs
      defaultId="sessions"
      items={[
        { id: 'sessions', label: `Sessions${sessions.data ? ` (${sessions.data.length})` : ''}`, content: <SessionsTab trackId={trackId} sessions={sessions} materials={materials} reload={reloadAll} /> },
        { id: 'materials', label: `Materials${materials.data ? ` (${materials.data.length})` : ''}`, content: <MaterialsTab trackId={trackId} trackTitle={trackTitle} sessions={sessions.data ?? []} materials={materials} reload={reloadAll} /> },
      ]}
    />
  )
}

type Loaded<T> = { data: T | null; error: string | null; loading: boolean }

// ---------------------------------------------------------------------------------------------------------------
function SessionsTab({ trackId, sessions, materials, reload }: { trackId: string; sessions: Loaded<Session[]>; materials: Loaded<Material[]>; reload: () => Promise<unknown> }) {
  const { toast } = useToast()
  const [editing, setEditing] = useState<{ session: Session | null } | null>(null)
  const [removing, setRemoving] = useState<Session | null>(null)
  const [busy, setBusy] = useState(false)
  const list = sessions.data ?? []
  const countFor = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of materials.data ?? []) if (x.sessionId) m.set(x.sessionId, (m.get(x.sessionId) ?? 0) + 1)
    return m
  }, [materials.data])

  async function move(index: number, delta: -1 | 1) {
    const ids = list.map((s) => s.id)
    const j = index + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    setBusy(true)
    try {
      await reorderSessions(trackId, ids)
      await reload()
    } catch (e) {
      toast({ title: 'Could not reorder', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function toggleArchive(s: Session) {
    setBusy(true)
    try {
      await setSessionStatus(s.id, s.status === 'active' ? 'archived' : 'active')
      toast({ title: s.status === 'active' ? 'Session archived. Students no longer see it.' : 'Session is active again', tone: 'success' })
      await reload()
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">Create as many sessions as you need. Students see them in this order.</p>
        <Button onClick={() => setEditing({ session: null })} data-testid="new-session"><PlusIcon width={16} height={16} /> New session</Button>
      </div>
      {sessions.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{sessions.error}</p>}
      {sessions.loading && !sessions.data ? (
        <Skeleton className="h-28 w-full" />
      ) : list.length === 0 ? (
        <Card><EmptyState icon={<CalendarCheckIcon width={24} height={24} />} title="No sessions yet" description="Add the first session of this track." /></Card>
      ) : (
        <ol className="space-y-3">
          {list.map((s, i) => (
            <li key={s.id}>
              <Card>
                <CardBody>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="brand">Session {s.sessionNumber}</Badge>
                        {s.status === 'archived' && <Badge tone="warning">Archived</Badge>}
                        <h3 className="font-semibold text-fg">{s.title}</h3>
                      </div>
                      <p className="mt-1 text-sm text-fg-muted">{formatWhen(s)}</p>
                      {s.description && <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{s.description}</p>}
                      <p className="mt-1 text-xs text-fg-muted">{countFor.get(s.id) ?? 0} material(s) · updated {formatDate(s.updatedAt)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button size="sm" variant="ghost" aria-label={`Move ${s.title} up`} disabled={busy || i === 0} onClick={() => void move(i, -1)}>Up</Button>
                      <Button size="sm" variant="ghost" aria-label={`Move ${s.title} down`} disabled={busy || i === list.length - 1} onClick={() => void move(i, 1)}>Down</Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing({ session: s })}>Edit</Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void toggleArchive(s)}>{s.status === 'active' ? 'Archive' : 'Unarchive'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(s)}>Delete</Button>
                    </div>
                  </div>
                </CardBody>
              </Card>
            </li>
          ))}
        </ol>
      )}
      {editing && <SessionDialog trackId={trackId} session={editing.session} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload() }} />}
      {removing && <DeleteSessionDialog session={removing} materialCount={countFor.get(removing.id) ?? 0} onClose={() => setRemoving(null)} onDone={async () => { setRemoving(null); await reload() }} />}
    </div>
  )
}

function SessionDialog({ trackId, session, onClose, onSaved }: { trackId: string; session: Session | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useToast()
  const [title, setTitle] = useState(session?.title ?? '')
  const [description, setDescription] = useState(session?.description ?? '')
  const [starts, setStarts] = useState(toLocalInput(session?.startsAt ?? null))
  const [ends, setEnds] = useState(toLocalInput(session?.endsAt ?? null))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!title.trim()) return setError('Give the session a title.')
    if (!starts) return setError('Choose the date and start time.')
    if (ends && new Date(ends) <= new Date(starts)) return setError('The end time must be after the start time.')
    setError(null)
    setBusy(true)
    try {
      const input = { title, description, startsAt: new Date(starts).toISOString(), endsAt: ends ? new Date(ends).toISOString() : null }
      if (session) await updateSession(session.id, input)
      else await createSession(trackId, input)
      toast({ title: session ? 'Session updated' : 'Session created', tone: 'success' })
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the session')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} title={session ? `Edit session ${session.sessionNumber}` : 'New session'}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} loading={busy}>{session ? 'Save' : 'Create session'}</Button></>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <FormField label="Title" required><Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-autofocus /></FormField>
        <FormField label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} /></FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Starts" required><Input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} /></FormField>
          <FormField label="Ends (optional)"><Input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} /></FormField>
        </div>
        {!session && <p className="text-xs text-fg-muted">The session gets the next number automatically. You can reorder sessions afterwards.</p>}
      </div>
    </Dialog>
  )
}

function DeleteSessionDialog({ session, materialCount, onClose, onDone }: { session: Session; materialCount: number; onClose: () => void; onDone: () => Promise<void> }) {
  const { toast } = useToast()
  const [mode, setMode] = useState<'keep' | 'delete'>('keep')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run() {
    setBusy(true)
    setError(null)
    try {
      const r = await deleteSession(session.id, materialCount > 0 ? mode : 'refuse')
      toast({ title: 'Session deleted', description: r.filesNotRemoved > 0 ? `${r.filesNotRemoved} file(s) could not be removed from storage. They stay private.` : undefined, tone: 'success' })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the session')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} dismissible={!busy} size="sm" title={`Delete session ${session.sessionNumber}?`} description={session.title}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="danger" onClick={() => void run()} loading={busy}>Delete session</Button></>}>
      <div className="space-y-3">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <p className="text-sm text-fg-muted">A session with attendance records cannot be deleted. Archive it instead. Remaining sessions are renumbered.</p>
        {materialCount > 0 && (
          <FormField label={`This session has ${materialCount} material(s)`}>
            <Select value={mode} onChange={(e) => setMode(e.target.value as 'keep' | 'delete')} options={[{ value: 'keep', label: 'Keep them on the track' }, { value: 'delete', label: 'Delete them and their files' }]} />
          </FormField>
        )}
      </div>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------------------------------------------
function MaterialsTab({ trackId, trackTitle, sessions, materials, reload }: { trackId: string; trackTitle: string; sessions: Session[]; materials: Loaded<Material[]>; reload: () => Promise<unknown> }) {
  const { toast } = useToast()
  const [editing, setEditing] = useState<{ material: Material | null } | null>(null)
  const [removing, setRemoving] = useState<Material | null>(null)
  const [busy, setBusy] = useState(false)
  const list = materials.data ?? []
  const groups = useMemo(() => {
    const trackLevel = list.filter((m) => !m.sessionId)
    const bySession = sessions.map((s) => ({ session: s, items: list.filter((m) => m.sessionId === s.id) })).filter((g) => g.items.length > 0)
    return { trackLevel, bySession }
  }, [list, sessions])

  async function confirmRemove() {
    if (!removing) return
    setBusy(true)
    try {
      const r = await deleteMaterial(removing)
      toast({ title: 'Material deleted', description: r.fileRemoved ? undefined : 'The file could not be removed from storage. It stays private.', tone: r.fileRemoved ? 'success' : 'warning' })
      setRemoving(null)
      await reload()
    } catch (e) {
      toast({ title: 'Could not delete', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const rowActions = (m: Material) => (
    <>
      <Button size="sm" variant="ghost" onClick={() => setEditing({ material: m })}>Edit</Button>
      <Button size="sm" variant="ghost" onClick={() => setRemoving(m)}>Delete</Button>
    </>
  )

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">Attach files and links to a session, or to the whole track.</p>
        <Button onClick={() => setEditing({ material: null })} data-testid="new-material"><PlusIcon width={16} height={16} /> Add material</Button>
      </div>
      {materials.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{materials.error}</p>}
      {materials.loading && !materials.data ? (
        <Skeleton className="h-28 w-full" />
      ) : list.length === 0 ? (
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No materials yet" description={`Add slides, documents or recordings for ${trackTitle}.`} /></Card>
      ) : (
        <>
          {groups.trackLevel.length > 0 && (
            <Card>
              <CardHeader title="Track materials" description="Not tied to a specific session." />
              <CardBody><ul className="divide-y divide-border">{groups.trackLevel.map((m) => <MaterialItem key={m.id} material={m} showDraft actions={rowActions(m)} />)}</ul></CardBody>
            </Card>
          )}
          {groups.bySession.map(({ session, items }) => (
            <Card key={session.id}>
              <CardHeader title={`Session ${session.sessionNumber}: ${session.title}`} />
              <CardBody><ul className="divide-y divide-border">{items.map((m) => <MaterialItem key={m.id} material={m} showDraft actions={rowActions(m)} />)}</ul></CardBody>
            </Card>
          ))}
        </>
      )}
      <p className="text-xs text-fg-muted">Stored files are private: only enrolled students and the track staff can open them, through short-lived links. YouTube and OneDrive links are controlled by their owners, so anyone who has the link may be able to open it.</p>
      {editing && <MaterialDialog trackId={trackId} sessions={sessions} material={editing.material} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload() }} />}
      <ConfirmDialog open={removing !== null} title="Delete this material?" description={removing ? `${removing.title}${removing.storagePath ? ' and its file will be deleted.' : ' will be removed.'}` : ''} confirmLabel="Delete" destructive loading={busy} onConfirm={() => void confirmRemove()} onCancel={() => setRemoving(null)} />
    </div>
  )
}

type Kind = 'file' | 'youtube' | 'onedrive' | 'external_link'

function MaterialDialog({ trackId, sessions, material, onClose, onSaved }: { trackId: string; sessions: Session[]; material: Material | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useToast()
  const editingLink = material && material.url ? (material.type as Kind) : null
  const [kind, setKind] = useState<Kind>(editingLink ?? 'file')
  const [title, setTitle] = useState(material?.title ?? '')
  const [description, setDescription] = useState(material?.description ?? '')
  const [sessionId, setSessionId] = useState(material?.sessionId ?? '')
  const [published, setPublished] = useState(material?.isPublished ?? true)
  const [url, setUrl] = useState(material?.url ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const isEdit = material !== null
  const fileEdit = isEdit && !!material.storagePath

  function pickFile(f: File | null) {
    setFile(f)
    if (!f) return setError(null)
    const c = validateFile(f)
    setError(c.ok ? null : c.error)
    if (c.ok && !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, ''))
  }

  async function save() {
    if (!title.trim()) return setError('Give the material a title.')
    const meta = { title, description, sessionId: sessionId || null, isPublished: published }
    if (!fileEdit && kind !== 'file') {
      const bad = validateLink(kind, url)
      if (bad) return setError(bad)
    }
    if (!isEdit && kind === 'file') {
      if (!file) return setError('Choose a file to upload.')
      const c = validateFile(file)
      if (!c.ok) return setError(c.error)
    }
    setError(null)
    setBusy(true)
    try {
      if (isEdit) await updateMaterial(material.id, meta, fileEdit || kind === 'file' ? undefined : { type: kind as 'youtube' | 'onedrive' | 'external_link', url })
      else if (kind === 'file') await addFileMaterial(trackId, meta, file!)
      else await addLinkMaterial(trackId, meta, kind, url)
      toast({ title: isEdit ? 'Material updated' : 'Material added', tone: 'success' })
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the material')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} title={isEdit ? 'Edit material' : 'Add material'}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} loading={busy}>{isEdit ? 'Save' : file ? 'Upload' : 'Add'}</Button></>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {!isEdit && (
          <FormField label="Type">
            <Select value={kind} onChange={(e) => { setKind(e.target.value as Kind); setError(null) }}
              options={[{ value: 'file', label: 'Upload a file (PDF, PowerPoint, Word, ...)' }, { value: 'youtube', label: MATERIAL_TYPE_LABEL.youtube }, { value: 'onedrive', label: MATERIAL_TYPE_LABEL.onedrive }, { value: 'external_link', label: MATERIAL_TYPE_LABEL.external_link }]} />
          </FormField>
        )}
        {!isEdit && kind === 'file' && (
          <FormField label="File" hint="Up to 50 MB. For long recordings use a YouTube or OneDrive link.">
            <input type="file" accept={ACCEPTED_EXTENSIONS} onChange={(e) => pickFile(e.target.files?.[0] ?? null)} className="block w-full text-sm text-fg file:me-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-brand-soft-fg" />
          </FormField>
        )}
        {kind !== 'file' && !fileEdit && (
          <FormField label="Link" hint={kind === 'youtube' ? 'Anyone with a YouTube link can watch it, even if the video is unlisted.' : 'The link owner controls who can open it. It is not private to this track.'}>
            <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </FormField>
        )}
        <FormField label="Title" required><Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></FormField>
        <FormField label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} /></FormField>
        <FormField label="Belongs to">
          <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)} options={[{ value: '', label: 'The whole track (no session)' }, ...sessions.map((s) => ({ value: s.id, label: `Session ${s.sessionNumber}: ${s.title}` }))]} />
        </FormField>
        <label className="flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} /> Visible to students
        </label>
      </div>
    </Dialog>
  )
}
