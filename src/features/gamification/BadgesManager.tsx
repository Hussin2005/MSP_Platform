import { useState } from 'react'
import { PlusIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, DataTable, Dialog, FormField, Input, Select, Skeleton, Textarea, type Column } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackStudents } from '@/services/attendance'
import {
  awardBadge, deleteBadge, listBadgeAwards, listBadges, revokeBadge, saveBadge, searchStudents, type Badge as BadgeRow, type BadgeAward,
} from '@/services/gamification'
import { formatDate } from '@/utils/format'

const ICONS = ['🏅', '⭐', '🎓', '🤝', '🚀', '🔥', '💡', '🧠', '🏆', '🎯']

/** Badge definitions and awards. Admins define platform badges and track badges; instructors define their own track's. */
export function BadgesManager({ isAdmin, tracks, defaultTrackId }: { isAdmin: boolean; tracks: { id: string; title: string }[]; defaultTrackId?: string }) {
  const badges = useAsyncData(listBadges, [])
  const awards = useAsyncData(() => listBadgeAwards({ limit: 30 }), [])
  const [editing, setEditing] = useState<{ badge: BadgeRow | null } | null>(null)
  const [awarding, setAwarding] = useState<BadgeRow | null>(null)
  const [revoking, setRevoking] = useState<BadgeAward | null>(null)
  const [deleting, setDeleting] = useState<BadgeRow | null>(null)

  const columns: Column<BadgeRow>[] = [
    {
      key: 'name', header: 'Badge', sortValue: (b) => b.name,
      cell: (b) => (
        <div className="flex items-center gap-2">
          <span aria-hidden className="text-xl">{b.icon || '🏅'}</span>
          <div><p className="font-medium text-fg">{b.name}</p><p className="text-xs text-fg-muted">{b.code}</p></div>
        </div>
      ),
    },
    { key: 'criteria', header: 'Criteria', sortValue: (b) => b.criteria || b.description,
      cell: (b) => <span className="text-fg-muted">{b.criteria || b.description || '—'}</span> },
    { key: 'scope', header: 'Scope', sortValue: (b) => b.trackTitle ?? 'Platform-wide',
      cell: (b) => <Badge tone={b.trackId ? 'brand' : 'neutral'}>{b.trackTitle ?? 'Platform-wide'}</Badge> },
    { key: 'repeat', header: 'Repeatable', sortValue: (b) => b.isRepeatable,
      cell: (b) => (b.isRepeatable ? <Badge tone="warning">Yes</Badge> : <span className="text-fg-subtle">No</span>) },
    { key: 'awards', header: 'Awards', align: 'end', sortValue: (b) => b.awards, sortFirst: 'desc', cell: (b) => b.awards },
    { key: 'state', header: 'State', sortValue: (b) => b.isActive, cell: (b) => <Badge tone={b.isActive ? 'success' : 'neutral'}>{b.isActive ? 'Active' : 'Off'}</Badge> },
    {
      key: 'actions', header: '', align: 'end', cell: (b) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing({ badge: b })}>Edit</Button>
          <Button size="sm" variant="secondary" disabled={!b.isActive} onClick={() => setAwarding(b)}>Award</Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(b)}>Delete</Button>
        </div>
      ),
    },
  ]

  const awardColumns: Column<BadgeAward>[] = [
    { key: 'student', header: 'Student', sortValue: (a) => a.studentName,
      cell: (a) => <span className="font-medium text-fg">{a.studentName ?? 'Student'}</span> },
    { key: 'badge', header: 'Badge', sortValue: (a) => a.badgeName,
      cell: (a) => <span>{a.icon ? `${a.icon} ` : ''}{a.badgeName}</span> },
    { key: 'when', header: 'Awarded', sortValue: (a) => a.awardedAt, sortFirst: 'desc',
      cell: (a) => <span className="text-fg-muted">{formatDate(a.awardedAt)}{a.awardedByName ? ` · ${a.awardedByName}` : ''}</span> },
    { key: 'note', header: 'Note', sortValue: (a) => a.note, cell: (a) => <span className="text-fg-muted">{a.note ?? '—'}</span> },
    { key: 'actions', header: '', align: 'end', cell: (a) => <Button size="sm" variant="ghost" onClick={() => setRevoking(a)}>Revoke</Button> },
  ]

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Badges" description="A badge can be awarded once per student unless it is repeatable."
          action={<Button onClick={() => setEditing({ badge: null })} data-testid="new-badge"><PlusIcon width={16} height={16} /> New badge</Button>} />
        <CardBody>
          {badges.error && <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{badges.error}</p>}
          {badges.loading && !badges.data ? <Skeleton className="h-32 w-full" /> : (
            <DataTable columns={columns} rows={badges.data ?? []} rowKey={(b) => b.id} caption="Badge definitions" emptyTitle="No badges yet" emptyDescription="Create the first badge to recognise your students." />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Recent awards" description={`${awards.data?.length ?? 0} shown`} />
        <CardBody>
          {awards.error && <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{awards.error}</p>}
          <DataTable columns={awardColumns} rows={awards.data ?? []} rowKey={(a) => a.id} caption="Badge awards" loading={awards.loading && !awards.data}
            emptyTitle="No badges awarded yet" />
        </CardBody>
      </Card>

      {editing && <BadgeDialog badge={editing.badge} isAdmin={isAdmin} tracks={tracks} defaultTrackId={defaultTrackId}
        onClose={() => setEditing(null)} onDone={async () => { setEditing(null); await badges.reload() }} />}
      {awarding && <AwardBadgeDialog badge={awarding} isAdmin={isAdmin} tracks={tracks}
        onClose={() => setAwarding(null)} onDone={async () => { setAwarding(null); await Promise.all([awards.reload(), badges.reload()]) }} />}
      {deleting && <DeleteBadgeDialog badge={deleting} onClose={() => setDeleting(null)}
        onDone={async () => { setDeleting(null); await Promise.all([badges.reload(), awards.reload()]) }} />}
      {revoking && <RevokeDialog award={revoking} onClose={() => setRevoking(null)} onDone={async () => { setRevoking(null); await Promise.all([awards.reload(), badges.reload()]) }} />}
    </div>
  )
}

