import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, FormField, Input, Select, Skeleton, Textarea } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { sortRows, type SortState } from '@/lib/sort'
import { evaluateSubmission, getFileUrl, listGradeHistory, listSubmissions, type Assignment, type Submission } from '@/services/assignments'
import { pointsForScore } from '@/utils/assignments'
import { formatDateTime } from '@/utils/format'
import { formatBytes } from '@/utils/materials'

/** Submissions of one assignment: filter, open files, grade, give feedback, see the grading history. */
export function SubmissionsReview({ assignment, studentLink }: { assignment: Assignment; studentLink?: (studentId: string) => string }) {
  const list = useAsyncData(() => listSubmissions(assignment.id), [assignment.id])
  // Remembered per assignment, so a refresh or a look at one submission keeps the filter.
  const [filter, setFilter] = usePersistedState(`submissions.${assignment.id}.filter`, 'all')
  const [search, setSearch] = usePersistedState(`submissions.${assignment.id}.search`, '')
  const [sortBy, setSortBy] = usePersistedState(`submissions.${assignment.id}.sort`, 'newest')
  const sort: SortState = { key: sortBy.startsWith('grade') ? 'grade' : sortBy, direction: sortBy === 'newest' || sortBy.endsWith('-desc') ? 'desc' : 'asc' }
  const rows = useMemo(() => sortRows((list.data ?? []).filter((s) => {
    if (filter === 'submitted' && s.evaluationStatus !== 'submitted') return false
    if (filter === 'evaluated' && s.evaluationStatus !== 'evaluated') return false
    if (filter === 'late' && !s.isLate) return false
    return s.studentName.toLowerCase().includes(search.trim().toLowerCase())
  }), {
    newest: (s) => s.submittedAt,
    oldest: (s) => s.submittedAt,
    student: (s) => s.studentName,
    grade: (s) => s.score,
  }, sort), [list.data, filter, search, sort.key, sort.direction])

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={assignment.title} description={`${assignment.trackTitle} · ${assignment.dueAt ? `deadline ${formatDateTime(assignment.dueAt)}` : 'no deadline'} · max grade ${assignment.maxScore}${assignment.maxPoints > 0 ? ` = ${assignment.maxPoints} points` : ''}`} />
        {(assignment.description || assignment.instructions) && (
          <CardBody><p className="whitespace-pre-wrap text-sm text-fg">{assignment.instructions || assignment.description}</p></CardBody>
        )}
      </Card>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label="Search by student name"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Student name" aria-label="Search students" /></FormField>
        <FormField label="Show">
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter submissions"
            options={[{ value: 'all', label: 'All submissions' }, { value: 'submitted', label: 'Waiting for evaluation' }, { value: 'evaluated', label: 'Evaluated' }, { value: 'late', label: 'Late' }]} />
        </FormField>
        <FormField label="Sort by">
          <Select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort submissions"
            options={[{ value: 'newest', label: 'Newest submission first' }, { value: 'oldest', label: 'Oldest submission first' }, { value: 'student', label: 'Student A to Z' }, { value: 'grade-desc', label: 'Grade high to low' }, { value: 'grade-asc', label: 'Grade low to high' }]} />
        </FormField>
      </div>
      {list.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{list.error}</p>}
      {list.loading && !list.data ? <Skeleton className="h-32 w-full" /> : rows.length === 0 ? (
        <Card><EmptyState icon={<ClipboardIcon width={24} height={24} />} title={(list.data ?? []).length === 0 ? 'No submissions yet' : 'No submissions match'} description={(list.data ?? []).length === 0 ? 'Submissions appear here when students send them.' : 'Change the filter or the search.'} /></Card>
      ) : (
        <ul className="space-y-3">{rows.map((s) => <li key={s.id} data-testid="submission-card"><SubmissionCard assignment={assignment} submission={s} onChanged={list.reload} studentLink={studentLink} /></li>)}</ul>
      )}
    </div>
  )
}

