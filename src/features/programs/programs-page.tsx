import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleCheck, LoaderCircle, Plus, Search } from 'lucide-react'

import { EmptyState, ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import { useLoadMoreOnScroll } from '@/features/clients/use-load-more-on-scroll'
import { useMe } from '@/features/auth/use-me'
import type { ProgramCounts, ProgramDetail } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ProgramCardView, type ProgramActions } from './program-card'
import {
  ArchiveProgramDialog,
  ProgramFormDialog,
  ProgramSettingsDialog,
  type ProgramTarget,
} from './program-dialogs'
import {
  DEFAULT_PROGRAM_FILTERS,
  PROGRAMS_PAGE_SIZE,
  usePrograms,
  type ProgramFilters,
} from './program-queries'

// Board "04 Â· Programs Â· program cards": header, search ("/" focuses it), All / Standard / Live with counts, level,
// the card grid with load more on scroll, and the legend. The filters live in the URL
// (the route passes them in), so a refresh or a shared link keeps them.
// FitSphere templates were taken out by the owner (2 Dec 2026, spec D08 "no templates, no copying"); the board's
// "Show FitSphere templates" switch stays visible as a "coming soon" placeholder that does nothing (3 Dec 2026).

type Props = {
  filters: ProgramFilters
  onFilters: (next: ProgramFilters) => void
  onOpen: (programId: string) => void
}

export function ProgramsPage({ filters, onFilters, onOpen }: Props) {
  const me = useMe()
  const gymName = me.data?.team?.name ?? 'your gym'
  const debounced = useDebouncedValue(filters.search)
  const query = usePrograms({ ...filters, search: debounced })
  const [adding, setAdding] = useState(false)
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  const [archiving, setArchiving] = useState<ProgramTarget | null>(null)

  const programs = useMemo(() => query.data?.pages.flatMap((p) => p.programs) ?? [], [query.data])
  const last = query.data?.pages.at(-1)
  const counts = last?.counts
  const total = last?.total ?? 0
  const narrowed = filters.search.trim() !== '' || filters.type !== 'all' || filters.level !== 'any'

  const actions: ProgramActions = {
    open: (p) => onOpen(p.id),
    settings: (p) => setSettingsFor(p.id),
    archive: (p) => setArchiving({ id: p.id, name: p.name, activeClients: p.activeClients }),
  }

  let content
  if (query.isPending) {
    content = (
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading programs</span>
        <CardSkeletons count={6} />
      </div>
    )
  } else if (query.isError) {
    content = (
      <ErrorState title="We could not load your programs">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </ErrorState>
    )
  } else if (programs.length === 0) {
    content = narrowed ? (
      <EmptyState title="No programs match">
        Try a different search or filter.
        <Button
          variant="outline"
          size="sm"
          className="mx-auto mt-3 block"
          onClick={() => onFilters(DEFAULT_PROGRAM_FILTERS)}
        >
          Clear filters
        </Button>
      </EmptyState>
    ) : (
      <EmptyState title="No programs yet">
        Build a program once and give it to many clients.
        <Button variant="action" size="sm" className="mx-auto mt-3 flex" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" className="size-4" strokeWidth={2.4} />
          Add program
        </Button>
      </EmptyState>
    )
  } else {
    content = (
      <>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
          {programs.map((p) => (
            <ProgramCardView key={p.id} program={p} actions={actions} />
          ))}
        </div>
        <LoadMore
          shown={programs.length}
          total={total}
          hasMore={query.hasNextPage}
          loading={query.isFetchingNextPage}
          onLoadMore={() => {
            if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
          }}
        />
      </>
    )
  }

  return (
    <div className="flex flex-col gap-[1.375rem]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="mt-1 mb-1.5 text-4xl font-extrabold tracking-tight">Programs</h1>
          <p className="text-[0.9375rem] text-muted-foreground">{headerLine(gymName, counts)}</p>
        </div>
        <Button
          variant="action"
          className="h-11 gap-2 rounded-[0.875rem] px-[1.125rem] text-sm font-extrabold"
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.4} />
          Add program
        </Button>
      </div>

      <Toolbar filters={filters} onFilters={onFilters} counts={counts} />
      {content}

      <p className="text-xs leading-[1.125rem] text-muted-foreground">
        STANDARD: days, not dates; each client starts at Day 1 on their own start date. LIVE: calendar dates;
        everyone does the same workout on the same day. FitSphere templates (coming soon) will open as a copy you
        can edit. Exercises, warm-ups, conditioning and forms are under Library in the side menu.
      </p>

      <ProgramFormDialog
        open={adding}
        onOpenChange={setAdding}
        onCreated={(p: ProgramDetail) => onOpen(p.id)}
      />
      <ProgramSettingsDialog programId={settingsFor} onClose={() => setSettingsFor(null)} />
      <ArchiveProgramDialog program={archiving} onClose={() => setArchiving(null)} />
    </div>
  )
}

