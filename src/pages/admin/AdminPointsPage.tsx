import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, Skeleton } from '@/components/ui'
import { PointsManager } from '@/features/gamification/PointsManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { getTrackStats } from '@/services/tracks'
import { TrackPicker } from '@/pages/gamification/TrackPicker'

/** Points administration: awards, the ledger, the rules and the instructor limit. */
export function AdminPointsPage() {
  const tracks = useAsyncData(() => getTrackStats(), [])
  const [trackId, setTrackId] = usePersistedState('admin.points.track', '')
  if (tracks.loading && !tracks.data) return <Skeleton className="h-40 w-full" />
  if (tracks.error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{tracks.error}</p>
  const list = (tracks.data ?? []).map((t) => ({ id: t.trackId, title: t.title }))
  // A remembered track that no longer exists falls back to the first one.
  const active = list.some((t) => t.id === trackId) ? trackId : (list[0]?.id ?? '')
  return (
    <>
      <PageHeader title="Points" description="Rules, awards, the ledger and reversals." />
      {list.length === 0 ? (
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No tracks yet" description="Create a track first." /></Card>
      ) : (
        <>
          <TrackPicker tracks={list} value={active} onChange={setTrackId} />
          <PointsManager trackId={active} isAdmin />
        </>
      )}
    </>
  )
}