function SubmissionCard({ assignment, submission: s, onChanged, studentLink }: { assignment: Assignment; submission: Submission; onChanged: () => Promise<void> | void; studentLink?: (studentId: string) => string }) {
  const { toast } = useToast()
  const [score, setScore] = useState(s.score === null ? '' : String(s.score))
  const [feedback, setFeedback] = useState(s.feedback[0]?.body ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const history = useAsyncData(() => (showHistory ? listGradeHistory(s.id) : Promise.resolve([])), [showHistory, s.id, s.evaluatedAt])
  const n = Number(score)
  const valid = score.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= assignment.maxScore
  const preview = valid ? pointsForScore(n, assignment.maxScore, assignment.maxPoints) : null

  async function open(path: string, name: string, download: boolean) {
    try {
      const url = await getFileUrl(path, download ? name : undefined)
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast({ title: 'Could not open the file', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    }
  }
  async function save() {
    if (!valid) return setError(`Enter a grade from 0 to ${assignment.maxScore}.`)
    setError(null)
    setBusy(true)
    try {
      const r = await evaluateSubmission(s.id, n, feedback)
      toast({ title: r.changed ? (r.pointsDelta !== 0 ? `Evaluated. Points change: ${r.pointsDelta > 0 ? '+' : ''}${r.pointsDelta}` : 'Evaluated') : 'Nothing changed', tone: 'success' })
      await onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the evaluation')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardBody>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-fg">{studentLink ? <Link className="text-brand hover:underline" to={studentLink(s.studentId)}>{s.studentName}</Link> : s.studentName}</h3>
          <Badge tone={s.evaluationStatus === 'evaluated' ? 'success' : 'warning'}>{s.evaluationStatus === 'evaluated' ? `Evaluated: ${s.score}/${assignment.maxScore}` : 'Waiting for evaluation'}</Badge>
          {s.isLate && <Badge tone="danger">Late</Badge>}
          {s.version > 1 && <Badge>Version {s.version}</Badge>}
          <span className="text-xs text-fg-muted">Submitted {formatDateTime(s.submittedAt)}</span>
        </div>
        {s.body && <p className="mt-2 whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-sm text-fg">{s.body}</p>}
        {s.linkUrl && <p className="mt-2 text-sm"><a className="text-brand hover:underline" href={s.linkUrl} target="_blank" rel="noopener noreferrer">{s.linkUrl}</a></p>}
        {s.files.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm">
            {s.files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate text-fg">{f.fileName}{f.sizeBytes ? ` · ${formatBytes(f.sizeBytes)}` : ''}</span>
                <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => void open(f.storagePath, f.fileName, false)}>Open</Button><Button size="sm" variant="ghost" onClick={() => void open(f.storagePath, f.fileName, true)}>Download</Button></span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-[10rem_1fr]">
          <FormField label={`Grade (max ${assignment.maxScore})`} hint={preview !== null && assignment.maxPoints > 0 ? `Worth ${preview} point(s)` : undefined}>
            <Input type="number" min={0} max={assignment.maxScore} step="0.5" value={score} onChange={(e) => setScore(e.target.value)} aria-label="Grade" />
          </FormField>
          <FormField label="Feedback"><Textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} aria-label="Feedback" /></FormField>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => void save()} loading={busy}>{s.evaluationStatus === 'evaluated' ? 'Update evaluation' : 'Save evaluation'}</Button>
          {s.evaluationStatus === 'evaluated' && <Button variant="ghost" onClick={() => setShowHistory((v) => !v)}>{showHistory ? 'Hide history' : 'Grading history'}</Button>}
        </div>
        {showHistory && (
          <ul className="mt-3 space-y-1 text-sm text-fg-muted" data-testid="grade-history">
            {(history.data ?? []).map((h) => (
              <li key={h.revision}>#{h.revision} · {formatDateTime(h.gradedAt)} · {h.previousScore === null ? '' : `${h.previousScore} → `}{h.score}/{assignment.maxScore}{h.pointsDelta !== 0 ? ` · points ${h.pointsDelta > 0 ? '+' : ''}${h.pointsDelta}` : ''}{h.feedback ? ` · "${h.feedback}"` : ''}</li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}

export function BackLink({ to, children }: { to: string; children: string }) {
  return <Link to={to}><Button variant="secondary">{children}</Button></Link>
}
