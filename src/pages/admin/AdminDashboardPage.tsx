import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardBody, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { adminStats } from '@/services/admin'

function Stat({ label, value, to, hint }: { label: string; value: number | undefined; to?: string; hint: string }) {
  const body = (
    <CardBody>
      <p className="text-sm text-fg-muted">{label}</p>
      <div className="mt-1 text-3xl font-semibold text-fg">{value === undefined ? <Skeleton className="h-9 w-16" /> : value}</div>
      <p className="mt-1 text-xs text-fg-subtle">{hint}</p>
    </CardBody>
  )
  return <Card className={to ? 'transition-colors hover:border-brand' : undefined}>{to ? <Link to={to}>{body}</Link> : body}</Card>
}

export function AdminDashboardPage() {
  const { data, error } = useAsyncData(adminStats, [])
  return (
    <>
      <PageHeader title="Admin dashboard" description="Accounts and access across MSP Platform." />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Registered users" value={data?.users} to="/admin/users" hint="Manage roles and status" />
        <Stat label="Pending instructor invites" value={data?.pendingInvites} to="/admin/users" hint="Waiting for the person to register" />
        <Stat label="Pending enrollment requests" value={data?.pendingRequests} to="/admin/tracks" hint="Approve or reject on the Tracks page" />
      </div>
    </>
  )
}
