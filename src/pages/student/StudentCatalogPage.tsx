import { useState } from 'react'
import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, EmptyState, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getCatalog, getMyEnrolledTrackIds, getMyRequests, requestEnrollment, type CatalogTrack } from '@/services/learning'

export function StudentCatalogPage() {
  const { context } = useAuth()
  const { toast } = useToast()
  const [target, setTarget] = useState<CatalogTrack | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, loading, error, reload } = useAsyncData(async () => {
    const [catalog, requests, enrolled] = await Promise.all([getCatalog(), getMyRequests(), getMyEnrolledTrackIds()])
    return { catalog, pending: new Set(requests.filter((r) => r.status === 'pending').map((r) => r.trackId)), enrolled: new Set(enrolled) }
  }, [])

  async function confirm() {
    if (!target || !context) return
    setBusy(true)
    try {
      await requestEnrollment(target.id, context.userId)
      toast({ title: 'Request sent', description: `An administrator will review your request for ${target.title}.`, tone: 'success' })
      setTarget(null)
      await reload()
    } catch (e) {
      toast({ title: 'Could not send request', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Browse tracks" description="Request enrollment. You get access only after an administrator approves." />
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : error || !data ? (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error ?? 'Could not load the catalog'}</p>
      ) : data.catalog.length === 0 ? (
        <Card>
          <EmptyState icon={<BookIcon width={24} height={24} />} title="No tracks yet" description="Tracks will appear here once an administrator publishes them." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.catalog.map((t) => (
            <Card key={t.id}>
              <CardHeader title={t.title} description={t.description || undefined} />
              <CardBody>
                {data.enrolled.has(t.id) ? (
                  <Badge tone="success">Enrolled</Badge>
                ) : data.pending.has(t.id) ? (
                  <Badge tone="warning">Request pending</Badge>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => setTarget(t)}>
                    Request enrollment
                  </Button>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={target !== null}
        title="Request enrollment?"
        description={target ? `Send a request to join ${target.title}. You will get access once it is approved.` : ''}
        confirmLabel="Send request"
        loading={busy}
        onConfirm={confirm}
        onCancel={() => setTarget(null)}
      />
    </>
  )
}
