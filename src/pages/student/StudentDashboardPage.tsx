import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, CardBody, CardHeader, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyEnrolledCourseIds, getMyRequests } from '@/services/learning'

export function StudentDashboardPage() {
  const { context } = useAuth()
  const { data, loading, error } = useAsyncData(async () => {
    const [requests, enrolled] = await Promise.all([getMyRequests(), getMyEnrolledCourseIds()])
    return { pending: requests.filter((r) => r.status === 'pending').length, enrolled: enrolled.length }
  }, [])
  return (
    <>
      <PageHeader
        title={`Welcome${context?.fullName ? `, ${context.fullName}` : ''}`}
        description="Student dashboard."
        actions={
          <Link to="/student/catalog">
            <Button>Browse courses</Button>
          </Link>
        }
      />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="My courses" description="Courses you are enrolled in." />
          <CardBody>{loading ? <Skeleton className="h-9 w-12" /> : <p className="text-3xl font-semibold text-fg">{data?.enrolled ?? 0}</p>}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Pending requests" description="Waiting for approval." />
          <CardBody>
            {loading ? <Skeleton className="h-9 w-12" /> : <p className="text-3xl font-semibold text-fg">{data?.pending ?? 0}</p>}
            <Link to="/student/requests" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">
              View my requests
            </Link>
          </CardBody>
        </Card>
      </div>
    </>
  )
}
