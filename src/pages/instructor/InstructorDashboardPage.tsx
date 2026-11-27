import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyTeachingTrack } from '@/services/learning'

export function InstructorDashboardPage() {
  const { context } = useAuth()
  const { data, loading, error } = useAsyncData(getMyTeachingTrack, [])
  return (
    <>
      <PageHeader title={`Welcome${context?.fullName ? `, ${context.fullName}` : ''}`} description="Instructor dashboard." />
      <Card>
        <CardHeader title="Your track" description="The track an administrator assigned to you. An instructor teaches one track." />
        <CardBody>
          {loading ? (
            <Skeleton className="h-9 w-24" />
          ) : error ? (
            <p role="alert" className="text-sm text-danger">{error}</p>
          ) : data ? (
            <p className="text-2xl font-semibold text-fg">{data.title}</p>
          ) : (
            <EmptyState icon={<BookIcon width={24} height={24} />} title="No track assigned yet" description="An administrator will assign you to a track." />
          )}
        </CardBody>
      </Card>
    </>
  )
}
