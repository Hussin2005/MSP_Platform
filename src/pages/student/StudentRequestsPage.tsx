import { useState } from 'react'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, ConfirmDialog, DataTable, type BadgeTone } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { formatDate } from '@/utils/format'
import { cancelRequest, getMyRequests, type EnrollmentRequest, type RequestStatus } from '@/services/learning'

const tone: Record<RequestStatus, BadgeTone> = { pending: 'warning', approved: 'success', rejected: 'danger', cancelled: 'neutral' }

export function StudentRequestsPage() {
  const { toast } = useToast()
  const { data, loading, error, reload } = useAsyncData(getMyRequests, [])
  const [target, setTarget] = useState<EnrollmentRequest | null>(null)

  async function cancel() {
    if (!target) return
    try {
      await cancelRequest(target.id)
      toast({ title: 'Request cancelled', tone: 'success' })
      setTarget(null)
      await reload()
    } catch (e) {
      toast({ title: 'Could not cancel', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    }
  }

  return (
    <>
      <PageHeader title="My requests" description="Your enrollment requests and their status." />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Card>
        <DataTable
          caption="Enrollment requests"
          loading={loading}
          rows={data ?? []}
          rowKey={(r) => r.id}
          emptyTitle="No requests yet"
          emptyDescription="Browse courses to request enrollment."
          columns={[
            { key: 'course', header: 'Course', cell: (r) => <span className="font-medium text-fg">{r.courseTitle}</span> },
            { key: 'status', header: 'Status', cell: (r) => <Badge tone={tone[r.status]} className="capitalize">{r.status}</Badge> },
            { key: 'date', header: 'Requested', cell: (r) => formatDate(r.createdAt) },
            { key: 'act', header: '', align: 'end', cell: (r) => (r.status === 'pending' ? <Button size="sm" variant="ghost" onClick={() => setTarget(r)}>Cancel</Button> : null) },
          ]}
        />
      </Card>
      <ConfirmDialog open={target !== null} title="Cancel this request?" description={target ? `Your request for ${target.courseTitle} will be withdrawn.` : ''} confirmLabel="Cancel request" cancelLabel="Keep it" destructive onConfirm={cancel} onCancel={() => setTarget(null)} />
    </>
  )
}
