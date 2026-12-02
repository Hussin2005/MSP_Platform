import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Skeleton } from '@/components/ui'
import { TrackWorkspace } from '@/features/tracks/TrackWorkspace'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackBasics } from '@/services/content'

/** The same track page the instructor sees, opened by an admin for any track. */
export function AdminTrackViewPage() {
  const { trackId = '' } = useParams()
  const { data, loading, error } = useAsyncData(() => getTrackBasics(trackId), [trackId])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (error || !data) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error ?? 'Track not found'}</p>
  return (
    <>
      <PageHeader title={data.title} description="Manage your track details, sessions and learning materials." actions={<Link to="/admin/tracks"><Button variant="secondary">Back to tracks</Button></Link>} />
      <TrackWorkspace trackId={data.id} trackTitle={data.title} />
    </>
  )
}
