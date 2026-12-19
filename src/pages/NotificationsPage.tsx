import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { BellIcon } from '@/components/icons'
import { Button, Card, EmptyState, Pagination, Select, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useClampPage, usePersistedPage, usePersistedState } from '@/hooks/usePersistedState'
import { listNotificationPage, listPreferences, markAllRead, markRead } from '@/services/notifications'

const PAGE = 15

export function NotificationsPage() {
  const [page, setPage] = usePersistedPage('notifications.page')
  const [category, setCategory] = usePersistedState('notifications.category', '')
  const [unreadOnly, setUnreadOnly] = usePersistedState('notifications.unreadOnly', false)
  const [order, setOrder] = usePersistedState('notifications.order', 'newest')
  const cats = useAsyncData(listPreferences, [])
  const { data, loading, error, reload } = useAsyncData(() => listNotificationPage(page, PAGE, category || null, unreadOnly, order === 'newest'), [page, category, unreadOnly, order])
  const items = data?.items ?? []
  const unread = items.filter((n) => !n.readAt).length
  const pageSafe = useClampPage(page, setPage, data?.total ?? 0, PAGE, !loading)
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Updates about applications, sessions, assignments, grades, attendance and points."
        actions={unread > 0 ? <Button size="sm" variant="secondary" onClick={() => void markAllRead().then(reload)}>Mark all as read</Button> : undefined}
      />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <Select aria-label="Category" className="w-56" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }}
            options={[{ value: '', label: 'All categories' }, ...(cats.data ?? []).map((c) => ({ value: c.category, label: c.label }))]} />
          <label className="flex items-center gap-2 text-sm text-fg-muted">
            <input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1) }} /> Unread only
          </label>
          <Select aria-label="Sort notifications" className="w-44" value={order} onChange={(e) => { setOrder(e.target.value); setPage(1) }}
            options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }]} />
          <Link className="ms-auto text-sm text-brand hover:underline" to="/settings">Notification settings</Link>
        </div>
        {loading && !data ? (
          <Skeleton className="m-4 h-16" />
        ) : items.length === 0 ? (
          <EmptyState icon={<BellIcon width={24} height={24} />} title="You're all caught up" description="New notifications will appear here." />
        ) : (
          <ul className="divide-y divide-border">
            {items.map((n) => (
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
        {(data?.total ?? 0) > PAGE && <Pagination page={pageSafe} pageSize={PAGE} total={data?.total ?? 0} onPageChange={setPage} />}
      </Card>
    </>
  )
}
