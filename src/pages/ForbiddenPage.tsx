import { Link } from 'react-router-dom'
import { ShieldIcon } from '@/components/icons'
import { EmptyState } from '@/components/ui'

export function ForbiddenPage() {
  return (
    <EmptyState
      icon={<ShieldIcon width={24} height={24} />}
      title="You do not have access to this page"
      description="Your account role does not allow this area. If you think this is a mistake, contact an administrator."
      action={
        <Link to="/" className="text-sm font-medium text-brand hover:underline">
          Go to your dashboard
        </Link>
      }
    />
  )
}
