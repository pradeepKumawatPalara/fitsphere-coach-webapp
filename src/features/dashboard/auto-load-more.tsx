import { useEffect, useRef, type RefObject } from 'react'

// The bottom of a Dashboard card's scrolling list (spec D09.3 5.6): when it scrolls into view, the next page loads
// by itself. Where the browser has no IntersectionObserver, a "Show more" button does the same job.

type Props = {
  /** The scrolling list the bottom belongs to. */
  rootRef: RefObject<HTMLElement | null>
  hasMore: boolean
  loading: boolean
  onMore: () => void
  /** For screen readers while the next page loads, e.g. "Loading more clients". */
  label: string
}

const canObserve = () => typeof window !== 'undefined' && 'IntersectionObserver' in window

export function AutoLoadMore({ rootRef, hasMore, loading, onMore, label }: Props) {
  const marker = useRef<HTMLDivElement>(null)
  // read inside the observer callback, so the observer is not rebuilt on every page
  const latest = useRef({ hasMore, loading, onMore })
  useEffect(() => {
    latest.current = { hasMore, loading, onMore }
  })

  useEffect(() => {
    if (!canObserve() || !marker.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        const { hasMore: more, loading: busy, onMore: next } = latest.current
        if (entries.some((e) => e.isIntersecting) && more && !busy) next()
      },
      { root: rootRef.current, rootMargin: '0px 0px 120px 0px' },
    )
    observer.observe(marker.current)
    return () => observer.disconnect()
    // watched again after each page: a new observer reports at once whether the bottom is still in view, so a
    // short list keeps loading until it fills the card
  }, [rootRef, loading, hasMore])

  // the marker is always there, so the observer can watch it from the first render
  return (
    <div ref={marker} className={hasMore ? 'px-2 py-2 text-center' : 'h-px'}>
      {!hasMore ? null : loading ? (
        <span role="status" className="text-xs font-bold text-muted-foreground">
          {label}…
        </span>
      ) : canObserve() ? null : (
        <button
          type="button"
          className="rounded-md text-[0.8125rem] font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          onClick={onMore}
        >
          Show more
        </button>
      )}
    </div>
  )
}
