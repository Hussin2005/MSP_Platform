import { useState, type ReactNode } from 'react'
import { BookIcon, UserIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, FormField, Select, Skeleton, SortSelect, Tabs, Textarea } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { sortRows } from '@/lib/sort'
import { applyToTrack, getMyApplications, STATUS_LABEL } from '@/services/applications'
import { getCatalog, getMyEnrolledTrackIds, type CatalogTrack } from '@/services/learning'
import { trackImageUrl } from '@/services/tracks'

function instructorNames(t: CatalogTrack): string {
  const names = t.instructors.map((i) => i.name).filter((n): n is string => !!n)
  return names.join(', ')
}

// Committees in the order they were announced; any other category sorts after them alphabetically.
const CATEGORY_ORDER = ['OC', 'Creative', 'AC']

function groupByCategory(tracks: CatalogTrack[]): { category: string | null; tracks: CatalogTrack[] }[] {
  const groups = new Map<string | null, CatalogTrack[]>()
  for (const t of tracks) {
    const list = groups.get(t.category) ?? []
    list.push(t)
    groups.set(t.category, list)
  }
  const rank = (c: string | null): [number, string] => {
    if (c === null) return [2, '']
    const i = CATEGORY_ORDER.indexOf(c)
    return i === -1 ? [1, c.toLowerCase()] : [0, String(i).padStart(4, '0')]
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      const [ra, sa] = rank(a)
      const [rb, sb] = rank(b)
      return ra - rb || sa.localeCompare(sb)
    })
    .map(([category, list]) => ({ category, tracks: list }))
}

/** One tab per committee so a student sees one category of tracks at a time, not the whole catalog at once. */
function CatalogCategoryTabs({ groups, renderTrack, activeId, onChange }: { groups: { category: string | null; tracks: CatalogTrack[] }[]; renderTrack: (t: CatalogTrack) => ReactNode; activeId?: string; onChange?: (id: string) => void }) {
  if (groups.length === 1) {
    return <div className="grid gap-4 md:grid-cols-2">{groups[0].tracks.map(renderTrack)}</div>
  }
  return (
    <Tabs
      activeId={activeId}
      onChange={onChange}
      items={groups.map((g) => ({
        id: g.category ?? 'other',
        label: g.category ?? 'Other',
        content: <div className="grid gap-4 md:grid-cols-2">{g.tracks.map(renderTrack)}</div>,
      }))}
    />
  )
}

