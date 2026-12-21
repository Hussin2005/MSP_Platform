import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, DataTable, type BadgeTone } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { formatDate } from '@/utils/format'
import { getMyApplications, STATUS_LABEL, type ApplicationStatus } from '@/services/applications'

/** Statuses that carry a decision date: the acceptance, the rejection, or the move to waiting. */
const decidedStatuses: ApplicationStatus[] = ['waiting', 'accepted', 'rejected']

export const statusTone: Record<ApplicationStatus, BadgeTone> = { pending: 'warning', interview_scheduled: 'brand', waiting: 'neutral', accepted: 'success', rejected: 'danger' }

export function StudentApplicationsPage() {
  const { data, loading, error } = useAsyncData(getMyApplications, [])
  return (
    <>
      <PageHeader title="My applications" description="Your track applications and where each one stands." />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Card>
        <DataTable
          caption="Track applications"
          loading={loading}
          rows={data ?? []}
          rowKey={(r) => r.id}
          emptyTitle="No applications yet"
          emptyDescription="Browse tracks and apply to the ones you want to join."
          columns={[
            { key: 'track', header: 'Track', sortValue: (r) => r.trackTitle, cell: (r) => <span className="font-medium text-fg">{r.trackTitle}</span> },
            { key: 'status', header: 'Status', sortValue: (r) => STATUS_LABEL[r.status], cell: (r) => <Badge tone={statusTone[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
            {
              key: 'detail',
              header: 'Details',
              cell: (r) =>
                r.status === 'interview_scheduled' && r.interviewAt ? (
                  <span>Interview {new Date(r.interviewAt).toLocaleString()}{r.interviewLocation ? ` · ${r.interviewLocation}` : ''}</span>
                ) : r.status === 'accepted' ? (
                  <span>You now have access to this track.</span>
                ) : r.status === 'rejected' ? (
                  <span>
                    {r.decisionNote || 'Not accepted this time.'}{' '}
                    <span className="text-fg-muted">You cannot apply to this track again.</span>
                  </span>
                ) : (
                  <span className="text-fg-muted">Waiting for a review.</span>
                ),
            },
            { key: 'date', header: 'Applied', sortValue: (r) => r.createdAt, sortFirst: 'desc', cell: (r) => formatDate(r.createdAt) },
            { key: 'decided', header: 'Decided', sortValue: (r) => r.statusChangedAt, sortFirst: 'desc', cell: (r) => (decidedStatuses.includes(r.status) ? formatDate(r.statusChangedAt) : <span className="text-fg-muted">-</span>) },
          ]}
        />
      </Card>
    </>
  )
}
