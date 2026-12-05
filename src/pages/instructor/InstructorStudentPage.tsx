import { Link, useParams } from 'react-router-dom'
import { ContactPhone } from '@/components/ContactPhone'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getInstructorStudent } from '@/services/students'
import type { AttendanceStatus } from '@/services/attendance'
import { formatDate, formatDateTime } from '@/utils/format'

const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' }
const ATTENDANCE_TONE: Record<AttendanceStatus, 'success' | 'warning' | 'danger' | 'neutral'> = { present: 'success', late: 'warning', absent: 'danger', excused: 'neutral' }

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="break-words text-sm text-fg">{value || '-'}</dd>
    </div>
  )
}

/** One student's profile, attendance, submissions and points in the track the instructor teaches. */
export function InstructorStudentPage() {
  const { studentId = '' } = useParams()
  const { data: u, loading, error } = useAsyncData(() => getInstructorStudent(studentId), [studentId])

  if (loading && !u) return <Skeleton className="h-48 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!u) {
    return (
      <Card>
        <EmptyState title="Student not found" description="This account does not exist." action={<Link className="text-brand hover:underline" to="/instructor">Back to dashboard</Link>} />
      </Card>
    )
  }

  const attended = u.attendance.filter((a) => a.status === 'present' || a.status === 'late').length

  return (
    <>
      <p className="mb-3 text-sm"><Link className="text-brand hover:underline" to="/instructor/attendance">&larr; Back to attendance</Link></p>
      <PageHeader
        title={u.username ? `@${u.username}` : u.fullName}
        description={[u.fullName, u.trackTitle].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap gap-1">
            {u.enrollmentStatus && <Badge tone="success" className="capitalize">{u.enrollmentStatus}</Badge>}
            {u.points !== null && <Badge tone="brand">{u.points} points</Badge>}
          </div>
        }
      />
      <div className="space-y-4">
        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Row label="Full name" value={u.fullName} />
              <Row label="Username" value={u.username ? `@${u.username}` : null} />
              <div>
                <dt className="text-xs text-fg-muted">Phone</dt>
                <dd className="text-sm text-fg"><ContactPhone phone={u.phone} /></dd>
              </div>
              <Row label="University" value={u.university} />
              <Row label="Department" value={u.department} />
              <Row label="Academic year" value={u.academicYear} />
              <Row label="Joined" value={formatDate(u.createdAt)} />
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Attendance" description={u.trackTitle ? `${attended} of ${u.attendance.length} sessions attended in ${u.trackTitle}` : 'No shared track'} />
          <CardBody>
            {u.attendance.length === 0 ? (
              <p className="text-sm text-fg-muted">No sessions yet.</p>
            ) : (
              <ul className="space-y-2">
                {u.attendance.map((a) => (
                  <li key={a.sessionId} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-fg">
                      {a.sessionNumber ? `Session ${a.sessionNumber} · ` : ''}{a.title}
                      <span className="text-xs text-fg-muted"> · {formatDate(a.startsAt)}</span>
                    </span>
                    {a.status ? <Badge tone={ATTENDANCE_TONE[a.status]}>{ATTENDANCE_LABEL[a.status]}</Badge> : <Badge tone="neutral">Not marked</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Assignments" description={`${u.assignments.filter((a) => a.submittedAt).length} of ${u.assignments.length} submitted`} />
          <CardBody>
            {u.assignments.length === 0 ? (
              <p className="text-sm text-fg-muted">No assignments yet.</p>
            ) : (
              <ul className="space-y-3">
                {u.assignments.map((a) => (
                  <li key={a.assignmentId} className="rounded-md border border-border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link className="font-medium text-brand hover:underline" to={`/instructor/assignments/${a.assignmentId}`}>{a.title}</Link>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {a.submittedAt ? (
                          <>
                            <Badge tone={a.evaluationStatus === 'evaluated' ? 'success' : 'warning'}>
                              {a.evaluationStatus === 'evaluated' ? `Evaluated: ${a.score}/${a.maxScore}` : 'Waiting for evaluation'}
                            </Badge>
                            {a.isLate && <Badge tone="danger">Late</Badge>}
                            {a.version !== null && a.version > 1 && <Badge>Version {a.version}</Badge>}
                          </>
                        ) : (
                          <Badge tone="neutral">Not submitted</Badge>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-fg-muted">
                      {a.dueAt ? `Deadline ${formatDateTime(a.dueAt)}` : 'No deadline'}
                      {a.submittedAt ? ` · Submitted ${formatDateTime(a.submittedAt)}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  )
}
