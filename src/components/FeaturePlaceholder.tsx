import type { ReactNode } from 'react'
import { Card } from '@/components/ui'
import { EmptyState } from '@/components/ui'
import { PageHeader } from './PageHeader'

/** Honest placeholder for modules that ship in later phases. Shows no fake data. */
export function FeaturePlaceholder({ title, description, icon }: { title: string; description: string; icon: ReactNode }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Card>
        <EmptyState icon={icon} title={`${title} are not available yet`} description="This module is built in a later phase. The page, route and layout are in place." />
      </Card>
    </>
  )
}
