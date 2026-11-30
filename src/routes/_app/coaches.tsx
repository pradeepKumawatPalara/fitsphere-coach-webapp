import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/coaches')({
  component: () => (
    <>
      <PageHeader title="Coaches" description="Coaches in your gym." />
      <EmptyState title="No coaches yet">The coach list will load from the API.</EmptyState>
    </>
  ),
})