export function StudentCatalogPage() {
    const { toast } = useToast()
  const [sortBy, setSortBy] = usePersistedState('student.catalog.sort', '')
  const [category, setCategory] = usePersistedState('student.catalog.category', '')
  const [target, setTarget] = useState<CatalogTrack | null>(null)
  const [details, setDetails] = useState<CatalogTrack | null>(null)
  const [busy, setBusy] = useState(false)
  const [statement, setStatement] = useState('')
  const [experience, setExperience] = useState('')
  const [hasPrior, setHasPrior] = useState<'yes' | 'no' | ''>('')
  const [priorDetails, setPriorDetails] = useState('')
  const [comments, setComments] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [formErrorField, setFormErrorField] = useState<'statement' | 'experience' | 'prior' | 'details'>('statement')
  const { data, loading, error, reload } = useAsyncData(async () => {
    const [catalog, applications, enrolled] = await Promise.all([getCatalog(), getMyApplications(), getMyEnrolledTrackIds()])
    // the newest application per track that is still open (pending, interview scheduled or waiting)
    const open = new Map(applications.filter((a) => a.status === 'pending' || a.status === 'interview_scheduled' || a.status === 'waiting').map((a) => [a.trackId, a.status]))
    // Tracks that already rejected this student. The track stays in the catalog, but it cannot be
    // applied to again: the database refuses it too, this only saves the student the attempt.
    const rejected = new Set(applications.filter((a) => a.status === 'rejected').map((a) => a.trackId))
    return { catalog, open, rejected, enrolled: new Set(enrolled) }
  }, [])

  async function submit() {
    if (!target) return
    const text = statement.trim()
    if (!text) { setFormErrorField('statement'); setFormError('Tell the instructors why you want to join this track.'); return }
    if (text.length > 2000) { setFormErrorField('statement'); setFormError('Keep it under 2000 characters.'); return }
    const exp = experience.trim()
    if (!exp) { setFormErrorField('experience'); setFormError('Tell us about your experience.'); return }
    if (exp.length > 2000) { setFormErrorField('experience'); setFormError('Keep it under 2000 characters.'); return }
    if (!hasPrior) { setFormErrorField('prior'); setFormError('Tell us whether you have joined a student activity before.'); return }
    const details = priorDetails.trim()
    if (hasPrior === 'yes' && !details) { setFormErrorField('details'); setFormError('Tell us a bit about your previous student activity.'); return }
    setFormError(null)
    setBusy(true)
    try {
      await applyToTrack(target.id, { statement: text, experience: exp, hasPriorActivity: hasPrior === 'yes', priorActivityDetails: details, comments: comments.trim() })
      toast({ title: 'Application sent', description: `The instructors of ${target.title} will review it.`, tone: 'success' })
      setTarget(null)
      setStatement('')
      setExperience('')
      setHasPrior('')
      setPriorDetails('')
      setComments('')
      await reload()
    } catch (e) {
      setFormErrorField('statement')
      setFormError(e instanceof Error ? e.message : 'Could not send the application')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Browse tracks" description="Apply to the tracks you want. You get access to a track only after an instructor accepts your application." />
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : error || !data ? (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error ?? 'Could not load the catalog'}</p>
      ) : data.catalog.length === 0 ? (
        <Card>
          <EmptyState icon={<BookIcon width={24} height={24} />} title="No tracks yet" description="Tracks will appear here once an administrator publishes them." />
        </Card>
      ) : (
        <>
        <div className="mb-3 flex justify-end">
          <SortSelect value={sortBy} onChange={setSortBy} options={[{ value: '', label: 'As listed' }, { value: 'title', label: 'Track name A to Z' }, { value: 'title-desc', label: 'Track name Z to A' }]} />
        </div>
        <CatalogCategoryTabs activeId={category} onChange={setCategory} groups={groupByCategory(sortRows(data.catalog, { title: (t) => t.title }, sortBy ? { key: 'title', direction: sortBy === 'title-desc' ? 'desc' : 'asc' } : null))} renderTrack={(t) => (
            <Card key={t.id}>
              {t.imagePath && (
                <img src={trackImageUrl(t.imagePath)} alt="" className="h-36 w-full rounded-t-lg object-cover" />
              )}
              <CardHeader title={t.title} description={t.description || undefined} />
              <CardBody>
                <div className="space-y-3">
                  <p className="flex items-center gap-1.5 text-sm text-fg-muted">
                    <UserIcon width={16} height={16} />
                    {instructorNames(t) || 'Instructors to be announced'}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setDetails(t)}>Details</Button>
                    {data.enrolled.has(t.id) ? (
                      <Badge tone="success">Enrolled</Badge>
                    ) : data.open.has(t.id) ? (
                      <Badge tone="warning">{STATUS_LABEL[data.open.get(t.id)!]}</Badge>
                    ) : data.rejected.has(t.id) ? (
                      <Badge tone="danger" title="You were not accepted in this track, so you cannot apply to it again.">Not accepted</Badge>
                    ) : t.status === 'closed' ? (
                      <Badge tone="danger" title="This track is closed and is not taking new applications.">Closed</Badge>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => { setStatement(''); setFormError(null); setTarget(t) }}>
                        Apply
                      </Button>
                    )}
                  </div>
                </div>
              </CardBody>
            </Card>
        )} />
        </>
      )}

      <Dialog open={details !== null} onClose={() => setDetails(null)} title={details?.title ?? 'Track'} footer={<Button onClick={() => setDetails(null)}>Close</Button>}>
        {details && (
          <div className="space-y-4">
            {details.imagePath && <img src={trackImageUrl(details.imagePath)} alt="" className="h-40 w-full rounded-md object-cover" />}
            {details.description && <p className="whitespace-pre-wrap text-sm text-fg">{details.description}</p>}
            {details.status === 'closed' && (
              <p className="rounded-md bg-surface-2 px-3 py-2.5 text-sm text-fg-muted">
                This track is closed and is not taking new applications. The students already in it keep working as usual.
              </p>
            )}
            <div>
              <h3 className="text-xs text-fg-muted">Instructors</h3>
              <p className="mt-1 text-sm text-fg">{instructorNames(details) || 'To be announced'}</p>
            </div>
            <div>
              <h3 className="text-xs text-fg-muted">Requirements</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{details.requirements || 'No specific requirements.'}</p>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={target !== null}
        onClose={() => setTarget(null)}
        title={target ? `Apply to ${target.title}` : 'Apply'}
        description="Your name, email, phone, university and this statement are shared with the instructors of the track."
        dismissible={!busy}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setTarget(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void submit()}>Send application</Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Why do you want to join?" required error={formErrorField === 'statement' ? formError ?? undefined : undefined} hint={`${statement.trim().length}/2000`}>
            <Textarea value={statement} maxLength={2000} rows={5} onChange={(e) => setStatement(e.target.value)} data-autofocus />
          </FormField>
          <FormField label="Experience" required error={formErrorField === 'experience' ? formError ?? undefined : undefined} hint={`${experience.trim().length}/2000`}>
            <Textarea value={experience} maxLength={2000} rows={4} onChange={(e) => setExperience(e.target.value)} />
          </FormField>
          <FormField label="Have you ever joined a Student Activity before?" required error={formErrorField === 'prior' ? formError ?? undefined : undefined}>
            <Select
              value={hasPrior}
              placeholder="Choose"
              options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
              onChange={(e) => setHasPrior(e.target.value as 'yes' | 'no')}
            />
          </FormField>
          {hasPrior === 'yes' && (
            <FormField label="If yes, please tell us a bit about it" required error={formErrorField === 'details' ? formError ?? undefined : undefined} hint={`${priorDetails.trim().length}/2000`}>
              <Textarea value={priorDetails} maxLength={2000} rows={3} onChange={(e) => setPriorDetails(e.target.value)} />
            </FormField>
          )}
          {hasPrior === 'no' && (
            <FormField label="If yes, please tell us a bit about it" hint="Your answer was No, so this is saved as N/A.">
              <Textarea value="N/A" rows={1} disabled readOnly />
            </FormField>
          )}
          <FormField label="Any Comments/Question?" hint={`${comments.trim().length}/2000`}>
            <Textarea value={comments} maxLength={2000} rows={3} onChange={(e) => setComments(e.target.value)} />
          </FormField>
        </div>
      </Dialog>
    </>
  )
}
