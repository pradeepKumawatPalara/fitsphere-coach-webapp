import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/_app/clients')({
  component: () => (
    <>
      <PageHeader title="Clients" description="Everyone you coach." />
      <EmptyState title="No clients yet">The client list will load from the API.</EmptyState>
    </>
  ),
})
