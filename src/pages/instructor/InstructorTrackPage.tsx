import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, Skeleton } from '@/components/ui'
import { TrackContentManager } from '@/features/content/TrackContentManager'
import { TrackDetailsEditor } from '@/features/tracks/TrackDetailsEditor'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyTeachingTrack } from '@/services/learning'

/** Sessions and materials of the instructor's own track. */
export function InstructorTrackPage() {
  const { data, loading, error } = useAsyncData(getMyTeachingTrack, [])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!data) {
    return (
      <>
        <PageHeader title="My track" />
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No track assigned yet" description="An administrator will assign you to a track." /></Card>
      </>
    )
  }
  return (
    <>
      <PageHeader title={data.title} description="Manage your track details, sessions and learning materials." />
      <div className="space-y-4">
        <TrackDetailsEditor trackId={data.id} />
        <TrackContentManager trackId={data.id} trackTitle={data.title} />
      </div>
    </>
  )
}
