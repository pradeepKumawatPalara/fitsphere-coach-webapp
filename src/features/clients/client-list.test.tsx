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
  nutrition: { percent: null, recent: null },
  lastCheckIn: '18 Nov',
  tags: [],
}
const dev: ClientCardData = { ...aisha, id: 'c2', name: 'Dev Patel', touchpointDone: true, streak: 1, nextDue: { kind: 'warn', label: 'Next: Tomorrow' } }

async function showList(onOpen = vi.fn()) {
  const user = userEvent.setup()
  const view = render(
    <main>
      <ClientsPage clients={[aisha, dev]} onOpenClient={onOpen} />
    </main>,
  )
  await user.click(screen.getByRole('button', { name: 'List' }))
  return { user, onOpen, ...view }
}

describe('client list view', () => {
  it('shows one row per client with the column headings', async () => {
    await showList()
    const table = screen.getByRole('region', { name: 'Clients table' })
    for (const h of ['Client', 'Status', 'Training', 'Nutrition', 'Streak', 'Next']) {
      expect(within(table).getByText(h, { selector: 'span' })).toBeInTheDocument()
    }
    const rows = within(within(table).getByRole('list', { name: 'Clients' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0] as HTMLElement).getByText('42%')).toBeInTheDocument()
    expect(within(rows[0] as HTMLElement).getByText('—')).toBeInTheDocument()
    expect(within(rows[1] as HTMLElement).getByText('Next: Tomorrow')).toBeInTheDocument()
  })

  it('opens the calendar from a row', async () => {
    const { user, onOpen } = await showList()
    await user.click(screen.getByRole('button', { name: /^Open calendar of\s*.*Dev Patel/ }))
    expect(onOpen).toHaveBeenCalledWith(dev)
  })

  it('goes back to cards', async () => {
    const { user } = await showList()
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.queryByRole('region', { name: 'Clients table' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('has no accessibility violations', async () => {
    const { container } = await showList()
    expect(await axe(container)).toHaveNoViolations()
  })
})
