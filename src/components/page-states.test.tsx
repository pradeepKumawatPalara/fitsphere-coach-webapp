import { render, screen } from '@testing-library/react'
import { axe } from 'vitest-axe'

import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/page-states'

describe('page states', () => {
  it('shows an accessible loading state', () => {
    render(<LoadingState label="Loading clients" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading clients')
  })

  it('announces errors', () => {
    render(<ErrorState>Please try again.</ErrorState>)
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <main>
        <PageHeader title="Clients" description="Everyone you coach." />
        <EmptyState title="No clients yet">Nothing here.</EmptyState>
      </main>,
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})
