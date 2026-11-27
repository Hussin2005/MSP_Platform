import { Link } from 'react-router-dom'
import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listMyActiveTracks } from '@/services/content'
import { trackImageUrl } from '@/services/tracks'

export function StudentTracksPage() {
  const { data, loading, error } = useAsyncData(listMyActiveTracks, [])
  return (
    <>
      <PageHeader title="My tracks" description="Tracks you are enrolled in. Open one to see its sessions and materials." actions={<Link to="/student/catalog"><Button variant="secondary">Browse tracks</Button></Link>} />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      {loading ? (
        <Skeleton className="h-32 w-full" />
      ) : !data || data.length === 0 ? (
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="You are not enrolled in a track yet" description="Apply to a track from the catalog. You get access after an instructor accepts you." action={<Link to="/student/catalog"><Button>Browse tracks</Button></Link>} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((t) => (
            <Card key={t.id}>
              {t.imagePath && <img src={trackImageUrl(t.imagePath)} alt="" className="h-32 w-full rounded-t-lg object-cover" />}
              <CardHeader title={t.title} description={t.description || undefined} />
              <CardBody><Link to={`/student/tracks/${t.id}`}><Button size="sm">Open track</Button></Link></CardBody>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
