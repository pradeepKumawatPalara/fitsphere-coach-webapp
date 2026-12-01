import { useRef } from 'react'
import { CircleCheck, LoaderCircle } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import type { ClientsView } from './clients-toolbar'
import { useLoadMoreOnScroll } from './use-load-more-on-scroll'

// Bottom of the clients list on board "02 · Clients | 2": skeletons while the next 9 load, then
// "Showing 9 of 18 · scroll down to load more", and "You've seen all 18 clients" at the end.
// The "Load more" button is the way to load without scrolling (keyboard, screen reader).

const bone = 'bg-field'

export function CardSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3.5">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-[1.375rem] border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <Skeleton className={`size-12 flex-none rounded-full ${bone}`} />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className={`h-3.5 w-3/5 ${bone}`} />
              <Skeleton className={`h-2.5 w-[85%] ${bone}`} />
            </div>
          </div>
          <Skeleton className={`h-[1.625rem] w-[55%] rounded-full ${bone}`} />
          <Skeleton className={`h-8 rounded-[0.625rem] ${bone}`} />
        </div>
      ))}
    </div>
  )
}

export function RowSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="rounded-[1.375rem] border border-border bg-card px-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0">
          <Skeleton className={`size-10 flex-none rounded-full ${bone}`} />
          <div className="flex flex-1 flex-col gap-[0.4375rem]">
            <Skeleton className={`h-3 w-[30%] ${bone}`} />
            <Skeleton className={`h-[0.5625rem] w-1/2 ${bone}`} />
          </div>
          <Skeleton className={`h-6 w-[7.5rem] rounded-full ${bone}`} />
        </div>
      ))}
    </div>
  )
}

export function LoadMore({
  view,
  shown,
  total,
  hasMore,
  loading,
  onLoadMore,
}: {
  view: ClientsView
  shown: number
  total: number
  hasMore: boolean
  loading: boolean
  onLoadMore: () => void
}) {
  const sentinel = useRef<HTMLDivElement>(null)
  useLoadMoreOnScroll(sentinel, { enabled: hasMore && !loading, onLoadMore })

  return (
    <>
      {loading ? view === 'cards' ? <CardSkeletons /> : <RowSkeletons /> : null}
      <div ref={sentinel} className="flex justify-center text-[0.8125rem] font-bold text-muted-foreground">
        {loading ? (
          <p role="status" className="flex items-center gap-2.5">
            <LoaderCircle aria-hidden="true" className="size-[1.125rem] animate-spin motion-reduce:animate-none" strokeWidth={2.4} />
            Loading more clients…
          </p>
        ) : hasMore ? (
          <p className="flex flex-wrap items-center justify-center gap-x-2">
            Showing {shown} of {total} · scroll down to load more
            <button type="button" onClick={onLoadMore} className="font-extrabold text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              Load more
            </button>
          </p>
        ) : (
          <p role="status" className="flex items-center gap-2 py-2">
            <CircleCheck aria-hidden="true" className="size-4" strokeWidth={2.4} />
            You've seen all {total} clients
          </p>
        )}
      </div>
    </>
  )
}
