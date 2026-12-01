import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, CardBody, CardHeader, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyApplications } from '@/services/applications'
import { getMyEnrolledTrackIds } from '@/services/learning'

export function StudentDashboardPage() {
  const { context } = useAuth()
  const { data, loading, error } = useAsyncData(async () => {
    const [applications, enrolled] = await Promise.all([getMyApplications(), getMyEnrolledTrackIds()])
    return { pending: applications.filter((a) => a.status === 'pending' || a.status === 'interview_scheduled' || a.status === 'waiting').length, enrolled: enrolled.length }
  }, [])
  return (
    <>
      <PageHeader
        title={`Welcome${context?.displayName ? `, ${context.displayName}` : ''}`}
        description="Student dashboard."
        actions={
          <Link to="/student/catalog">
            <Button>Browse tracks</Button>
          </Link>
        }
      />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="My tracks" description="Tracks you are enrolled in." />
          <CardBody>{loading ? <Skeleton className="h-9 w-12" /> : <p className="text-3xl font-semibold text-fg">{data?.enrolled ?? 0}</p>}
            <Link to="/student/tracks" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">Open my tracks</Link></CardBody>
        </Card>
        <Card>
          <CardHeader title="Open applications" description="Pending or interview scheduled." />
          <CardBody>
            {loading ? <Skeleton className="h-9 w-12" /> : <p className="text-3xl font-semibold text-fg">{data?.pending ?? 0}</p>}
            <Link to="/student/applications" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">
              View my applications
            </Link>
          </CardBody>
        </Card>
      </div>
    </>
  )
}
