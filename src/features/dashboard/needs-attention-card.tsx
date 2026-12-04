import { useId, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CalendarDays,
  Check,
  ChevronDown,
  ListFilter,
  MessageCircle,
  MoreHorizontal,
  Search,
  X,
} from 'lucide-react'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UserAvatar } from '@/components/user-avatar'
import { useDashboardAlerts } from '@/features/app/queries'
import { ClientPill } from '@/features/clients/client-pill'
import type { AlertClient, AlertKey } from '@/lib/api'
import { toneFor } from '@/lib/avatar-tone'
import { FROM_DASHBOARD } from '@/lib/router-history'
import { cn } from '@/lib/utils'
import { ALERT_KEYS, ALERT_LABEL, alertPill, dayIn } from './alerts'
import { AutoLoadMore } from './auto-load-more'
import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import { NEEDS_PAGE_SIZE, clientSubline, type DashboardScope } from './needs'
import { RecentWeeksGrid } from './recent-weeks-grid'
import { SnoozeMenu, SnoozedNote } from './snooze-menu'

type Sort = 'urgent' | 'name' | 'newest'
const SORTS: ReadonlyArray<{ value: Sort; label: string }> = [
  { value: 'urgent', label: 'Most urgent' },
  { value: 'name', label: 'Name' },
  { value: 'newest', label: 'Newest' },
]
const chip = 'h-9 gap-1.5 rounded-full px-3.5 text-[0.8125rem] font-extrabold'

/** What the row menu can open; the dialogs live on the page. */
export type RowActions = {
  services: (client: AlertClient) => void
  /** Head coach only. */
  move?: ((client: AlertClient) => void) | undefined
}

type Props = { scope: DashboardScope; timeZone: string; actions: RowActions }

/**
 * "Needs attention" as a list (design Main2, filters and snooze from "01b" A and B; task D09.2, CW-ADR-039):
 * the clients the alert rules flag, the most urgent first. The count on each filter is the number of rows it
 * shows (FUNC-021). Snoozed clients are left out and listed on their own behind "Show N snoozed clients".
 */
