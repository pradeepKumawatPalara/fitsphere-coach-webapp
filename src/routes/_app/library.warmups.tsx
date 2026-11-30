import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/_app/library/warmups')({
  component: () => (
    <>
      <PageHeader title="Warm-ups and cool-downs" description="Reusable warm-ups and cool-downs you can drop into a workout." />
      <EmptyState title="Nothing here yet">This part of the library arrives with the workout builder.</EmptyState>
    </>
  ),
})
