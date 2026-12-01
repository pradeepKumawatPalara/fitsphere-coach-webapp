import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import type { ClientCardData } from './client-types'
import { ClientsPage } from './clients-page'
import { CLIENTS_PAGE_SIZE } from './filter-options'

const make = (i: number): ClientCardData => ({
  id: `c${i}`,
  name: `Client ${i}`,
  coachUserId: 'coach-1',
  coach: 'Neha K.',
  goal: 'Fat loss',
  tone: 'blue',
  touchpointDone: false,
  streak: 0,
  status: { kind: 'ok', label: 'On track' },
  nextDue: { kind: 'ok', label: 'Next: Sat 28' },
  diet: { kind: 'none', label: 'No diet plan' },
  training: { percent: 80, recent: '86 · 80' },
  nutrition: { percent: 60, recent: '71 · 60' },
  lastCheckIn: '20 Nov',
  tags: [],
})
const all = Array.from({ length: 18 }, (_, i) => make(i + 1))

// A jsdom has no IntersectionObserver: this one lets a test say when the sentinel scrolls into view.
let observers: { cb: IntersectionObserverCallback; disconnected: boolean }[] = []
class FakeObserver {
  entry: { cb: IntersectionObserverCallback; disconnected: boolean }
  constructor(cb: IntersectionObserverCallback) {
    this.entry = { cb, disconnected: false }
    observers.push(this.entry)
  }
  observe() {}
  unobserve() {}
  takeRecords() {
    return []
  }
  disconnect() {
    this.entry.disconnected = true
  }
}
const scrollToBottom = () => {
  const live = observers.filter((o) => !o.disconnected)
  act(() => live.forEach((o) => o.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)))
  return live.length
}

beforeEach(() => {
  observers = []
  vi.stubGlobal('IntersectionObserver', FakeObserver)
})
afterEach(() => vi.unstubAllGlobals())

/** Stand-in for the infinite query: 9 per page, a short delay-free "fetch" the test finishes by hand. */
function Paged({ onLoadMore }: { onLoadMore?: () => void }) {
  const [shown, setShown] = useState(CLIENTS_PAGE_SIZE)
  const [loading, setLoading] = useState(false)
  return (
    <ClientsPage
      clients={all.slice(0, shown)}
      total={all.length}
      hasMore={shown < all.length}
      loadingMore={loading}
      onLoadMore={() => {
        onLoadMore?.()
        setLoading(true)
        setTimeout(() => {
          setShown((n) => n + CLIENTS_PAGE_SIZE)
          setLoading(false)
        }, 0)
      }}
    />
  )
}

describe('load more on scroll', () => {
  it('shows 9 of 18 with a hint, loads 9 more at the bottom, then says all were seen', async () => {
    const onLoadMore = vi.fn()
    const user = userEvent.setup()
    render(<Paged onLoadMore={onLoadMore} />)
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.getAllByRole('article')).toHaveLength(9)
    expect(screen.getByText(/Showing 9 of 18 · scroll down to load more/)).toBeInTheDocument()

    scrollToBottom()
    expect(onLoadMore).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent('Loading more clients…')

    expect(await screen.findByText("You've seen all 18 clients")).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(18)
  })

  it('does not ask again while a page is loading', () => {
    const onLoadMore = vi.fn()
    render(<ClientsPage clients={all.slice(0, 9)} total={18} hasMore loadingMore onLoadMore={onLoadMore} />)
    expect(scrollToBottom()).toBe(0)
    expect(onLoadMore).not.toHaveBeenCalled()
  })

  it('does not watch for scrolling once everything is loaded', () => {
    render(<ClientsPage clients={all} total={18} hasMore={false} />)
    expect(scrollToBottom()).toBe(0)
    expect(screen.getByText("You've seen all 18 clients")).toBeInTheDocument()
  })

  it('has a Load more button for people who do not scroll', async () => {
    const user = userEvent.setup()
    const onLoadMore = vi.fn()
    render(<ClientsPage clients={all.slice(0, 9)} total={18} hasMore onLoadMore={onLoadMore} />)
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('shows row skeletons in the list view while loading', async () => {
    const user = userEvent.setup()
    const { container } = render(<ClientsPage clients={all.slice(0, 9)} total={18} hasMore loadingMore />)
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.getByRole('status')).toHaveTextContent('Loading more clients…')
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <main>
        <ClientsPage clients={all.slice(0, 9)} total={18} hasMore />
      </main>,
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})
