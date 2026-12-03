import { ApplicationAnalyticsPanel } from '@/features/analytics/ApplicationAnalyticsPanel'
import { UserAnalyticsPanel } from '@/features/analytics/UserAnalyticsPanel'
import { PageHeader } from '@/components/PageHeader'

/** All admin analytics live here. New analytics sections get added to this page. */
export function AdminAnalyticsPage() {
  return (
    <>
      <PageHeader title="Analytics" description="Application and user analytics for the whole platform." />
      <ApplicationAnalyticsPanel />
      <UserAnalyticsPanel />
    </>
  )
}
