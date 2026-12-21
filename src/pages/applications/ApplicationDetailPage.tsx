import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ContactPhone } from '@/components/ContactPhone'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, Dialog, EmptyState, FormField, Input, Skeleton, Textarea } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import {
  addNote, decideApplication, setApplicationWaiting, setApplicationPending, getApplication, listEvents, listNotes, scheduleInterview, STATUS_LABEL, type ApplicationStatus,
} from '@/services/applications'
import { statusTone } from '../student/StudentApplicationsPage'

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="text-sm text-fg">{value || '-'}</dd>
    </div>
  )
}

export function ApplicationDetailPage({ backTo }: { backTo: string }) {
  const { id = '' } = useParams()
  const { context } = useAuth()
  // Reopening a decided application is an administrator's call; instructors can still take back an
  // interview or a "waiting" on the open statuses.
  const isAdmin = context?.role === 'admin'
  const { toast } = useToast()
  const app = useAsyncData(() => getApplication(id), [id])
  const notes = useAsyncData(() => listNotes(id), [id])
  const events = useAsyncData(() => listEvents(id), [id])
  const [note, setNote] = useState('')
  const [when, setWhen] = useState('')
  const [where, setWhere] = useState('')
  const [decision, setDecision] = useState<{ accept: boolean } | null>(null)
  const [reopen, setReopen] = useState(false)
  const [decisionNote, setDecisionNote] = useState('')
  const [internalNote, setInternalNote] = useState('')
  const [noteError, setNoteError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ title: success, tone: 'success' })
      await Promise.all([app.reload(), notes.reload(), events.reload()])
      return true
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
      await app.reload()   // someone else may have decided in the meantime
      return false
    } finally {
      setBusy(false)
    }
  }

  const a = app.data
  const open = a !== null && (a.status === 'pending' || a.status === 'interview_scheduled' || a.status === 'waiting')
  // decide_application inserts its required note in the same transaction as the status update;
  // both timestamps use the transaction time, while earlier interview notes remain separate.
  const decisionInterviewNote = a?.decidedAt ? notes.data?.find((n) => n.createdAt === a.decidedAt) : undefined

  if (app.loading && !a) return <Skeleton className="h-48 w-full" />
  if (app.error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{app.error}</p>
  if (!a) {
    return (
      <Card>
        <EmptyState title="Application not found" description="It does not exist or belongs to a track you do not teach." action={<Link className="text-brand hover:underline" to={backTo}>Back to applications</Link>} />
      </Card>
    )
  }

  return (
    <>
      <PageHeader title={a.studentName} description={`Application to ${a.trackTitle}`} actions={<Badge tone={statusTone[a.status as ApplicationStatus]}>{STATUS_LABEL[a.status]}</Badge>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Applicant" description="Call or message the applicant to agree the interview time." />
          <CardBody>
            <dl className="grid grid-cols-2 gap-3">
              <Row label="Email" value={a.studentEmail} />
              <div>
                <dt className="text-xs text-fg-muted">Phone</dt>
                <dd className="text-sm text-fg"><ContactPhone phone={a.studentPhone} /></dd>
              </div>
              <Row label="University" value={a.university} />
              <Row label="Department" value={a.department} />
              <Row label="Academic year" value={a.academicYear ?? 'Not provided'} />
            </dl>
            <h3 className="mt-4 text-xs text-fg-muted">Statement</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.statement}</p>
            <h3 className="mt-4 text-xs text-fg-muted">Experience</h3>
            {a.experience ? (
              <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.experience}</p>
            ) : (
              <p className="mt-1 text-sm text-fg-muted">Not collected (applied before this question was added)</p>
            )}
            <h3 className="mt-4 text-xs text-fg-muted">Joined a student activity before?</h3>
            {a.hasPriorActivity === null ? (
              <p className="mt-1 text-sm text-fg-muted">Not collected (applied before these questions were added)</p>
            ) : (
              <>
                <p className="mt-1 text-sm text-fg">{a.hasPriorActivity ? 'Yes' : 'No'}</p>
                <h3 className="mt-4 text-xs text-fg-muted">About it</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.priorActivityDetails || 'N/A'}</p>
                <h3 className="mt-4 text-xs text-fg-muted">Comments / questions</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.comments || 'None'}</p>
              </>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Decision" />
          <CardBody>
            {a.interviewAt && <p className="mb-3 text-sm text-fg">Interview: {new Date(a.interviewAt).toLocaleString()}{a.interviewLocation ? ` · ${a.interviewLocation}` : ''}</p>}
            {!open ? (
              <div className="space-y-3">
                <p className="text-sm text-fg">
                  {STATUS_LABEL[a.status]} by {a.decidedByName || 'an instructor'}{a.decidedAt ? ` on ${new Date(a.decidedAt).toLocaleString()}` : ''}.
                </p>
                <section aria-label="Interview note, staff only" className="rounded-lg border border-warning bg-warning-soft p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-fg">Interview note</h3>
                    <Badge tone="warning">Instructors and admins only</Badge>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-fg">
                    {notes.loading ? 'Loading interview note…' : decisionInterviewNote?.body || 'No interview note was recorded with this decision.'}
                  </p>
                  <p className="mt-2 text-xs text-fg-muted">Only this track's instructors and admins can see it. The student never sees this note.</p>
                </section>
                <section aria-label="Note to the student, shown to the student" className="rounded-lg border border-brand bg-brand-soft p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-fg">Note to the student</h3>
                    <Badge tone="brand">Shown to the student</Badge>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-fg">{a.decisionNote || 'No note was sent to the student.'}</p>
                </section>
                {isAdmin && (
                  <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                    <Button variant="warning" disabled={busy} onClick={() => setReopen(true)}>Reopen as pending</Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Interview date and time"><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></FormField>
                  <FormField label="Link or place"><Input value={where} maxLength={500} onChange={(e) => setWhere(e.target.value)} /></FormField>
                </div>
                <Button variant="secondary" disabled={busy || !when} onClick={() => void run(() => scheduleInterview(a.id, new Date(when), where), 'Interview scheduled')}>
                  {a.status === 'interview_scheduled' ? 'Reschedule interview' : 'Schedule interview'}
                </Button>
                {a.status === 'waiting' && <p className="text-sm text-fg-muted">Waiting: no decision yet. The student has not been told. Accept, reject or schedule an interview when you are ready.</p>}
                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  <Button disabled={busy} onClick={() => { setDecisionNote(''); setInternalNote(''); setNoteError(''); setDecision({ accept: true }) }}>Accept</Button>
                  <Button variant="danger" disabled={busy} onClick={() => { setDecisionNote(''); setInternalNote(''); setNoteError(''); setDecision({ accept: false }) }}>Reject</Button>
                  {a.status !== 'pending' && <Button variant="warning" disabled={busy} onClick={() => void run(() => setApplicationPending(a.id), 'Moved back to pending')}>Back to pending</Button>}
                  {a.status !== 'waiting' && <Button variant="secondary" disabled={busy} onClick={() => void run(() => setApplicationWaiting(a.id, ''), 'Moved to waiting')}>Mark as waiting</Button>}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Interview notes" description="Only instructors of this track and admins can see these." />
          <CardBody>
            <ul className="mb-4 space-y-2">
              {(notes.data ?? []).map((n) => (
                <li key={n.id} className="rounded-md bg-surface-2 px-3 py-2 text-sm">
                  <p className="whitespace-pre-wrap text-fg">{n.body}</p>
                  <p className="mt-1 text-xs text-fg-muted">{new Date(n.createdAt).toLocaleString()}</p>
                </li>
              ))}
              {notes.data?.length === 0 && <li className="text-sm text-fg-muted">No notes yet.</li>}
            </ul>
            <FormField label="Add a note"><Textarea rows={3} value={note} maxLength={4000} onChange={(e) => setNote(e.target.value)} /></FormField>
            <Button className="mt-2" size="sm" variant="secondary" disabled={busy || !note.trim()} onClick={() => void run(async () => { await addNote(a.id, note.trim()); setNote('') }, 'Note added')}>Save note</Button>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="History" />
          <CardBody>
            <ol className="space-y-2 text-sm">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="text-fg">
                  {e.fromStatus ? `${STATUS_LABEL[e.fromStatus]} → ` : ''}{STATUS_LABEL[e.toStatus]}
                  <span className="ms-2 text-xs text-fg-muted">{new Date(e.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      </div>
      <Dialog
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={decision?.accept ? 'Accept this applicant?' : 'Reject this applicant?'}
        description={decision?.accept ? `${a.studentName} is enrolled in ${a.trackTitle} right away. Only an administrator can reopen this later.` : `${a.studentName} will be told the application was not accepted, and will not be able to apply to ${a.trackTitle} again. Only an administrator can reopen this later.`}
        size="sm"
        dismissible={!busy}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setDecision(null)}>Cancel</Button>
            <Button
              variant={decision?.accept ? 'primary' : 'danger'}
              loading={busy}
              onClick={async () => {
                if (!decision) return
                if (!internalNote.trim()) {
                  setNoteError(`Write an interview note before ${decision.accept ? 'accepting' : 'rejecting'} this application.`)
                  return
                }
                await run(() => decideApplication(a.id, decision.accept, decisionNote, internalNote), decision.accept ? 'Applicant accepted' : 'Applicant rejected')
                setDecision(null)
              }}
            >
              {decision?.accept ? 'Accept' : 'Reject'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField
            label="Interview note"
            required
            hint="Only this track's instructors and admins see it. The student never sees this note."
            error={noteError || undefined}
          >
            <Textarea rows={3} value={internalNote} maxLength={2000} onChange={(e) => { setInternalNote(e.target.value); if (noteError) setNoteError('') }} />
          </FormField>
          <FormField label="Note to the student (optional)"><Textarea rows={3} value={decisionNote} maxLength={2000} onChange={(e) => setDecisionNote(e.target.value)} /></FormField>
        </div>
      </Dialog>
      <ConfirmDialog
        open={reopen}
        title="Reopen this application?"
        description={
          a.status === 'accepted'
            ? `${a.studentName} goes back to pending and their enrollment in ${a.trackTitle} ends, so they lose access to the track. Their attendance and points stay on record.`
            : `${a.studentName} goes back to pending, the rejection is undone and the track is open to them again.`
        }
        confirmLabel="Reopen as pending"
        destructive
        loading={busy}
        onCancel={() => setReopen(false)}
        onConfirm={async () => {
          if (await run(() => setApplicationPending(a.id), 'Application reopened')) setReopen(false)
        }}
      />
    </>
  )
}