function BadgeDialog({ badge, isAdmin, tracks, defaultTrackId, onClose, onDone }: {
  badge: BadgeRow | null; isAdmin: boolean; tracks: { id: string; title: string }[]; defaultTrackId?: string
  onClose: () => void; onDone: () => Promise<void>
}) {
  const [name, setName] = useState(badge?.name ?? '')
  const [description, setDescription] = useState(badge?.description ?? '')
  const [criteria, setCriteria] = useState(badge?.criteria ?? '')
  const [icon, setIcon] = useState(badge?.icon ?? '🏅')
  const [scope, setScope] = useState(badge ? (badge.trackId ?? 'platform') : (isAdmin ? 'platform' : (defaultTrackId ?? 'platform')))
  const [repeatable, setRepeatable] = useState(badge?.isRepeatable ?? false)
  const [active, setActive] = useState(badge?.isActive ?? true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!name.trim()) return setError('Give the badge a name.')
    if (scope !== 'platform' && !tracks.some((t) => t.id === scope)) return setError('Choose the track this badge belongs to.')
    setError(null)
    setBusy(true)
    try {
      await saveBadge({
        id: badge?.id ?? null, code: badge?.code ?? null, name, description, icon, criteria,
        trackId: scope === 'platform' ? null : scope, isActive: active, isRepeatable: repeatable,
      })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the badge')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} title={badge ? 'Edit badge' : 'New badge'}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} loading={busy}>{badge ? 'Save' : 'Create badge'}</Button></>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <FormField label="Name" required>
          <Input aria-label="Badge name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Description"><Textarea aria-label="Badge description" rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        <FormField label="Criteria" hint="How a student earns it."><Input aria-label="Badge criteria" value={criteria} maxLength={300} onChange={(e) => setCriteria(e.target.value)} /></FormField>
        <FormField label="Icon">
          <div className="flex flex-wrap items-center gap-1">
            {ICONS.map((i) => (
              <button key={i} type="button" aria-label={`Icon ${i}`} aria-pressed={icon === i} onClick={() => setIcon(i)}
                className={`h-9 w-9 rounded-md border text-lg ${icon === i ? 'border-brand bg-brand-soft' : 'border-border'}`}>{i}</button>
            ))}
            <Input aria-label="Custom icon" className="w-20" maxLength={8} value={icon} onChange={(e) => setIcon(e.target.value)} />
          </div>
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Scope">
            <Select aria-label="Badge scope" value={scope}
              options={[...(isAdmin ? [{ value: 'platform', label: 'Platform-wide' }] : []), ...tracks.map((t) => ({ value: t.id, label: t.title }))]}
              onChange={(e) => setScope(e.target.value)} />
          </FormField>
          <div className="space-y-2 pt-6">
            <Checkbox label="Repeatable (can be awarded more than once)" checked={repeatable} onChange={(e) => setRepeatable(e.target.checked)} />
            <Checkbox label="Active" checked={active} onChange={(e) => setActive(e.target.checked)} />
          </div>
        </div>
      </div>
    </Dialog>
  )
}

