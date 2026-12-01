import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import { ClientsPage } from './clients-page'

describe('clients page states', () => {
  it('shows skeletons on the first load, 9 cards or 9 rows', async () => {
    const user = userEvent.setup()
    const { container } = render(<ClientsPage loading />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading clients')
    // 9 rows of 4 placeholder blocks (photo, two text lines, pill)
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(9 * 4)
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    // 9 cards of 5 blocks (photo, two text lines, pill, button)
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(9 * 5)
    expect(screen.queryByText('No clients yet')).not.toBeInTheDocument()
  })

  it('says there are no clients yet when nothing is filtered', () => {
    render(<ClientsPage />)
    expect(screen.getByText('No clients yet')).toBeInTheDocument()
  })

  it('says nothing matches when a search or filter is on, and clears both', async () => {
    const user = userEvent.setup()
    render(<ClientsPage />)
    await user.type(screen.getByRole('textbox', { name: 'Search clients and tags' }), 'zzz')
    await user.click(screen.getByRole('checkbox', { name: /no plan/i }))
    expect(screen.getByText('No clients match')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }))
    expect(screen.getByText('No clients yet')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search clients and tags' })).toHaveValue('')
    expect(screen.getByRole('checkbox', { name: /no plan/i })).not.toBeChecked()
  })

  it('announces a failed load and retries', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(<ClientsPage error onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('We could not load your clients')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('has no accessibility violations in each state', async () => {
    for (const props of [{ loading: true }, { error: true }, {}]) {
      const { container, unmount } = render(
        <main>
          <ClientsPage {...props} />
        </main>,
      )
      expect(await axe(container)).toHaveNoViolations()
      unmount()
    }
  })
})
