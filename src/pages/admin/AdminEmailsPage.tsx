import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardHeader, DataTable, Pagination, Select, type Column } from '@/components/ui'
import { StatCard } from '@/features/analytics/widgets'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useClampPage, usePersistedPage, usePersistedState } from '@/hooks/usePersistedState'
import type { SortState } from '@/lib/sort'
import { getEmailSummary, listAuthEmails, listEmailDeliveries, retryEmail, type AuthEmail, type EmailDelivery } from '@/services/analytics'

const PAGE = 15
const tone = (s: string) => (s === 'sent' ? 'success' : s === 'failed' ? 'danger' : 'warning')

const ACCOUNT_KIND: Record<string, string> = {
  email_confirmation: 'Email confirmation',
  password_reset: 'Password reset',
  email_change: 'Email change',
}
/** A confirmation is only done when the address is confirmed; the link emails are sent by the auth server. */
const accountStatus = (r: AuthEmail) => (r.kind === 'email_confirmation' ? (r.status === 'confirmed' ? 'Confirmed' : 'Not confirmed yet') : 'Sent')
const accountTone = (r: AuthEmail) => (r.status === 'waiting' ? 'warning' : 'success')

/** Delivery of platform emails: the application/invitation queue, then the account emails the auth server sends. */
export function AdminEmailsPage() {
  const { toast } = useToast()
  // Filters, sorts and the page of each list are remembered for this browser tab, so a refresh or a
  // detour keeps them.
  const [status, setStatus] = usePersistedState('admin.emails.status', '')
  const [page, setPage] = usePersistedPage('admin.emails.page')
  const [kind, setKind] = usePersistedState('admin.emails.kind', '')
  const [accountPage, setAccountPage] = usePersistedPage('admin.emails.accountPage')
  const [sort, setSort] = usePersistedState<SortState | null>('admin.emails.sort', null)
  const [accountSort, setAccountSort] = usePersistedState<SortState | null>('admin.emails.accountSort', null)
  const summary = useAsyncData(getEmailSummary, [])
  const list = useAsyncData(() => listEmailDeliveries(status || null, PAGE, (page - 1) * PAGE, sort), [status, page, sort?.key, sort?.direction])
  const account = useAsyncData(() => listAuthEmails(kind || null, PAGE, (accountPage - 1) * PAGE, accountSort), [kind, accountPage, accountSort?.key, accountSort?.direction])
  const rows = list.data ?? []
  const total = rows[0]?.totalCount ?? 0
  const accountRows = account.data ?? []
  const accountTotal = accountRows[0]?.totalCount ?? 0
  const pageSafe = useClampPage(page, setPage, total, PAGE, !list.loading)
  const accountPageSafe = useClampPage(accountPage, setAccountPage, accountTotal, PAGE, !account.loading)

  async function retry(id: string) {
    try { await retryEmail(id); toast({ title: 'Email queued again', tone: 'success' }); void list.reload(); void summary.reload() }
    catch (e) { toast({ title: e instanceof Error ? e.message : 'Could not retry', tone: 'error' }) }
  }

  const columns: Column<EmailDelivery>[] = [
    { key: 'kind', header: 'Type', sortValue: (r) => r.kind, cell: (r) => r.kind.replace(/_/g, ' ') },
    { key: 'to', header: 'Recipient', sortValue: (r) => r.recipientName || r.toEmail, cell: (r) => <div><p className="font-medium text-fg">{r.recipientName || r.toEmail}</p><p className="text-xs text-fg-muted">{r.toEmail}</p></div> },
    { key: 'status', header: 'Status', sortValue: (r) => r.status, cell: (r) => <Badge tone={tone(r.status)}>{r.status}</Badge> },
    { key: 'att', header: 'Attempts', align: 'end', sortValue: (r) => r.attempts, sortFirst: 'desc', cell: (r) => r.attempts },
    { key: 'err', header: 'Last error', sortValue: (r) => r.lastError, cell: (r) => <span className="text-xs text-fg-muted">{r.lastError ?? ''}</span> },
    { key: 'at', header: 'Queued', sortValue: (r) => r.createdAt, sortFirst: 'desc', cell: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'act', header: '', align: 'end', cell: (r) => (r.status === 'failed' ? <Button size="sm" variant="secondary" onClick={() => void retry(r.id)}>Retry</Button> : null) },
  ]

  const accountColumns: Column<AuthEmail>[] = [
    { key: 'kind', header: 'Type', sortValue: (r) => ACCOUNT_KIND[r.kind] ?? r.kind, cell: (r) => ACCOUNT_KIND[r.kind] ?? r.kind.replace(/_/g, ' ') },
    { key: 'to', header: 'Recipient', sortValue: (r) => r.recipientName || r.email, cell: (r) => <div><p className="font-medium text-fg">{r.recipientName || r.email}</p><p className="text-xs text-fg-muted">{r.email}</p></div> },
    { key: 'status', header: 'Status', sortValue: (r) => accountStatus(r), cell: (r) => <Badge tone={accountTone(r)}>{accountStatus(r)}</Badge> },
    { key: 'at', header: 'Sent', sortValue: (r) => r.sentAt, sortFirst: 'desc', cell: (r) => new Date(r.sentAt).toLocaleString() },
  ]

  return (
    <>
      <PageHeader title="Email delivery" description="Application, invitation and account emails: what the platform queued and what Supabase Auth sent." />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Sent" value={summary.data?.sent} testId="em-sent" />
        <StatCard label="Queued" value={summary.data?.pending} testId="em-pending" />
        <StatCard label="Failed" value={summary.data?.failed} testId="em-failed" />
      </div>
      {(list.error || summary.error) && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{list.error ?? summary.error}</p>}
      <Card className="mb-6">
        <CardHeader
          title="Application and invitation emails"
          description="Queued by the platform and sent through the platform's Gmail. Failed emails are retried automatically up to 5 times."
          action={
            <Select aria-label="Status filter" className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}
              options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Queued' }, { value: 'sent', label: 'Sent' }, { value: 'failed', label: 'Failed' }]} />
          }
        />
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} caption="Email deliveries" manualSort sort={sort} onSortChange={(next) => { setPage(1); setSort(next) }} loading={list.loading && !list.data} emptyTitle="No emails yet" emptyDescription="Application emails appear here once they are queued." />
        {total > PAGE && <Pagination page={pageSafe} pageSize={PAGE} total={total} onPageChange={setPage} />}
      </Card>

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Confirmations sent" value={summary.data?.authConfirmationSent} testId="em-auth-confirmations" />
        <StatCard label="Waiting to confirm" value={summary.data?.authWaiting} testId="em-auth-waiting" />
        <StatCard label="Password resets" value={summary.data?.authResetSent} testId="em-auth-resets" />
      </div>
      {account.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{account.error}</p>}
      <Card>
        <CardHeader
          title="Account emails"
          description="Confirmation, password-reset and email-change emails. Supabase Auth sends these itself, to the address on the account; the latest email to each address is listed, and they cannot be retried from here."
          action={
            <Select aria-label="Account email filter" className="w-44" value={kind} onChange={(e) => { setKind(e.target.value); setAccountPage(1) }}
              options={[{ value: '', label: 'All' }, { value: 'email_confirmation', label: 'Email confirmation' }, { value: 'password_reset', label: 'Password reset' }, { value: 'email_change', label: 'Email change' }]} />
          }
        />
        <DataTable columns={accountColumns} rows={accountRows} rowKey={(r) => r.id} caption="Account emails" manualSort sort={accountSort} onSortChange={(next) => { setAccountPage(1); setAccountSort(next) }} loading={account.loading && !account.data} emptyTitle="No account emails yet" emptyDescription="Confirmation and password-reset emails appear here once Supabase Auth sends one." />
        {accountTotal > PAGE && <Pagination page={accountPageSafe} pageSize={PAGE} total={accountTotal} onPageChange={setAccountPage} />}
      </Card>
    </>
  )
}
