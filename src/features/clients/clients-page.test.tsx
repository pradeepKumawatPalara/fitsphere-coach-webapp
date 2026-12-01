import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'vitest-axe'

import { ClientsPage } from './clients-page'

describe('ClientsPage header and tiles', () => {
  it('shows the title, the add button and the four tiles', () => {
    render(<ClientsPage />)
    expect(screen.getByRole('heading', { name: 'Clients' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add client/i })).toBeInTheDocument()
    const tiles = screen.getByRole('region', { name: 'Client summary' })
    for (const label of ['Clients', 'Compliance', 'Check-ins reviewed', 'Touchpoints']) {
      expect(tiles).toHaveTextContent(label)
    }
    expect(screen.getByRole('combobox', { name: 'Compliance type and period' })).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <main>
        <ClientsPage />
      </main>,
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('ClientsPage filters and toolbar', () => {
  it('defaults to Active and lets the coach change status, needs and clear them', async () => {
    const user = userEvent.setup()
    render(<ClientsPage />)
    expect(screen.getByRole('radio', { name: /active/i })).toBeChecked()
    const clear = screen.getByRole('button', { name: 'Clear filters' })
    expect(clear).toBeDisabled()

    await user.click(screen.getByRole('radio', { name: /archived/i }))
    await user.click(screen.getByRole('checkbox', { name: /training overdue/i }))
    expect(screen.getByRole('radio', { name: /archived/i })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /training overdue/i })).toBeChecked()

    await user.click(clear)
    expect(screen.getByRole('radio', { name: /active/i })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /training overdue/i })).not.toBeChecked()
  })

  it('switches between Cards and List', async () => {
    const user = userEvent.setup()
    render(<ClientsPage />)
    // the list is the first view
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('focuses the search box when "/" is pressed', async () => {
    const user = userEvent.setup()
    render(<ClientsPage />)
    await user.keyboard('/')
    expect(screen.getByRole('textbox', { name: 'Search clients and tags' })).toHaveFocus()
  })
})
