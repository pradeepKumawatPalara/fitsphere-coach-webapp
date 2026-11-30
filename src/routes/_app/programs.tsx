import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/_app/programs')({
  component: () => (
    <>
      <PageHeader title="Programs" description="Reusable training programs." />
      <EmptyState title="No programs yet">Programs will load from the API.</EmptyState>
    </>
  ),
})
