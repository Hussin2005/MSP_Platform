import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, Skeleton } from '@/components/ui'
import { PointsManager } from '@/features/gamification/PointsManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyTeachingTrack } from '@/services/learning'

/** Points of the instructor's own track: award, read the ledger, see the rules that apply. */
export function InstructorPointsPage() {
  const { data, loading, error } = useAsyncData(getMyTeachingTrack, [])
  if (loading && !data) return <Skeleton className="h-40 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!data) {
    return (
      <>
        <PageHeader title="Points" />
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No track assigned yet" description="An administrator will assign you to a track." /></Card>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Points" description={`Award points in ${data.title} and follow every entry.`} />
      <PointsManager trackId={data.id} isAdmin={false} />
    </>
  )
}
