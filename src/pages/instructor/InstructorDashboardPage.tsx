import { Link } from 'react-router-dom'
import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { pendingApplicationCount } from '@/services/applications'
import { getMyTeachingTrack } from '@/services/learning'

export function InstructorDashboardPage() {
  const { context } = useAuth()
  const { data, loading, error } = useAsyncData(getMyTeachingTrack, [])
  const open = useAsyncData(pendingApplicationCount, [])
  return (
    <>
      <PageHeader title={`Welcome${context?.displayName ? `, ${context.displayName}` : ''}`} description="Instructor dashboard." />
      <Card>
        <CardHeader title="Your track" description="The track an administrator assigned to you. An instructor teaches one track." />
        <CardBody>
          {loading ? (
            <Skeleton className="h-9 w-24" />
          ) : error ? (
            <p role="alert" className="text-sm text-danger">{error}</p>
          ) : data ? (
            <>
              <p className="text-2xl font-semibold text-fg">{data.title}</p>
              <Link className="mt-2 inline-block text-sm text-brand hover:underline" to="/instructor/track">Manage sessions and materials</Link>
            </>
          ) : (
            <EmptyState icon={<BookIcon width={24} height={24} />} title="No track assigned yet" description="An administrator will assign you to a track." />
          )}
        </CardBody>
      </Card>
      <Card className="mt-4">
        <CardHeader title="Applications" description="Open applications (pending or interview scheduled) for your track." />
        <CardBody>
          <p className="text-2xl font-semibold text-fg">{open.data ?? '-'}</p>
          <Link className="mt-2 inline-block text-sm text-brand hover:underline" to="/instructor/applications">Review applications</Link>
        </CardBody>
      </Card>
    </>
  )
}
