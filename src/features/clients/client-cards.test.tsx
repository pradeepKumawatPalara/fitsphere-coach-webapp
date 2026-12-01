import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import type { ClientCardData } from './client-types'
import { ClientsPage } from './clients-page'

// Sample data lives in the test only; the page itself never invents clients.
const aisha: ClientCardData = {
  id: 'c1',
  name: 'Aisha Khan',
  coachUserId: 'coach-1',
  coach: 'Neha K.',
  goal: 'Fat loss',
  tone: 'pink',
  touchpointDone: false,
  streak: 0,
  status: { kind: 'bad', label: 'Training overdue' },
  nextDue: { kind: 'bad', label: 'Overdue · 24 Nov' },
  diet: { kind: 'ok', label: 'Diet till 6 Dec' },
  training: { percent: 42, recent: '0 · 61' },
  nutrition: { percent: 56, recent: '29 · 70' },
  lastCheckIn: '18 Nov',
  tags: ['Fat loss'],
}
const dev: ClientCardData = {
  ...aisha,
  id: 'c2',
  name: 'Dev Patel',
  touchpointDone: true,
  streak: 1,
  status: { kind: 'warn', label: 'Training due tomorrow' },
  diet: { kind: 'none', label: 'No diet plan' },
  nutrition: { percent: null, recent: null },
  lastCheckIn: '11 Nov',
  tags: [],
}

const details = (i: number) => screen.getAllByRole('button', { name: /^(Details|Less)$/ })[i] as HTMLElement

describe('client cards', () => {
  it('shows a minimal card and opens the calendar when it is clicked', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<ClientsPage clients={[aisha, dev]} onOpenClient={onOpen} />)
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    const list = screen.getByRole('list', { name: 'Clients' })
    expect(within(list).getAllByRole('article')).toHaveLength(2)
    expect(within(list).getByText('Training overdue')).toBeInTheDocument()
    expect(screen.queryByText(/Last check-in/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^Open calendar of\s*.*Aisha Khan/ }))
    expect(onOpen).toHaveBeenCalledWith(aisha)
  })

  it('expands Details for one card at a time', async () => {
    const user = userEvent.setup()
    render(<ClientsPage clients={[aisha, dev]} />)
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    await user.click(details(0))
    expect(screen.getByText('Last check-in 18 Nov')).toBeInTheDocument()
    expect(screen.getByText('Training · 42%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Less' })).toHaveAttribute('aria-expanded', 'true')

    await user.click(details(1))
    expect(screen.queryByText('Last check-in 18 Nov')).not.toBeInTheDocument()
    expect(screen.getByText('Nutrition · not coached')).toBeInTheDocument()
    expect(screen.getByText('No diet plan', { selector: 'span' })).toBeInTheDocument()
  })

  it('says in text whether this week\'s touchpoint is done', async () => {
    const user = userEvent.setup()
    render(<ClientsPage clients={[aisha, dev]} />)
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.getByText('No touchpoint yet this week')).toBeInTheDocument()
    expect(screen.getByText('Touchpoint done this week')).toBeInTheDocument()
  })

  it('has no accessibility violations with a card open', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <main>
        <ClientsPage clients={[aisha, dev]} />
      </main>,
    )
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    await user.click(details(0))
    expect(await axe(container)).toHaveNoViolations()
  })
})
