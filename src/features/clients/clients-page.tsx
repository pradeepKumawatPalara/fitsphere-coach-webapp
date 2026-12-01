import { EmptyState, ErrorState } from '@/components/page-states'
import type { ClientOverview } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { ClientCards } from './client-cards'
import { ClientList } from './client-list'
import type { ClientActions, ClientCardData } from './client-types'
import { ClientsFilters } from './clients-filters'
import { CLIENTS_PAGE_SIZE, filtersActive, DEFAULT_FILTERS, type CoachOption, type TagOption } from './filter-options'
import { ClientsHeader } from './clients-header'
import { ClientsTiles } from './clients-tiles'
import { ClientsToolbar } from './clients-toolbar'
import { CardSkeletons, LoadMore, RowSkeletons } from './load-more'
import { useClientsControls, type ClientsControls } from './use-clients-controls'

// Board "02 · Clients | 2 · Cards + List view": header, tiles, filters, toolbar, cards, list, load more
// on scroll, and the loading / empty / error states. This component only draws; ClientsContainer
// (clients-container.tsx) fetches the pages (9 at a time, `CLIENTS_PAGE_SIZE`) and passes them in:
// `clients` is every page loaded so far, `total` the server's count, `onLoadMore` fetches the next page,
// `loading` / `error` describe the first page and `onRetry` refetches it. Without `controls` the page
// keeps its own filter, search and view choices (used by the tests).
export function ClientsPage({
  controls,
  clients = [],
  total = clients.length,
  hasMore = false,
  loading = false,
  error = false,
  loadingMore = false,
  counts,
  overview,
  coachOptions = [],
  tagOptions = [],
  showCoachFilter = true,
  needsAvailable = true,
  onLoadMore = () => undefined,
  onRetry = () => undefined,
  onOpenClient = () => undefined,
  actions,
  onAddClient,
  onExport,
  onManageTags,
}: {
  controls?: ClientsControls
  clients?: ClientCardData[]
  total?: number
  hasMore?: boolean
  loading?: boolean
  error?: boolean
  loadingMore?: boolean
  /** Active, invited and archived clients the caller can see; shown in the header, the Clients tile and the filter. */
  counts?: { active?: number | undefined; invited?: number | undefined; archived?: number | undefined } | undefined
  /** Compliance, touchpoints and the NEEDS counts over every active client (the tiles and the filter). */
  overview?: ClientOverview | undefined
  coachOptions?: CoachOption[]
  tagOptions?: TagOption[]
  showCoachFilter?: boolean
  needsAvailable?: boolean
  onLoadMore?: () => void
  onRetry?: () => void
  onOpenClient?: (client: ClientCardData) => void
  /** What the "⋯" menu can do. An action that is not given is not offered (move: head coach only). */
  actions?: ClientActions | undefined
  /** Opens the Add client dialog. Without it the button is disabled. */
  onAddClient?: (() => void) | undefined
  /** Opens the Export dialog (D05.1). Without it the button is disabled. */
  onExport?: (() => void) | undefined
  /** Opens the Manage tags dialog (D05.1). Without it the button is disabled. */
  onManageTags?: (() => void) | undefined
}) {
  const own = useClientsControls()
  const { filters, setFilters, search, setSearch, view, setView, sort, setSort } = controls ?? own
  const narrowed = filtersActive(filters) || search.trim() !== ''

  function clearAll() {
    setFilters(DEFAULT_FILTERS)
    setSearch('')
  }

  let content
  if (loading) {
    content = (
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading clients</span>
        {view === 'cards' ? <CardSkeletons count={CLIENTS_PAGE_SIZE} /> : <RowSkeletons count={CLIENTS_PAGE_SIZE} />}
      </div>
    )
  } else if (error) {
    content = (
      <ErrorState title="We could not load your clients">
        <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      </ErrorState>
    )
  } else if (clients.length === 0) {
    content =
      filters.status === 'invited' && search.trim() === '' ? (
        <EmptyState title="No invited clients">Clients you invite will show here until they accept.</EmptyState>
      ) : narrowed ? (
        <EmptyState title="No clients match">
          Try a different search or filter.
          <Button variant="outline" size="sm" className="mx-auto mt-3 block" onClick={clearAll}>
            Clear search and filters
          </Button>
        </EmptyState>
      ) : (
        <EmptyState title="No clients yet">Clients you add, or that join with an invite, will show up here.</EmptyState>
      )
  } else {
    content = (
      <>
        {view === 'cards' ? (
          <ClientCards clients={clients} onOpen={onOpenClient} actions={actions} />
        ) : (
          <ClientList clients={clients} onOpen={onOpenClient} actions={actions} />
        )}
        <LoadMore view={view} shown={clients.length} total={total} hasMore={hasMore} loading={loadingMore} onLoadMore={onLoadMore} />
      </>
    )
  }

  return (
    <div className="flex flex-col gap-[1.375rem]">
      <ClientsHeader counts={counts} onAdd={onAddClient} onExport={onExport} onManageTags={onManageTags} />
      <ClientsTiles total={counts?.active} overview={overview} />
      {/* two columns at every width: the filters never drop above the list; a table too wide scrolls inside its card */}
      <div className="grid grid-cols-[minmax(11rem,15rem)_minmax(0,1fr)] items-start gap-5">
        <ClientsFilters
          value={filters}
          onChange={setFilters}
          coaches={coachOptions}
          tags={tagOptions}
          showCoach={showCoachFilter}
          needsAvailable={needsAvailable}
          needCounts={overview?.needs}
          statusCounts={counts ? { active: counts.active, invited: counts.invited, archived: counts.archived } : undefined}
        />
        <div className="flex min-w-0 flex-col gap-3.5">
          <ClientsToolbar search={search} onSearch={setSearch} view={view} onView={setView} sort={sort} onSort={setSort} />
          {content}
        </div>
      </div>
    </div>
  )
}
