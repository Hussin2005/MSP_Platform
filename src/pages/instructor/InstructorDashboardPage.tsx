import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { countAssignedCourses } from '@/services/learning'

export function InstructorDashboardPage() {
  const { context } = useAuth()
  const { data, loading, error } = useAsyncData(countAssignedCourses, [])
  return (
    <>
      <PageHeader title={`Welcome${context?.fullName ? `, ${context.fullName}` : ''}`} description="Instructor dashboard." />
      <Card>
        <CardHeader title="Your courses" description="Courses an administrator assigns to you." />
        <CardBody>
          {loading ? (
            <Skeleton className="h-9 w-24" />
          ) : error ? (
            <p role="alert" className="text-sm text-danger">{error}</p>
          ) : (
            <>
              <p className="text-3xl font-semibold text-fg">{data}</p>
              {data === 0 && <EmptyState icon={<BookIcon width={24} height={24} />} title="No courses assigned yet" description="Course management arrives in a later phase." />}
            </>
          )}
        </CardBody>
      </Card>
    </>
  )
}
