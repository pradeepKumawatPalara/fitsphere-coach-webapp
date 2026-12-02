import { useRef } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AutoLoadMore } from './auto-load-more'

// The bottom of a scrolling Dashboard list loads the next page by itself (spec D09.3 5.6).

type Callback = (entries: Array<{ isIntersecting: boolean }>) => void
let observed: Callback[] = []

class FakeObserver {
  constructor(callback: Callback) {
    observed.push(callback)
  }
  observe() {}
  disconnect() {}
}

function List(props: { hasMore: boolean; loading: boolean; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div ref={ref}>
      <AutoLoadMore rootRef={ref} label="Loading more" {...props} />
    </div>
  )
}
const scrollToBottom = () => observed.at(-1)?.([{ isIntersecting: true }])

describe('loading more at the bottom of a list', () => {
  afterEach(() => {
    observed = []
    Reflect.deleteProperty(window, 'IntersectionObserver')
  })

  it('loads the next page when the bottom scrolls into view, once per page', () => {
    Object.assign(window, { IntersectionObserver: FakeObserver })
    const onMore = vi.fn()
    const { rerender } = render(<List hasMore loading={false} onMore={onMore} />)
    scrollToBottom()
    expect(onMore).toHaveBeenCalledTimes(1)

    rerender(<List hasMore loading onMore={onMore} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading more…')
    scrollToBottom()
    expect(onMore).toHaveBeenCalledTimes(1)

    rerender(<List hasMore={false} loading={false} onMore={onMore} />)
    scrollToBottom()
    expect(onMore).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('offers Show more where the browser cannot watch the scroll', async () => {
    const onMore = vi.fn()
    render(<List hasMore loading={false} onMore={onMore} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show more' }))
    expect(onMore).toHaveBeenCalledTimes(1)
  })
})
