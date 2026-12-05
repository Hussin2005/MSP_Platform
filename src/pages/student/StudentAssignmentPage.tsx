import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { LockIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, FormField, Input, Skeleton, Textarea } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getAssignment, getFileUrl, getMySubmission, listAttachments, submitAssignment } from '@/services/assignments'
import { MAX_SUBMISSION_FILES, STUDENT_STATE_LABEL, SUBMISSION_TYPE_LABEL, canSubmitNow, studentState, validateAssignmentFile } from '@/utils/assignments'
import { formatDateTime } from '@/utils/format'
import { formatBytes } from '@/utils/materials'
import { stateTone } from './StudentAssignmentsPage'

export function StudentAssignmentPage() {
  const { assignmentId = '' } = useParams()
  const { context } = useAuth()
  const { toast } = useToast()
  const { data, loading, error, reload } = useAsyncData(async () => {
    const a = await getAssignment(assignmentId)
    if (!a) return null
    const [sub, atts] = await Promise.all([getMySubmission(assignmentId), listAttachments(assignmentId)])
    return { a, sub, atts }
  }, [assignmentId])
  const [body, setBody] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  if (loading) return <Skeleton className="h-48 w-full" />
  if (error || !data) {
    return <Card><EmptyState icon={<LockIcon width={24} height={24} />} title="Assignment not available" description="It does not exist, or you are not actively enrolled in its track." action={<Link to="/student/assignments"><Button>Assignments</Button></Link>} /></Card>
  }
  const { a, sub, atts } = data
  const state = studentState(a, sub)
  const can = canSubmitNow(a, sub)
  const bodyVal = body ?? sub?.body ?? ''
  const linkVal = link ?? sub?.linkUrl ?? ''
  const hasContent = bodyVal.trim() !== '' || linkVal.trim() !== '' || files.length > 0

  async function open(path: string, name: string) {
    try { window.open(await getFileUrl(path, name), '_blank', 'noopener') } catch (e) { toast({ title: 'Could not open the file', description: e instanceof Error ? e.message : undefined, tone: 'error' }) }
  }
  function pick(list: FileList | null) {
    if (!list) return
    const next = [...files]
    for (const f of Array.from(list)) {
      const c = validateAssignmentFile(f, a.allowedExtensions)
      if (!c.ok) return setFormError(`${f.name}: ${c.error}`)
      next.push(f)
    }
    if (next.length > MAX_SUBMISSION_FILES) return setFormError(`You can attach up to ${MAX_SUBMISSION_FILES} files.`)
    setFormError(null)
    setFiles(next)
  }
  async function submit() {
    if (!context) return
    if (!hasContent) return setFormError('Add an answer, a link or a file first.')
    setFormError(null)
    setBusy(true)
    try {
      const r = await submitAssignment(a, context.userId, { body: bodyVal, link: linkVal, files })
      toast({ title: r.version > 1 ? `Submission replaced (version ${r.version})` : 'Submitted', description: r.isLate ? 'Marked as late.' : undefined, tone: 'success' })
      setFiles([]); setBody(null); setLink(null)
      await reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not submit')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title={a.title} description={a.trackTitle} actions={<Link to="/student/assignments"><Button variant="secondary">All assignments</Button></Link>} />
      <div className="space-y-4">
        <Card>
          <CardBody>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={stateTone[state]} data-testid="assignment-state">{STUDENT_STATE_LABEL[state]}</Badge>
              <span className="text-sm text-fg-muted">{a.dueAt ? `Deadline ${formatDateTime(a.dueAt)}` : 'No deadline'} · max grade {a.maxScore}{a.maxPoints > 0 ? ` · up to ${a.maxPoints} points` : ''}</span>
            </div>
            {a.description && <p className="mt-3 whitespace-pre-wrap text-sm text-fg">{a.description}</p>}
            {a.instructions && <div className="mt-3"><h3 className="text-sm font-semibold text-fg">Instructions</h3><p className="whitespace-pre-wrap text-sm text-fg">{a.instructions}</p></div>}
            {atts.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">{atts.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2"><span className="truncate text-fg">{f.fileName}{f.sizeBytes ? ` · ${formatBytes(f.sizeBytes)}` : ''}</span><Button size="sm" variant="ghost" onClick={() => void open(f.storagePath, f.fileName)}>Download</Button></li>
              ))}</ul>
            )}
          </CardBody>
        </Card>

        {sub?.evaluated && (
          <Card data-testid="grade-card">
            <CardHeader title="Your grade" />
            <CardBody>
              <p className="text-3xl font-semibold text-fg">{sub.score}<span className="text-lg text-fg-muted"> / {a.maxScore}</span></p>
              {sub.feedback.length > 0 && <div className="mt-2"><h3 className="text-sm font-semibold text-fg">Feedback</h3>{sub.feedback.map((f) => <p key={f.id} className="whitespace-pre-wrap text-sm text-fg">{f.body}</p>)}</div>}
            </CardBody>
          </Card>
        )}

        {sub && (
          <Card>
            <CardHeader title="Your submission" description={`Version ${sub.version} · ${formatDateTime(sub.submittedAt)}${sub.isLate ? ' · late' : ''}`} />
            <CardBody>
              {sub.body && <p className="whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-sm text-fg">{sub.body}</p>}
              {sub.linkUrl && <p className="mt-2 text-sm"><a className="text-brand hover:underline" href={sub.linkUrl} target="_blank" rel="noopener noreferrer">{sub.linkUrl}</a></p>}
              {sub.files.length > 0 && <ul className="mt-2 space-y-1 text-sm">{sub.files.map((f) => <li key={f.id} className="flex items-center justify-between gap-2"><span className="truncate text-fg">{f.fileName}</span><Button size="sm" variant="ghost" onClick={() => void open(f.storagePath, f.fileName)}>Download</Button></li>)}</ul>}
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader title={sub ? 'Replace your submission' : 'Submit your work'} description={`Accepted: ${a.submissionTypes.map((t) => SUBMISSION_TYPE_LABEL[t].toLowerCase()).join(', ')}`} />
          <CardBody>
            {!can.ok ? <p className="text-sm text-fg-muted" data-testid="cannot-submit">{can.reason}</p> : (
              <div className="space-y-3">
                {formError && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{formError}</p>}
                {a.submissionTypes.includes('text') && <FormField label="Written answer"><Textarea rows={5} value={bodyVal} onChange={(e) => setBody(e.target.value)} aria-label="Written answer" /></FormField>}
                {a.submissionTypes.includes('link') && <FormField label="Link" hint="Must start with https://"><Input value={linkVal} onChange={(e) => setLink(e.target.value)} placeholder="https://" aria-label="Link" /></FormField>}
                {a.submissionTypes.includes('file') && (
                  <FormField label="Files" hint={`Allowed: ${a.allowedExtensions.map((x) => '.' + x).join(' ')} · up to 25 MB each${sub ? ' · a replacement replaces your whole submission, so add your files again' : ''}`}>
                    <input type="file" multiple accept={a.allowedExtensions.map((x) => '.' + x).join(',')} onChange={(e) => { pick(e.target.files); e.target.value = '' }} aria-label="Choose files" className="block w-full text-sm text-fg-muted file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-fg" />
                  </FormField>
                )}
                {files.length > 0 && <ul className="space-y-1 text-sm">{files.map((f, i) => <li key={i} className="flex items-center justify-between gap-2"><span className="truncate text-fg">{f.name} · {formatBytes(f.size)}</span><Button size="sm" variant="ghost" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</Button></li>)}</ul>}
                <Button onClick={() => void submit()} loading={busy} disabled={!hasContent}>{sub ? 'Replace submission' : 'Submit'}</Button>
                {!hasContent && <p className="text-xs text-fg-muted" data-testid="submit-hint">Add an answer, a link or a file to enable Submit.</p>}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  )
}
