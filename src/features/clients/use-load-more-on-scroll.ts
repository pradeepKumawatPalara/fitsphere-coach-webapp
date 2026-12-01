import { useEffect, useRef, type RefObject } from 'react'

/**
 * Calls `onLoadMore` when the sentinel comes within `margin` of the viewport. Turn `enabled` off while a
 * page is loading or when there is no more: switching it back on re-checks, so a sentinel that is still
 * in view after a page arrives loads the next one.
 */
export function useLoadMoreOnScroll(sentinel: RefObject<Element | null>, { enabled, onLoadMore, margin = 400 }: { enabled: boolean; onLoadMore: () => void; margin?: number }) {
  const latest = useRef(onLoadMore)
  useEffect(() => {
    latest.current = onLoadMore
  })

  useEffect(() => {
    const node = sentinel.current
    if (!enabled || !node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) latest.current()
      },
      { rootMargin: `0px 0px ${margin}px 0px` },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [sentinel, enabled, margin])
}
