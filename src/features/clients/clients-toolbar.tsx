import { useEffect, useRef } from 'react'
import { LayoutGrid, List, Search } from 'lucide-react'

import { cn } from '@/lib/utils'

// Sticky toolbar from board "02 · Clients | 2": search (press "/" to focus), the sort ("Sorted by most urgent"),
// Cards/List switch.

export type ClientsView = 'cards' | 'list'
export type ClientsSort = 'urgent' | 'name' | 'newest'

/** The board shows the list sorted by most urgent. Everything else is one choice away. */
export const DEFAULT_SORT: ClientsSort = 'urgent'

const SORTS: ReadonlyArray<{ value: ClientsSort; label: string }> = [
  { value: 'urgent', label: 'Most urgent' },
  { value: 'name', label: 'Name (A to Z)' },
  { value: 'newest', label: 'Newest first' },
]

export function ClientsToolbar({
  search,
  onSearch,
  view,
  onView,
  sort,
  onSort,
}: {
  search: string
  onSearch: (v: string) => void
  view: ClientsView
  onView: (v: ClientsView) => void
  sort: ClientsSort
  onSort: (v: ClientsSort) => void
}) {
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target
      const typing = t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const seg = (on: boolean) => cn('inline-flex items-center gap-1.5 rounded-[0.625rem] px-3.5 py-2 text-[0.8125rem] font-bold', on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground')

  return (
    <div className="sticky top-0 z-[5] flex flex-wrap items-center gap-2.5 bg-background py-2.5">
      <label className="flex h-11 w-[20rem] max-w-full items-center gap-2.5 rounded-[0.875rem] border border-border bg-card px-3.5 text-muted-foreground">
        <Search aria-hidden="true" className="size-[1.125rem]" />
        <input
          ref={input}
          aria-label="Search clients and tags"
          placeholder="Search clients and tags"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <kbd aria-hidden="true" className="rounded-md bg-field px-1.5 py-0.5 font-sans text-[0.6875rem] font-extrabold">
          /
        </kbd>
      </label>
      <label className="flex flex-1 items-center gap-1.5 text-[0.8125rem] font-bold text-muted-foreground">
        Sorted by
        <select
          value={sort}
          onChange={(e) => onSort(e.target.value as ClientsSort)}
          className="h-8 cursor-pointer rounded-lg border-0 bg-transparent pr-1 text-[0.8125rem] font-bold text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {SORTS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <div role="group" aria-label="View" className="inline-flex flex-wrap gap-0.5 rounded-[0.875rem] bg-field p-1">
        <button type="button" aria-pressed={view === 'list'} onClick={() => onView('list')} className={seg(view === 'list')}>
          <List aria-hidden="true" className="size-[0.9375rem]" />
          List
        </button>
        <button type="button" aria-pressed={view === 'cards'} onClick={() => onView('cards')} className={seg(view === 'cards')}>
          <LayoutGrid aria-hidden="true" className="size-[0.9375rem]" />
          Cards
        </button>
      </div>
    </div>
  )
}
