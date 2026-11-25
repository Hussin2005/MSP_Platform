import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState } from '@/components/ui'
import { SearchIcon } from '@/components/icons'

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <Card>
        <EmptyState
          icon={<SearchIcon width={24} height={24} />}
          title="We couldn't find that page"
          description="The address may be wrong or the page may have moved."
          action={
            <Link to="/" className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-sm font-medium text-brand-fg hover:bg-brand-hover">
              Back to overview
            </Link>
          }
        />
      </Card>
    </>
  )
}
