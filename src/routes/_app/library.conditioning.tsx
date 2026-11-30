import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/_app/library/conditioning')({
  component: () => (
    <>
      <PageHeader title="Conditioning" description="Conditioning blocks, such as rounds and intervals, to reuse in workouts." />
      <EmptyState title="Nothing here yet">This part of the library arrives with the workout builder.</EmptyState>
    </>
  ),
})
