import { PageHeader } from '@/components/PageHeader'
import { BellIcon } from '@/components/icons'
import { Card, EmptyState } from '@/components/ui'

export function NotificationsPage() {
  return (
    <>
      <PageHeader title="Notifications" description="Updates about grades, enrollments and announcements." />
      <Card>
        <EmptyState icon={<BellIcon width={24} height={24} />} title="You're all caught up" description="Notifications will appear here once the platform starts sending them." />
      </Card>
    </>
  )
}