/** "Build once, give to many clients. 8 by Iron Gym. Ready-made by FitSphere: coming soon." */
function headerLine(gymName: string, counts: ProgramCounts | undefined): string {
  const lead = 'Build once, give to many clients.'
  if (!counts) return lead
  return `${lead} ${counts.all} by ${gymName}. Ready-made by FitSphere: coming soon.`
}

function Toolbar({
  filters,
  onFilters,
  counts,
}: {
  filters: ProgramFilters
  onFilters: (f: ProgramFilters) => void
  counts: ProgramCounts | undefined
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target
      const typing =
        t instanceof HTMLElement &&
        (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const types = [
    { value: 'all', label: 'All', n: counts?.all },
    { value: 'standard', label: 'Standard', n: counts?.standard },
    { value: 'live', label: 'Live', n: counts?.live },
  ] as const
  const seg = (on: boolean) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-[0.625rem] px-3.5 py-2 text-[0.8125rem] font-bold',
      on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
    )

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="flex h-11 w-[18.75rem] max-w-full items-center gap-2.5 rounded-[0.875rem] border border-border bg-card px-3.5 text-muted-foreground">
        <Search aria-hidden="true" className="size-[1.125rem]" />
        <input
          ref={input}
          aria-label="Search programs"
          placeholder="Search programs"
          value={filters.search}
          maxLength={80}
          onChange={(e) => onFilters({ ...filters, search: e.target.value })}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <kbd
          aria-hidden="true"
          className="rounded-md bg-field px-1.5 py-0.5 font-sans text-[0.6875rem] font-extrabold"
        >
          /
        </kbd>
      </label>
      <div
        role="group"
        aria-label="Type"
        className="inline-flex flex-wrap gap-0.5 rounded-[0.875rem] bg-field p-1"
      >
        {types.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={filters.type === t.value}
            onClick={() => onFilters({ ...filters, type: t.value })}
            className={seg(filters.type === t.value)}
          >
            {t.label}
            {t.n === undefined ? null : <span className="tabular-nums">{t.n}</span>}
          </button>
        ))}
      </div>
      <select
        aria-label="Level"
        value={filters.level}
        onChange={(e) => onFilters({ ...filters, level: e.target.value as ProgramFilters['level'] })}
        className="h-11 rounded-[0.875rem] border border-border bg-card px-3 text-[0.8125rem] font-bold text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <option value="any">Any level</option>
        <option value="beginner">Beginner</option>
        <option value="intermediate">Intermediate</option>
        <option value="advanced">Advanced</option>
      </select>
      <TemplatesSoon />
    </div>
  )
}

/**
 * The board's "Show FitSphere templates" switch. Templates are not in the MVP (owner, 2 Dec 2026), so it is shown
 * ticked but does nothing, and says "coming soon" on hover and focus. aria-disabled, not disabled, so it can still
 * be focused for its tip.
 */
function TemplatesSoon() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <label className="ml-auto flex cursor-default items-center gap-2 text-[0.8125rem] font-bold">
          <input
            type="checkbox"
            checked
            aria-disabled="true"
            aria-describedby="templates-soon"
            // controlled and never changed: React puts the tick back after a click (preventDefault would fight it)
            onChange={() => undefined}
            className="size-[1.125rem] cursor-default accent-primary"
          />
          Show FitSphere templates
          <span id="templates-soon" className="sr-only">
            , coming soon
          </span>
        </label>
      </TooltipTrigger>
      <TooltipContent>FitSphere templates are coming soon</TooltipContent>
    </Tooltip>
  )
}

function CardSkeletons({ count }: { count: number }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex flex-col overflow-hidden rounded-[1.375rem] border border-border bg-card"
        >
          <Skeleton className="h-[8.5rem] rounded-none bg-field" />
          <div className="flex flex-col gap-2.5 p-4">
            <Skeleton className="h-4 w-3/5 bg-field" />
            <Skeleton className="h-3 w-[85%] bg-field" />
            <Skeleton className="h-6 w-24 rounded-lg bg-field" />
          </div>
        </div>
      ))}
    </div>
  )
}

function LoadMore({
  shown,
  total,
  hasMore,
  loading,
  onLoadMore,
}: {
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
      {loading ? <CardSkeletons count={3} /> : null}
      <div ref={sentinel} className="flex justify-center text-[0.8125rem] font-bold text-muted-foreground">
        {loading ? (
          <p role="status" className="flex items-center gap-2.5">
            <LoaderCircle
              aria-hidden="true"
              className="size-[1.125rem] animate-spin motion-reduce:animate-none"
              strokeWidth={2.4}
            />
            Loading more programsâ€¦
          </p>
        ) : hasMore ? (
          <p className="flex flex-wrap items-center justify-center gap-x-2">
            Showing {shown} of {total} Â· scroll down to load more
            <button
              type="button"
              onClick={onLoadMore}
              className="font-extrabold text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Load more
            </button>
          </p>
        ) : total > PROGRAMS_PAGE_SIZE ? (
          <p role="status" className="flex items-center gap-2 py-2">
            <CircleCheck aria-hidden="true" className="size-4" strokeWidth={2.4} />
            You've seen all {total} programs
          </p>
        ) : null}
      </div>
    </>
  )
}
