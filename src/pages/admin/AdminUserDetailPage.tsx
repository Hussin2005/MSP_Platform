import { Link, useParams } from 'react-router-dom'
import { ContactPhone } from '@/components/ContactPhone'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getUserDetail } from '@/services/admin'
import { STATUS_LABEL } from '@/services/applications'
import { formatDate, formatDateTime } from '@/utils/format'
import { statusTone } from '../student/StudentApplicationsPage'

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="break-words text-sm text-fg">{value || '-'}</dd>
    </div>
  )
}

export function AdminUserDetailPage() {
  const { userId = '' } = useParams()
  const { data: u, loading, error } = useAsyncData(() => getUserDetail(userId), [userId])

  if (loading && !u) return <Skeleton className="h-48 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!u) {
    return (
      <Card>
        <EmptyState title="User not found" description="This account does not exist." action={<Link className="text-brand hover:underline" to="/admin/users">Back to users</Link>} />
      </Card>
    )
  }

  const isInstructor = u.roles.includes('instructor')
  const isStudent = u.roles.includes('student') || u.roles.length === 0

  return (
    <>
      <p className="mb-3 text-sm"><Link className="text-brand hover:underline" to="/admin/users">&larr; Back to users</Link></p>
      <PageHeader
        title={u.username ? `@${u.username}` : u.fullName || u.email}
        description={u.fullName ? `${u.fullName} · ${u.email}` : u.email}
        actions={
          <div className="flex flex-wrap gap-1">
            {u.roles.map((r) => <Badge key={r} tone="brand" className="capitalize">{r}</Badge>)}
            {u.isOwner && <Badge tone="brand">Platform owner</Badge>}
            <Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Active' : 'Deactivated'}</Badge>
            {!u.emailConfirmed && <Badge tone="warning">Email unconfirmed</Badge>}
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
              <Row label="Email" value={u.email} />
              <div>
                <dt className="text-xs text-fg-muted">Phone</dt>
                <dd className="text-sm text-fg"><ContactPhone phone={u.phone} /></dd>
              </div>
              <Row label="University" value={u.university} />
              <Row label="Department" value={u.department} />
              <Row label="Academic year" value={u.academicYear} />
              <Row label="Joined" value={formatDate(u.createdAt)} />
              <Row label="Last sign-in" value={u.lastSignInAt ? formatDateTime(u.lastSignInAt) : 'Never'} />
              <Row label="Profile completed" value={u.profileCompletedAt ? formatDate(u.profileCompletedAt) : 'Not yet'} />
            </dl>
          </CardBody>
        </Card>

        {isInstructor && (
          <Card>
            <CardHeader title="Instructor track" description="The track this instructor teaches." />
            <CardBody>
              {u.instructorTracks.length === 0 ? (
                <p className="text-sm text-fg-muted">Not assigned to a track yet.</p>
              ) : (
                <ul className="space-y-2">
                  {u.instructorTracks.map((t) => (
                    <li key={t.trackId} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-fg">{t.trackTitle}</span>
                      <span className="flex items-center gap-2 text-xs text-fg-muted">
                        <Badge tone={t.status === 'published' ? 'success' : 'neutral'} className="capitalize">{t.status}</Badge>
                        Assigned {formatDate(t.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        )}

        {(isStudent || u.applications.length > 0 || u.enrollments.length > 0) && (
          <>
            <Card>
              <CardHeader title="Applications" description={`${u.applications.length} track ${u.applications.length === 1 ? 'application' : 'applications'}`} />
              <CardBody>
                {u.applications.length === 0 ? (
                  <p className="text-sm text-fg-muted">No applications yet.</p>
                ) : (
                  <div className="space-y-4">
                    {u.applications.map((a) => (
                      <div key={a.id} className="rounded-md border border-border p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link className="font-medium text-brand hover:underline" to={`/admin/applications/${a.id}`}>{a.trackTitle}</Link>
                          <div className="flex items-center gap-2 text-xs text-fg-muted">
                            <Badge tone={statusTone[a.status]}>{STATUS_LABEL[a.status]}</Badge>
                            Applied {formatDate(a.createdAt)}
                          </div>
                        </div>
                        {a.status === 'interview_scheduled' && a.interviewAt && (
                          <p className="mt-2 text-sm text-fg">Interview {formatDateTime(a.interviewAt)}{a.interviewLocation ? ` · ${a.interviewLocation}` : ''}</p>
                        )}
                        {a.decisionNote && <p className="mt-2 text-sm text-fg-muted">Decision note: {a.decisionNote}</p>}
                        <h3 className="mt-3 text-xs text-fg-muted">Statement</h3>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.statement || '-'}</p>
                        <h3 className="mt-3 text-xs text-fg-muted">Experience</h3>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.experience || 'Not collected'}</p>
                        {a.hasPriorActivity !== null && (
                          <>
                            <h3 className="mt-3 text-xs text-fg-muted">Joined a student activity before?</h3>
                            <p className="mt-1 text-sm text-fg">{a.hasPriorActivity ? 'Yes' : 'No'}{a.hasPriorActivity && a.priorActivityDetails ? ` · ${a.priorActivityDetails}` : ''}</p>
                          </>
                        )}
                        {a.comments && (
                          <>
                            <h3 className="mt-3 text-xs text-fg-muted">Comments / questions</h3>
                            <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{a.comments}</p>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
            {u.enrollments.length > 0 && (
              <Card>
                <CardHeader title="Enrolled tracks" />
                <CardBody>
                  <ul className="space-y-2">
                    {u.enrollments.map((t) => (
                      <li key={t.trackId} className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-fg">{t.trackTitle}</span>
                        <span className="flex items-center gap-2 text-xs text-fg-muted">
                          <Badge tone={t.status === 'active' ? 'success' : 'neutral'} className="capitalize">{t.status}</Badge>
                          Since {formatDate(t.at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            )}
          </>
        )}
      </div>
    </>
  )
}
