import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { BellIcon } from '@/components/icons'
import { Button, Card, EmptyState, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listNotifications, markAllRead, markRead } from '@/services/notifications'

export function NotificationsPage() {
  const { data, loading, error, reload } = useAsyncData(listNotifications, [])
  const unread = (data ?? []).filter((n) => !n.readAt).length
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Updates about applications, enrollments and decisions."
        actions={unread > 0 ? <Button size="sm" variant="secondary" onClick={() => void markAllRead().then(reload)}>Mark all as read</Button> : undefined}
      />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Card>
        {loading && !data ? (
          <Skeleton className="m-4 h-16" />
        ) : !data || data.length === 0 ? (
          <EmptyState icon={<BellIcon width={24} height={24} />} title="You're all caught up" description="New notifications will appear here." />
        ) : (
          <ul className="divide-y divide-border">
            {data.map((n) => (
              <li key={n.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div>
                  <p className={n.readAt ? 'text-sm text-fg-muted' : 'text-sm font-semibold text-fg'}>{n.title}</p>
                  {n.body && <p className="text-sm text-fg-muted">{n.body}</p>}
                  <p className="mt-1 text-xs text-fg-subtle">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {n.link && <Link className="text-sm text-brand hover:underline" to={n.link} onClick={() => void markRead(n.id)}>Open</Link>}
                  {!n.readAt && <Button size="sm" variant="ghost" onClick={() => void markRead(n.id).then(reload)}>Mark read</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
