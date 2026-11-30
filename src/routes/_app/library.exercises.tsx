import { createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'

export const Route = createFileRoute('/_app/library/exercises')({
  component: () => (
    <>
      <PageHeader title="Exercises" description="Your exercise library: FitSphere's exercises and any you add for your team." />
      <EmptyState title="Nothing here yet">This part of the library arrives with the workout builder.</EmptyState>
    </>
  ),
})
