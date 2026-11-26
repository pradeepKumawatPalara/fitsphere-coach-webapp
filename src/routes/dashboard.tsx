import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/dashboard')({
  component: () => (
    <>
      <PageHeader title="Dashboard" description="Clients that need your attention." />
      <EmptyState title="Nothing needs attention">
        Needs-attention tags will appear here once clients have plans.
      </EmptyState>
    </>
  ),
})
