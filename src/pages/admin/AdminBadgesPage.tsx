import { PageHeader } from '@/components/PageHeader'
import { Skeleton } from '@/components/ui'
import { BadgesManager } from '@/features/gamification/BadgesManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackStats } from '@/services/tracks'

/** Badge definitions and awards across the platform. */
export function AdminBadgesPage() {
  const tracks = useAsyncData(() => getTrackStats(), [])
  if (tracks.loading && !tracks.data) return <Skeleton className="h-40 w-full" />
  const list = (tracks.data ?? []).map((t) => ({ id: t.trackId, title: t.title }))
  return (
    <>
      <PageHeader title="Badges" description="Platform badges and track badges, who earned them and why." />
      <BadgesManager isAdmin tracks={list} />
    </>
  )
}