export function NeedsAttentionCard({ scope, timeZone, actions }: Props) {
  const [picked, setPicked] = useState<AlertKey[]>([])
  const [sort, setSort] = useState<Sort>('urgent')
  const [snoozedView, setSnoozedView] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const today = dayIn(new Date(), timeZone)

  // the search box of this card (it moved here from the page header, 4 Dec 2026): it narrows this list only
  const [search, setSearch] = useState('')
  const q = useDebouncedValue(search).trim()

  const list = useDashboardAlerts(
    {
      search: q,
      coaches: scope.coaches,
      alerts: snoozedView ? [] : picked,
      sort,
      snoozed: snoozedView,
      range: scope.range,
    },
    NEEDS_PAGE_SIZE,
  )
  const first = list.data?.pages[0]
  const rows = (list.data?.pages ?? []).flatMap((p) => p.clients)
  const narrowed = q !== '' || picked.length > 0

  const toggle = (key: AlertKey) =>
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]))
  const scroller = useRef<HTMLDivElement>(null)

  return (
    // As tall as its rows up to a maximum (4 Dec 2026: no empty space when there are few); the list scrolls inside and loads more at its bottom (spec D09.3 5.6).
    <section
      aria-labelledby="needs-attention-heading"
      className="flex max-h-[38rem] flex-col overflow-hidden rounded-[1.375rem] border border-border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-[1.125rem]">
        <div className="flex items-baseline gap-1.5 border-b border-border">
          <h2
            id="needs-attention-heading"
            className="-mb-px border-b-[3px] border-primary pb-3 text-[1.0625rem] font-extrabold"
          >
            Needs attention
          </h2>
          {first ? (
            <span className="pb-3 text-[0.8125rem] font-extrabold text-accent-text">{first.all}</span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex h-9 w-[13rem] max-w-full items-center gap-2 rounded-xl border border-border bg-card px-3 text-muted-foreground focus-within:ring-3 focus-within:ring-ring/50">
            <Search aria-hidden="true" className="size-4 flex-none" />
            <input
              type="search"
              aria-label="Search clients"
              placeholder="Search clients…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>
          <label className="flex items-center gap-1 text-[0.8125rem] font-bold text-muted-foreground">
            Sort:
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="rounded-md bg-transparent font-bold text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {snoozedView ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <p className="text-sm font-bold">Snoozed clients{first ? ` · ${first.total}` : ''}</p>
          <Button variant="outline" className={chip} onClick={() => setSnoozedView(false)}>
            Back to Needs attention
          </Button>
        </div>
      ) : (
        <div
          role="group"
          aria-label="Show clients who need"
          className="flex flex-wrap items-center gap-2 px-5 py-4"
        >
          <Button
            variant={picked.length === 0 ? 'action' : 'outline'}
            className={chip}
            aria-pressed={picked.length === 0}
            onClick={() => setPicked([])}
          >
            All{first ? ` ${first.all}` : ''}
          </Button>
          {picked.map((k) => (
            <Button key={k} variant="action" className={chip} aria-pressed onClick={() => toggle(k)}>
              {ALERT_LABEL[k]}
              {first ? ` ${first.counts[k]}` : ''}
            </Button>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className={chip}>
                <ListFilter aria-hidden="true" className="size-4" />
                More filters{picked.length > 0 ? ` · ${picked.length}` : ''}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-72">
              <DropdownMenuLabel className="text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">
                Show clients who…
              </DropdownMenuLabel>
              {ALERT_KEYS.map((k) => (
                <DropdownMenuCheckboxItem
                  key={k}
                  checked={picked.includes(k)}
                  onCheckedChange={() => toggle(k)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {ALERT_LABEL[k]}
                  <small className="ml-auto pl-3 text-xs font-bold text-muted-foreground">
                    {first?.counts[k] ?? '—'}
                  </small>
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={picked.length === 0} onSelect={() => setPicked([])}>
                Clear filters
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {picked.length > 0 ? (
            <Button variant="ghost" className={cn(chip, 'text-accent-text')} onClick={() => setPicked([])}>
              <X aria-hidden="true" className="size-4" />
              Clear filters
            </Button>
          ) : null}
        </div>
      )}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        {list.isPending ? (
          <div className="px-5 pb-5">
            <LoadingState label="Loading clients who need attention" />
          </div>
        ) : list.isError ? (
          <div className="space-y-3 px-5 pb-5">
            <ErrorState title="We could not load these clients">
              Check your connection, then try again.
            </ErrorState>
            <Button variant="outline" onClick={() => void list.refetch()}>
              Retry
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <CaughtUp state={snoozedView ? 'snoozed' : narrowed ? 'narrowed' : 'clear'} />
        ) : (
          <ul className="px-3 pb-1">
            {rows.map((client) => (
              <NeedRow
                key={client.userId}
                client={client}
                open={open === client.userId}
                onToggle={() => setOpen(open === client.userId ? null : client.userId)}
                today={today}
                timeZone={timeZone}
                actions={actions}
              />
            ))}
          </ul>
        )}
        <AutoLoadMore
          rootRef={scroller}
          hasMore={list.hasNextPage}
          loading={list.isFetchingNextPage}
          onMore={() => void list.fetchNextPage()}
          label="Loading more clients"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-[1.625rem] py-3.5">
        <div className="flex flex-wrap items-center gap-4">
          {!snoozedView && first && first.snoozed > 0 ? (
            <button type="button" className={linkButton} onClick={() => setSnoozedView(true)}>
              Show {first.snoozed} snoozed {first.snoozed === 1 ? 'client' : 'clients'}
            </button>
          ) : null}
        </div>
        <span className="text-xs text-muted-foreground">Click a client to see details</span>
      </div>
    </section>
  )
}

const linkButton =
  'rounded-md text-[0.8125rem] font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'

const EMPTY = {
  clear: ['All caught up', 'Nobody needs attention right now.'],
  narrowed: ['No clients match', 'Try another filter or search.'],
  snoozed: ['No snoozed clients', 'Every client with an alert is in the list.'],
} as const

function CaughtUp({ state }: { state: keyof typeof EMPTY }) {
  const [title, text] = EMPTY[state]
  return (
    <div className="flex items-center gap-3 px-5 pb-4">
      <span
        aria-hidden="true"
        className="flex size-10 flex-none items-center justify-center rounded-full bg-success-soft text-success"
      >
        <Check className="size-5" strokeWidth={3} />
      </span>
      <div>
        <p className="text-sm font-bold">{title}</p>
        <p className="text-[0.8125rem] text-muted-foreground">{text}</p>
      </div>
    </div>
  )
}

const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}%`)
/** "Snooze Dev", as the design labels the row icons. */
const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? name

function NeedRow({
  client,
  open,
  onToggle,
  today,
  timeZone,
  actions,
}: {
  client: AlertClient
  open: boolean
  onToggle: () => void
  today: string
  timeZone: string
  actions: RowActions
}) {
  const panelId = useId()
  const name = client.name ?? 'Unnamed client'
  const who = { id: client.userId, first: firstWord(name) }
  const c = client.compliance
  return (
    <li
      className={cn(
        open ? 'my-1.5 rounded-2xl border-[1.5px] border-primary' : 'shadow-[inset_0_1px_0_var(--border)]',
      )}
    >
      <div className="flex items-center gap-2 py-1.5 pr-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-[0.875rem] px-2.5 py-2 text-left hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <UserAvatar name={name} tone={toneFor(client.userId)} className="size-10 text-sm" />
          <span className="w-[10.625rem] min-w-0">
            <b className="block truncate text-[0.9375rem]">{name}</b>
            <span className="block truncate text-xs font-semibold text-muted-foreground">
              {clientSubline(client)}
            </span>
          </span>
          <span className="flex min-w-[12.5rem] flex-1 flex-wrap gap-1.5">
            {client.alerts.map((a) => (
              <ClientPill key={a.key} pill={alertPill(a)} dot />
            ))}
          </span>
        </button>
        {/* Row icons in the design's order: message, snooze, calendar, more, then the open/close arrow. Message does
            nothing yet (chat is not in the MVP) and says "Coming soon" (Dashboard owner, 3 Dec 2026). */}
        <div className="flex items-center gap-0.5">
          <MessageSoon first={who.first} />
          {client.snoozedUntil ? (
            <SnoozedNote client={who} snoozedUntil={client.snoozedUntil} timeZone={timeZone} />
          ) : (
            <SnoozeMenu client={who} today={today} />
          )}
          <Button asChild variant="ghost" size="icon-sm" className="rounded-xl text-muted-foreground">
            <Link
              to="/clients/$clientId/calendar"
              params={{ clientId: client.userId }}
              state={FROM_DASHBOARD}
              aria-label={`Open calendar of ${who.first}`}
            >
              <CalendarDays aria-hidden="true" className="size-[1.125rem]" />
            </Link>
          </Button>
          <RowMenu client={client} first={who.first} actions={actions} />
          {/* The same toggle as the row itself, for the mouse; keyboard and screen reader users have the row button. */}
          <Button
            variant="ghost"
            size="icon-sm"
            tabIndex={-1}
            aria-hidden="true"
            className="rounded-xl text-muted-foreground"
            onClick={onToggle}
          >
            <ChevronDown className={cn('size-[1.125rem] transition-transform', open && 'rotate-180')} />
          </Button>
        </div>
      </div>
      {open ? (
        <div id={panelId} className="flex flex-wrap gap-3 pr-3.5 pb-3.5 pl-16">
          {client.recent ? <RecentWeeksGrid recent={client.recent} /> : null}
          <dl className="grid grid-cols-[repeat(2,minmax(6.875rem,1fr))] content-start gap-x-5 gap-y-3 rounded-2xl bg-field p-3.5">
            <Stat
              label="This week"
              value={
                client.recent ? `${client.recent.thisWeek.done} of ${client.recent.thisWeek.planned}` : '—'
              }
              note={client.recent ? 'workouts done' : undefined}
            />
            <Stat
              label="Best streak"
              value={c?.streak ? `${c.streak.best} ${c.streak.best === 1 ? 'day' : 'days'}` : '—'}
              note={c?.streak ? `now ${c.streak.current}` : undefined}
            />
            <Stat label="Training · 30d" value={pct(c?.training?.d30)} />
            <Stat label="Nutrition · 30d" value={pct(c?.nutrition?.d30)} />
          </dl>
          {/* No buttons in the opened row: no Open profile, Open calendar or Message (Dashboard owner, 3 Dec 2026).
              The row's calendar icon opens the calendar and its "⋯" menu opens the profile. */}
        </div>
      ) : null}
    </li>
  )
}

/**
 * The design's message icon. Chat is not in the MVP, so it does nothing and says "Coming soon" on hover and on
 * keyboard focus. aria-disabled, not disabled: a disabled button can be neither focused nor hovered for its tip.
 */
function MessageSoon({ first }: { first: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-disabled="true"
          aria-label={`Message ${first}: coming soon`}
          className="cursor-default rounded-xl text-muted-foreground"
          onClick={(e) => e.preventDefault()}
        >
          <MessageCircle aria-hidden="true" className="size-[1.125rem]" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Messaging is coming soon</TooltipContent>
    </Tooltip>
  )
}

/** The "⋯" menu of design "01b" B. Send message stays greyed out: chat is not in the MVP. */
function RowMenu({ client, first, actions }: { client: AlertClient; first: string; actions: RowActions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-xl text-muted-foreground"
          aria-label={`More for ${first}`}
        >
          <MoreHorizontal aria-hidden="true" className="size-[1.125rem]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-60">
        <DropdownMenuItem onSelect={() => actions.services(client)}>
          Manage coaching services
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/clients/$clientId/profile" params={{ clientId: client.userId }} state={FROM_DASHBOARD}>
            Open client profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem disabled>
          Send message
          <small className="ml-auto text-xs font-bold text-muted-foreground">Soon</small>
        </DropdownMenuItem>
        {actions.move ? (
          <DropdownMenuItem disabled={client.coach === null} onSelect={() => actions.move?.(client)}>
            Move to another coach
            <small className="ml-auto text-xs font-bold text-muted-foreground">
              {client.coach === null ? 'No coach yet' : 'Head coach'}
            </small>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string | undefined }) {
  return (
    <div>
      <dt className="text-[0.625rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 text-2xl font-extrabold">{value}</dd>
      {note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  )
}
