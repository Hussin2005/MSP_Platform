import { useState } from 'react'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, DataTable, Pagination, Select, type Column } from '@/components/ui'
import { StatCard } from '@/features/analytics/widgets'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getEmailSummary, listEmailDeliveries, retryEmail, type EmailDelivery } from '@/services/analytics'

const PAGE = 15
const tone = (s: string) => (s === 'sent' ? 'success' : s === 'failed' ? 'danger' : 'warning')

/** Delivery status of application emails. Bodies are never shown here. */
export function AdminEmailsPage() {
  const { toast } = useToast()
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const summary = useAsyncData(getEmailSummary, [])
  const list = useAsyncData(() => listEmailDeliveries(status || null, PAGE, (page - 1) * PAGE), [status, page])
  const rows = list.data ?? []
  const total = rows[0]?.totalCount ?? 0

  async function retry(id: string) {
    try { await retryEmail(id); toast({ title: 'Email queued again', tone: 'success' }); void list.reload(); void summary.reload() }
    catch (e) { toast({ title: e instanceof Error ? e.message : 'Could not retry', tone: 'error' }) }
  }

  const columns: Column<EmailDelivery>[] = [
    { key: 'kind', header: 'Type', cell: (r) => r.kind.replace(/_/g, ' ') },
    { key: 'to', header: 'Recipient', cell: (r) => <div><p className="font-medium text-fg">{r.recipientName || r.toEmail}</p><p className="text-xs text-fg-muted">{r.toEmail}</p></div> },
    { key: 'status', header: 'Status', cell: (r) => <Badge tone={tone(r.status)}>{r.status}</Badge> },
    { key: 'att', header: 'Attempts', align: 'end', cell: (r) => r.attempts },
    { key: 'err', header: 'Last error', cell: (r) => <span className="text-xs text-fg-muted">{r.lastError ?? ''}</span> },
    { key: 'at', header: 'Queued', cell: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'act', header: '', align: 'end', cell: (r) => (r.status === 'failed' ? <Button size="sm" variant="secondary" onClick={() => void retry(r.id)}>Retry</Button> : null) },
  ]

  return (
    <>
      <PageHeader title="Email delivery" description="Status of application emails sent to instructors, admins and students." />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Sent" value={summary.data?.sent} testId="em-sent" />
        <StatCard label="Queued" value={summary.data?.pending} testId="em-pending" />
        <StatCard label="Failed" value={summary.data?.failed} testId="em-failed" />
      </div>
      {(list.error || summary.error) && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{list.error ?? summary.error}</p>}
      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <p className="text-sm text-fg-muted">Failed emails are retried automatically up to 5 times. You can queue them again here.</p>
          <Select aria-label="Status filter" className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}
            options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Queued' }, { value: 'sent', label: 'Sent' }, { value: 'failed', label: 'Failed' }]} />
        </div>
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} caption="Email deliveries" loading={list.loading && !list.data} emptyTitle="No emails yet" emptyDescription="Application emails appear here once they are queued." />
        {total > PAGE && <Pagination page={page} pageSize={PAGE} total={total} onPageChange={setPage} />}
      </Card>
    </>
  )
}
