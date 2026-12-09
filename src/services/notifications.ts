import { db, dbError } from './db'

export interface AppNotification {
  id: string
  type: string
  title: string
  body: string | null
  link: string | null
  readAt: string | null
  createdAt: string
}

export async function listNotifications(): Promise<AppNotification[]> {
  const { data, error } = await db().from('notifications').select('id, type, title, body, link, read_at, created_at').order('created_at', { ascending: false }).limit(100)
  if (error) throw dbError(error)
  return (data ?? []).map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at }))
}

export async function markRead(id: string): Promise<void> {
  const { error } = await db().from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)
  if (error) throw dbError(error)
}

export async function markAllRead(): Promise<void> {
  const { error } = await db().from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
  if (error) throw dbError(error)
}

export interface NotificationPage { items: AppNotification[]; total: number }

/** One page of notifications. Filters and the order run in the database. */
export async function listNotificationPage(page: number, pageSize: number, category: string | null, unreadOnly: boolean, newestFirst = true): Promise<NotificationPage> {
  let q = db().from('notifications').select('id, type, title, body, link, read_at, created_at', { count: 'exact' })
  if (category) q = q.eq('category', category)
  if (unreadOnly) q = q.is('read_at', null)
  const from = (page - 1) * pageSize
  const { data, error, count } = await q.order('created_at', { ascending: !newestFirst }).range(from, from + pageSize - 1)
  if (error) throw dbError(error)
  return {
    total: count ?? 0,
    items: (data ?? []).map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at })),
  }
}

export async function unreadCount(): Promise<number> {
  const { data, error } = await db().rpc('unread_notification_count')
  if (error) throw dbError(error)
  return Number(data ?? 0)
}

export interface NotificationPreference { category: string; label: string; description: string; isCritical: boolean; inApp: boolean }

export async function listPreferences(): Promise<NotificationPreference[]> {
  const { data, error } = await db().rpc('my_notification_preferences')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    category: r.category as string, label: r.label as string, description: r.description as string, isCritical: r.is_critical as boolean, inApp: r.in_app as boolean,
  }))
}

export async function setPreference(category: string, enabled: boolean): Promise<void> {
  const { error } = await db().rpc('set_notification_preference', { _category: category, _enabled: enabled })
  if (error) throw dbError(error)
}