function DeleteBadgeDialog({ badge, onClose, onDone }: { badge: BadgeRow; onClose: () => void; onDone: () => Promise<void> }) {
  const { toast } = useToast()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setError(null)
    setBusy(true)
    try {
      const removed = await deleteBadge(badge.id)
      toast({
        title: `${badge.name} deleted`,
        description: removed > 0 ? `${removed} award${removed === 1 ? '' : 's'} removed with it.` : undefined,
        tone: 'success',
      })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the badge')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} size="sm" title={`Delete ${badge.name}?`}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="danger" onClick={() => void submit()} loading={busy} data-testid="confirm-delete-badge">Delete badge</Button></>}>
      <div className="space-y-3">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <p className="text-sm text-fg-muted">
          {badge.awards > 0
            ? `The badge and its ${badge.awards} award${badge.awards === 1 ? '' : 's'} are removed from the students who earned it. This cannot be undone.`
            : 'The badge is removed for good. No student has been awarded it.'}
        </p>
      </div>
    </Dialog>
  )
}

function AwardBadgeDialog({ badge, isAdmin, tracks, onClose, onDone }: {
  badge: BadgeRow; isAdmin: boolean; tracks: { id: string; title: string }[]; onClose: () => void; onDone: () => Promise<void>
}) {
  const { toast } = useToast()
  const [studentId, setStudentId] = useState('')
  const [note, setNote] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const trackId = badge.trackId ?? (tracks[0]?.id ?? '')
  const students = useAsyncData(() => (trackId ? getTrackStudents(trackId) : Promise.resolve([])), [trackId])
  const found = useAsyncData(() => (isAdmin && !badge.trackId && search.trim().length >= 2 ? searchStudents(search) : Promise.resolve([])), [search])

  const options = badge.trackId || !isAdmin
    ? (students.data ?? []).map((s) => ({ value: s.studentId, label: s.fullName }))
    : (found.data ?? []).map((s) => ({ value: s.id, label: `${s.name} · ${s.email}` }))

  async function submit() {
    if (!studentId) return setError('Choose a student.')
    setError(null)
    setBusy(true)
    try {
      await awardBadge(studentId, badge.id, note)
      toast({ title: `${badge.name} awarded`, tone: 'success' })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not award the badge')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} title={`Award ${badge.name}`}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void submit()} loading={busy} data-testid="confirm-badge">Award badge</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-fg-muted">{badge.criteria || badge.description || 'No criteria recorded.'} {badge.isRepeatable ? 'This badge can be awarded more than once.' : 'This badge can be awarded once per student.'}</p>
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {isAdmin && !badge.trackId && (
          <FormField label="Search students" hint="Type at least two characters of a name or email.">
            <Input aria-label="Search students" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" />
          </FormField>
        )}
        <FormField label="Student" required>
          <Select aria-label="Badge student" value={studentId} placeholder="Choose a student" options={options} onChange={(e) => setStudentId(e.target.value)} />
        </FormField>
        <FormField label="Note" hint="Optional. Why this student earned it."><Input aria-label="Badge note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></FormField>
      </div>
    </Dialog>
  )
}

function RevokeDialog({ award, onClose, onDone }: { award: BadgeAward; onClose: () => void; onDone: () => Promise<void> }) {
  const { toast } = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      await revokeBadge(award.id, reason)
      toast({ title: 'Badge revoked', tone: 'success' })
      await onDone()
    } catch (e) {
      toast({ title: 'Could not revoke the badge', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} dismissible={!busy} title={`Revoke ${award.badgeName}`}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="danger" onClick={() => void submit()} loading={busy}>Revoke</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">The award is removed from {award.studentName ?? 'the student'}. The change is written to the audit log.</p>
        <FormField label="Reason" hint="Optional."><Input aria-label="Revoke reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></FormField>
      </div>
    </Dialog>
  )
}
