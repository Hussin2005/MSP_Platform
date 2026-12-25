import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardHeader, DataTable, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listApplications, STATUS_LABEL } from '@/services/applications'
import { getTrackStats, listTrackEnrollments, listTrackInstructors } from '@/services/tracks'
import { formatDate } from '@/utils/format'
import { statusTone } from '../student/StudentApplicationsPage'

export function AdminTrackViewPage() {
  const { trackId = '' } = useParams()
  const stats = useAsyncData(getTrackStats, [])
  const apps = useAsyncData(async () => (await listApplications()).filter((a) => a.trackId === trackId), [trackId])
  const students = useAsyncData(() => listTrackEnrollments(trackId), [trackId])
  const instructors = useAsyncData(() => listTrackInstructors(trackId), [trackId])
  const track = stats.data?.find((t) => t.trackId === trackId)
  const err = stats.error || apps.error || students.error || instructors.error

  if (stats.loading && !stats.data) return <Skeleton className="h-48 w-full" />

  return (
    <>
      <p className="mb-3 text-sm"><Link className="text-brand hover:underline" to="/admin/tracks">&larr; Back to tracks</Link></p>
      <PageHeader
        title={track?.title ?? 'Track'}
        description={track ? `${track.category ? `${track.category} · ` : ''}${track.students} students · ${track.instructors} instructors` : undefined}
        actions={track && <Badge tone={track.status === 'published' ? 'success' : track.status === 'closed' ? 'danger' : 'neutral'} className="capitalize">{track.status}</Badge>}
      />
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{err}</p>}
      <div className="space-y-4">
        <Card>
          <CardHeader title="Instructors" />
          <DataTable
            caption="Instructors"
            loading={instructors.loading}
            rows={instructors.data ?? []}
            rowKey={(i) => i.instructorId}
            emptyTitle="No instructor assigned"
            columns={[
              { key: 'n', header: 'Instructor', sortValue: (i) => i.name,
                cell: (i) => <Link className="font-medium text-brand hover:underline" to={`/admin/users/${i.instructorId}`}>{i.name}</Link> },
            ]}
          />
        </Card>
        <Card>
          <CardHeader title="Applications" description={`${apps.data?.length ?? 0} for this track`} />
          <DataTable
            caption="Applications"
            loading={apps.loading}
            rows={apps.data ?? []}
            rowKey={(a) => a.id}
            emptyTitle="No applications yet"
            columns={[
              { key: 's', header: 'Applicant', sortValue: (a) => a.studentName,
                cell: (a) => <Link className="font-medium text-brand hover:underline" to={`/admin/users/${a.studentId}`}>{a.studentName}</Link> },
              { key: 'e', header: 'Email', sortValue: (a) => a.studentEmail, cell: (a) => a.studentEmail },
              { key: 'st', header: 'Status', sortValue: (a) => STATUS_LABEL[a.status], cell: (a) => <Badge tone={statusTone[a.status]}>{STATUS_LABEL[a.status]}</Badge> },
              { key: 'd', header: 'Applied', sortValue: (a) => a.createdAt, sortFirst: 'desc', cell: (a) => formatDate(a.createdAt) },
              { key: 'act', header: '', align: 'end', cell: (a) => <Link className="text-sm text-brand hover:underline" to={`/admin/applications/${a.id}`}>View application</Link> },
            ]}
          />
        </Card>
        <Card>
          <CardHeader title="Enrolled students" description={`${(students.data ?? []).filter((s) => s.status === 'active').length} active`} />
          <DataTable
            caption="Enrolled students"
            loading={students.loading}
            rows={students.data ?? []}
            rowKey={(s) => s.studentId}
            emptyTitle="No students enrolled yet"
            columns={[
              { key: 'n', header: 'Student', sortValue: (s) => s.fullName,
                cell: (s) => <Link className="font-medium text-brand hover:underline" to={`/admin/users/${s.studentId}`}>{s.fullName}</Link> },
              { key: 'e', header: 'Email', sortValue: (s) => s.email, cell: (s) => s.email },
              { key: 'st', header: 'Status', sortValue: (s) => s.status, cell: (s) => <Badge tone={s.status === 'active' ? 'success' : 'neutral'} className="capitalize">{s.status}</Badge> },
              { key: 'd', header: 'Enrolled', sortValue: (s) => s.enrolledAt, sortFirst: 'desc', cell: (s) => formatDate(s.enrolledAt) },
            ]}
          />
        </Card>
      </div>
    </>
  )
}
