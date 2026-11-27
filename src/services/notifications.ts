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
