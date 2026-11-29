import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { ContactPhone } from '@/components/ContactPhone'
import { Badge, Card, DataTable, Select } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listApplications, STATUS_LABEL, type ApplicationStatus } from '@/services/applications'
import { formatDate } from '@/utils/format'
import { statusTone } from '../student/StudentApplicationsPage'

/** Shared by instructors (their track only) and admins (all tracks). The database decides what each role can see. */
export function ApplicationsListPage({ basePath }: { basePath: '/instructor/applications' | '/admin/applications' }) {
  const [status, setStatus] = useState<ApplicationStatus | ''>('')
  const { data, loading, error } = useAsyncData(() => listApplications(status || undefined), [status])
  return (
    <>
      <PageHeader
        title="Applications"
        description="Review applications, call the applicant to agree an interview time, then decide."
        actions={
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ApplicationStatus | '')}
            options={[{ value: '', label: 'All statuses' }, ...(Object.keys(STATUS_LABEL) as ApplicationStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
          />
        }
      />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Card>
        <DataTable
          caption="Applications"
          loading={loading}
          rows={data ?? []}
          rowKey={(r) => r.id}
          emptyTitle="No applications"
          emptyDescription="Applications to your tracks appear here."
          columns={[
            { key: 'stu', header: 'Student', cell: (r) => <Link className="font-medium text-brand hover:underline" to={`${basePath}/${r.id}`}>{r.studentName}</Link> },
            { key: 'phone', header: 'Phone', cell: (r) => <ContactPhone phone={r.studentPhone} /> },
            { key: 'trk', header: 'Track', cell: (r) => r.trackTitle },
            { key: 'status', header: 'Status', cell: (r) => <Badge tone={statusTone[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
            { key: 'date', header: 'Applied', cell: (r) => formatDate(r.createdAt) },
          ]}
        />
      </Card>
    </>
  )
}
