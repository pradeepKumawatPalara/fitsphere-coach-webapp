import { useState, type ReactNode } from 'react'
import {
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  MessageCircle,
  Maximize2,
  Plus,
  Search,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { UserAvatar, type AvatarTone } from '@/components/user-avatar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  useCancelInvitation,
  useCoachClients,
  useCoachesOverview,
  useCoachInvitedClients,
  useCoaches,
  useInvitations,
  useResendInvitation,
} from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import {
  ApiRequestError,
  type CoachClient,
  type CoachesOverview,
  type CoachMember,
  type Invitation,
  type InviteResult,
} from '@/lib/api'
import { toneFor } from '@/lib/avatar-tone'
import { cn } from '@/lib/utils'
import { AdherenceBar } from '@/features/clients/client-pill'
import { AddCoachDialog } from './add-coach-dialog'
import { AssignClientDialog, DeactivateCoachDialog, MakeHeadDialog, MoveClientDialog } from './coach-dialogs'
import { coachName } from './coach-utils'
import { InviteLinkNotice } from './invite-link-notice'

// Design: board "03 · Coaches | 2 · Coaches as a list (name, tags, ›); click a coach to split 2:8 with
// their clients". Percentages, "need attention" and check-in numbers wait for the adherence formula
// (CQ-30). Training and Nutrition are decided (option 1): a coach's number is the plain average of their active
// clients' 30-day figures, only clients that have one. Touchpoints and check-ins are not decided, so they still show
// a dash and an empty bar instead of an invented number. Message and Assign client are in the design but not built yet (chat is outside the MVP), so they are shown disabled.

const inviteKey = (id: string) => `invite:${id}`
const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
const sentText = (i: Invitation) =>
  i.status === 'expired'
    ? 'Invitation expired'
    : `Invite sent ${daysAgo(i.sentAt) === 0 ? 'today' : `${daysAgo(i.sentAt)} days ago`}`
const firstName = (name: string) => name.split(/\s+/)[0] ?? name

// Board classes: .btn (black, 44px), .btn2 (outlined), .ib (icon button), .st (24px tag), .ov (small caps label)
const btn = 'h-11 rounded-[0.875rem] px-[1.125rem] text-sm font-extrabold'
const btn2 = 'h-11 rounded-[0.875rem] px-4 text-sm font-extrabold'
const st = 'inline-flex h-6 items-center rounded-full px-[0.5625rem] text-xs font-extrabold whitespace-nowrap'
const ov = 'text-[0.6875rem] font-extrabold tracking-[1.2px] text-muted-foreground uppercase'

type RoleKind = 'head_coach' | 'coach' | 'invited' | 'expired' | 'deactivated'
const ROLE_STYLE: Record<RoleKind, string> = {
  head_coach: 'bg-action text-action-foreground',
  coach: 'bg-field text-foreground',
  invited: 'bg-accent text-accent-foreground',
  expired: 'bg-danger-soft text-danger-text',
  deactivated: 'bg-muted text-muted-foreground',
}
const ROLE_LABEL: Record<RoleKind, string> = {
  head_coach: 'Head coach',
  coach: 'Coach',
  invited: 'Invited',
  expired: 'Expired',
  deactivated: 'Deactivated',
}

function Tag({ kind, children }: { kind: 'co' | 'none'; children: ReactNode }) {
  return (
    <span className={cn(st, kind === 'co' ? 'bg-field text-foreground' : 'bg-field text-muted-foreground')}>
      {children}
    </span>
  )
}

/**
 * A percentage with its bar. `value` null = nothing to measure yet; left out = the number is not decided yet
 * (touchpoints). Either way a dash and an empty bar, never an invented number.
 */
function Pct({ value }: { value?: number | null }) {
  if (value === undefined || value === null) {
    return (
      <span className="flex flex-col gap-[0.3125rem] text-[0.8125rem] font-extrabold">
        <span aria-label={value === null ? 'No data yet' : 'Not available yet'}>—</span>
        <AdherenceBar percent={null} />
      </span>
    )
  }
  return (
    <span className="flex flex-col gap-[0.3125rem] text-[0.8125rem] font-extrabold">
      <span>{value}%</span>
      <AdherenceBar percent={value} />
    </span>
  )
}

function Tile({
  tone,
  label,
  value,
  note,
  dot,
  icon: Icon,
}: {
  tone: string
  label: string
  value: string
  note: string
  dot: string
  icon: typeof Users
}) {
  return (
    <div className={cn('flex min-h-28 flex-col gap-1.5 rounded-[1.375rem] px-[1.125rem] py-4', tone)}>
      <div className="flex items-center justify-between text-[0.8125rem] font-extrabold">
        {label}
        <span className={cn('flex size-[1.875rem] items-center justify-center rounded-full text-white', dot)}>
          <Icon aria-hidden="true" className="size-[0.9375rem]" strokeWidth={2.4} />
        </span>
      </div>
      <p className="mt-auto text-4xl leading-[38px] font-extrabold tracking-tight">{value}</p>
      <p className="text-xs font-bold text-muted-foreground">{note}</p>
    </div>
  )
}

type Row = {
  key: string
  name: string
  email: string
  kind: RoleKind
  tone: AvatarTone
  clients: number | null
  note: string | null
  /** Average of the coach's clients' 30-day figures; null = none to average (or not loaded yet). */
  training: number | null
  nutrition: number | null
}

function toRows(people: CoachMember[], invitations: Invitation[], youId: string | undefined, overview: CoachesOverview | undefined): Row[] {
  const members = people.map<Row>((p) => ({
    key: p.userId,
    name: p.userId === youId ? `${coachName(p)} (you)` : coachName(p),
    email: p.email,
    kind: p.role,
    tone: p.role === 'head_coach' ? 'orange' : toneFor(p.userId),
    clients: p.clientCount,
    note: null,
    training: overview?.coaches[p.userId]?.training ?? null,
    nutrition: overview?.coaches[p.userId]?.nutrition ?? null,
  }))
  const invited = invitations.map<Row>((i) => ({
    key: inviteKey(i.id),
    name: i.invitedName ?? i.email,
    email: i.email,
    kind: i.status === 'expired' ? 'expired' : 'invited',
    tone: 'plain',
    clients: null,
    note: sentText(i),
    training: null,
    nutrition: null,
  }))
  return [...members, ...invited]
}

const dayMonth = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

/** Coaches who left. They keep their name on the plans and notes they wrote; they have no clients and no actions. */
function toDeactivatedRows(people: CoachMember[]): Row[] {
  return people.map<Row>((p) => ({
    key: p.userId,
    name: coachName(p),
    email: p.email,
    kind: 'deactivated',
    tone: 'plain',
    clients: null,
    note: p.deactivatedAt ? `Deactivated ${dayMonth(p.deactivatedAt)}` : null,
    training: null,
    nutrition: null,
  }))
}

const COLS = 'grid-cols-[minmax(220px,1.6fr)_minmax(260px,2.4fr)_repeat(3,90px)_28px]'

function FullList({ rows, onSelect, readOnly = false }: { rows: Row[]; onSelect: (key: string) => void; readOnly?: boolean }) {
  return (
    <section
      aria-label="Coaches table"
      className="relative overflow-hidden rounded-[1.375rem] border border-border bg-card"
    >
      <div className="overflow-x-auto">
        <div className="min-w-[56.25rem]">
          <div className={cn('grid items-center gap-3.5 border-b border-border px-5 py-3', COLS, ov)}>
            <span>Coach</span>
            <span>Tags</span>
            <span>Training</span>
            <span>Nutrition</span>
            <span>Touchpoints</span>
            <span />
          </div>
          <ul aria-label="Coaches">
            {rows.map((row) => (
              <li key={row.key} className="border-b border-border last:border-b-0">
                {readOnly ? (
                  <div className={cn('grid w-full items-center gap-3.5 px-5 py-3.5 text-left', COLS)}>
                  <span className="flex min-w-0 items-center gap-3">
                    <UserAvatar name={row.name} tone={row.tone} className="size-11 text-sm" />
                    <span className="min-w-0">
                      <b className="block truncate text-[1.0625rem] font-extrabold tracking-tight">
                        {row.name}
                      </b>
                      <span className="block truncate text-xs font-semibold text-muted-foreground">
                        {row.email}
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <span className={cn(st, ROLE_STYLE[row.kind])}>{ROLE_LABEL[row.kind]}</span>
                    {row.clients !== null ? (
                      <Tag kind="co">
                        {row.clients} {row.clients === 1 ? 'client' : 'clients'}
                      </Tag>
                    ) : null}
                    {row.note ? <Tag kind="none">{row.note}</Tag> : null}
                  </span>
                  <Pct value={null} />
                  <Pct value={null} />
                  <Pct />
                  <span />
                  </div>
                ) : (
                <button
                  type="button"
                  onClick={() => onSelect(row.key)}
                  className={cn(
                    'grid w-full items-center gap-3.5 px-5 py-3.5 text-left hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                    COLS,
                  )}
                >
                  {/* the button is named by what it shows (WCAG 2.5.3); this says what it does */}
                  <span className="sr-only">Open clients of </span>
                  <span className="flex min-w-0 items-center gap-3">
                    <UserAvatar name={row.name} tone={row.tone} className="size-11 text-sm" />
                    <span className="min-w-0">
                      <b className="block truncate text-[1.0625rem] font-extrabold tracking-tight">
                        {row.name}
                      </b>
                      <span className="block truncate text-xs font-semibold text-muted-foreground">
                        {row.email}
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <span className={cn(st, ROLE_STYLE[row.kind])}>{ROLE_LABEL[row.kind]}</span>
                    {row.clients !== null ? (
                      <Tag kind="co">
                        {row.clients} {row.clients === 1 ? 'client' : 'clients'}
                      </Tag>
                    ) : null}
                    {row.note ? <Tag kind="none">{row.note}</Tag> : null}
                  </span>
                  <Pct value={row.kind === 'invited' || row.kind === 'expired' ? null : row.training} />
                  <Pct value={row.kind === 'invited' || row.kind === 'expired' ? null : row.nutrition} />
                  <Pct />
                  <span className="flex justify-end text-muted-foreground">
                    <ChevronRight aria-hidden="true" className="size-5" strokeWidth={2.4} />
                  </span>
                </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function FoldedList({
  rows,
  selected,
  onSelect,
  onBack,
}: {
  rows: Row[]
  selected: string
  onSelect: (key: string) => void
  onBack: () => void
}) {
  return (
    // The wrapper takes the height of the summary card next to it; the card inside fills it and only
    // the list scrolls, so a long team never makes the page longer.
    <div className="relative min-w-0">
      <nav
        aria-label="Coaches"
        className="absolute inset-0 flex flex-col overflow-hidden rounded-[1.375rem] border border-border bg-card"
      >
        <div className="flex min-h-10 flex-none items-center gap-2 border-b border-border py-1 pr-2.5 pl-5">
          <span className={cn(ov, 'flex-1')}>Coach</span>
          <button
            type="button"
            aria-label="Back to full coach list"
            title="Back to full list"
            onClick={onBack}
            className="flex size-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Maximize2 aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.2} />
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {rows.map((row) => {
            const on = row.key === selected
            return (
              <li key={row.key} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => onSelect(row.key)}
                  aria-current={on ? 'true' : 'false'}
                  aria-label={`${row.name}, ${row.clients === null ? 'Invite pending' : `${row.clients} ${row.clients === 1 ? 'client' : 'clients'}`}`}
                  className={cn(
                    'flex w-full min-w-0 items-center gap-3 px-5 py-3.5 text-left hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                    on && 'bg-accent shadow-[inset_4px_0_0_var(--primary)] hover:bg-accent',
                  )}
                >
                  <UserAvatar
                    name={row.name}
                    tone={row.tone}
                    className={cn(
                      'size-11 text-sm',
                      on && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <b
                      className={cn(
                        'block truncate text-[1.0625rem] font-extrabold tracking-tight',
                        on && 'text-accent-foreground',
                      )}
                      title={row.name}
                    >
                      {row.name}
                    </b>
                    <span
                      className={cn(
                        'block truncate text-xs font-semibold',
                        on ? 'text-accent-foreground' : 'text-muted-foreground',
                      )}
                      title={row.email}
                    >
                      {row.email}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}

const RING = 145 // 2 * pi * 23, as in the design

function MetricCards({ training, nutrition }: { training: number | null; nutrition: number | null }) {
  // Touchpoints and check-ins wait for their own formula, so their rings stay empty.
  const items = [
    ['Training', 'last 30 days', 'stroke-metric-training', training],
    ['Nutrition', 'last 30 days', 'stroke-metric-nutrition', nutrition],
    ['Touchpoints', 'this week', 'stroke-metric-touchpoints', undefined],
    ['Check-ins', 'reviewed', 'stroke-metric-checkins', undefined],
  ] as const
  return (
    <div className="grid flex-none grid-cols-4 gap-3">
      {items.map(([label, period, stroke, value]) => (
        <div
          key={label}
          className="flex items-center gap-3 rounded-2xl border border-border bg-background p-3"
        >
          <span className="relative size-[3.25rem] flex-none">
            <svg width="52" height="52" viewBox="0 0 58 58" aria-hidden="true">
              <circle cx="29" cy="29" r="23" fill="none" className="stroke-track" strokeWidth="7" />
              <circle
                cx="29"
                cy="29"
                r="23"
                fill="none"
                className={stroke}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={`${typeof value === 'number' ? Math.round((RING * value) / 100) : 0} ${RING}`}
                transform="rotate(-90 29 29)"
              />
            </svg>
            <b
              aria-label={value === undefined ? 'Not available yet' : value === null ? 'No data yet' : undefined}
              className="absolute inset-0 flex items-center justify-center text-xs"
            >
              {typeof value === 'number' ? `${value}%` : '—'}
            </b>
          </span>
          <span>
            <b className="block text-sm">{label}</b>
            <span className="text-xs font-bold text-muted-foreground">{period}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

// Fluid columns, so the same table fits the card at every width without a sideways scroll.
const CLIENT_COLS = 'grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,5.5rem)_minmax(0,5.5rem)_9.5rem]'
const PAGE_SIZE = 5

/** "Showing 1–5 of 12" with Previous / Next. */
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1
  const to = Math.min(total, (page + 1) * PAGE_SIZE)
  return (
    <nav
      aria-label="Clients pages"
      className="flex flex-none items-center justify-between gap-3 border-t border-border pt-3"
    >
      <p className="text-xs font-bold text-muted-foreground" aria-live="polite">
        Showing {from}–{to} of {total}
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="h-9 rounded-[0.875rem] px-3 text-xs font-extrabold"
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft aria-hidden="true" className="size-4" strokeWidth={2.4} />
          Previous
        </Button>
        <Button
          variant="outline"
          className="h-9 rounded-[0.875rem] px-3 text-xs font-extrabold"
          disabled={(page + 1) * PAGE_SIZE >= total}
          onClick={() => onPage(page + 1)}
        >
          Next
          <ChevronRight aria-hidden="true" className="size-4" strokeWidth={2.4} />
        </Button>
      </div>
    </nav>
  )
}

/** "Sent 2 days ago" for an invitation; the tag in the row says whether it is still open. */
const sentAgo = (iso: string) => (daysAgo(iso) === 0 ? 'sent today' : `sent ${daysAgo(iso)} ${daysAgo(iso) === 1 ? 'day' : 'days'} ago`)

/** The clients this coach has invited who have not accepted yet. They are not clients until they accept. */
function InvitedClients({ coach, search }: { coach: CoachMember; search: string }) {
  const invited = useCoachInvitedClients(coach.userId, search)
  const first = firstName(coachName(coach))
  if (invited.isError) {
    return (
      <p className="flex-none border-t border-border pt-3 text-xs text-muted-foreground">
        We could not load {first}&apos;s invited clients.{' '}
        <button type="button" onClick={() => void invited.refetch()} className="font-extrabold text-accent-text underline">
          Retry
        </button>
      </p>
    )
  }
  if (!invited.data || invited.data.total === 0) return null
  return (
    <section aria-label={`${first}'s invited clients`} className="flex flex-none flex-col gap-1 border-t border-border pt-3">
      <h4 className={ov}>Invited · {invited.data.total}</h4>
      <ul aria-label="Invited clients">
        {invited.data.clients.map((c) => (
          <li key={c.invitationId} className="flex items-center gap-3 border-t border-border px-1 py-2.5 first:border-t-0">
            <UserAvatar name={c.name ?? c.email} tone="plain" className="size-10 text-[0.8125rem]" />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-sm">{c.name ?? c.email}</b>
              <span className="block truncate text-xs font-semibold text-muted-foreground">{c.email}</span>
            </span>
            <span className={cn(st, ROLE_STYLE[c.status === 'expired' ? 'expired' : 'invited'])}>
              {c.status === 'expired' ? 'Invite expired' : `Invited · ${sentAgo(c.sentAt)}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ClientsTable({ coach, onMove }: { coach: CoachMember; onMove: (client: CoachClient) => void }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const clients = useCoachClients(coach.userId, search, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const first = firstName(coachName(coach))
  const total = clients.data?.total ?? 0
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)

  // After a client is moved away the last page can disappear: step back to the new last page.
  if (clients.isSuccess && page > lastPage) setPage(lastPage)

  return (
    <div className="flex flex-1 flex-col gap-[1.125rem]">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="min-w-40 flex-1 text-lg font-extrabold">Clients · {coach.clientCount}</h3>
        <div
          role="group"
          aria-label="Filter clients"
          className="inline-flex flex-wrap gap-0.5 rounded-[0.875rem] bg-field p-1"
        >
          <button
            type="button"
            aria-pressed="true"
            className="rounded-[0.625rem] bg-card px-3.5 py-2 text-[0.8125rem] font-bold shadow-sm"
          >
            All {coach.clientCount}
          </button>
          <button
            type="button"
            disabled
            title="Needs attention is coming soon"
            className="rounded-[0.625rem] px-3.5 py-2 text-[0.8125rem] font-bold text-muted-foreground disabled:cursor-not-allowed"
          >
            Needs attention
          </button>
        </div>
        <label className="flex h-11 w-[16.25rem] max-w-full items-center gap-2.5 rounded-[0.875rem] border border-border bg-card px-3.5 text-muted-foreground">
          <Search aria-hidden="true" className="size-[1.125rem]" />
          <input
            aria-label={`Search ${first}'s clients`}
            placeholder={`Search ${first}'s clients`}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(0)
            }}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
      </div>

      {clients.isPending ? (
        <LoadingState label="Loading clients" />
      ) : clients.isError ? (
        <ErrorState title="We could not load these clients">
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void clients.refetch()}>
            Retry
          </Button>
        </ErrorState>
      ) : (
        // Room for the header and 5 rows, so the card keeps the same height on every page.
        <div className="min-h-[20.5rem] flex-1">
          <div>
            <div className={cn('grid items-center gap-3 px-1 py-2', CLIENT_COLS, ov)}>
              <span>Client</span>
              <span>Training and diet</span>
              <span>Training</span>
              <span>Nutrition</span>
              <span />
            </div>
            {clients.data.clients.length === 0 ? (
              search.trim() ? (
                <p className="border-t border-border px-1 py-3 text-[0.8125rem] text-muted-foreground">
                  No clients match. Clear the search to see everyone.
                </p>
              ) : (
                <p className="border-t border-border px-1 py-3 text-[0.8125rem] text-muted-foreground">
                  {first} has no clients yet. Clients you move here will show up in this list.
                </p>
              )
            ) : (
              <ul aria-label="Clients">
                {clients.data.clients.map((client) => (
                  <li
                    key={client.userId}
                    className={cn('grid items-center gap-3 border-t border-border px-1 py-2.5', CLIENT_COLS)}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        name={client.name}
                        tone={toneFor(client.userId)}
                        className="size-10 text-[0.8125rem]"
                      />
                      <span className="min-w-0">
                        <b className="block truncate text-sm">{client.name ?? 'Unnamed client'}</b>
                        <span className="block truncate text-xs font-semibold text-muted-foreground">
                          {client.goal ?? ''}
                        </span>
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      <span
                        aria-label="Not available yet"
                        className="text-[0.8125rem] font-extrabold text-muted-foreground"
                      >
                        —
                      </span>
                    </span>
                    <Pct value={client.training30} />
                    <Pct value={client.nutrition30} />
                    <span className="flex justify-end">
                      <Button
                        variant="outline"
                        aria-label={`Move ${client.name ?? 'client'} to another coach`}
                        className="h-9 rounded-[0.875rem] px-3 text-xs font-extrabold"
                        onClick={() => onMove(client)}
                      >
                        Move to coach…
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {clients.isSuccess && total > 0 ? <Pager page={page} total={total} onPage={setPage} /> : null}
      <InvitedClients coach={coach} search={search} />
    </div>
  )
}

export function CoachesPage({
  teamName,
  selected,
  onSelect,
}: {
  teamName: string
  selected?: string | undefined
  onSelect: (key: string | undefined) => void
}) {
  const coaches = useCoaches()
  // the Active / Deactivated filter: the page starts on the active team
  const [showing, setShowing] = useState<'active' | 'deactivated'>('active')
  const left = useCoaches({ status: 'deactivated', enabled: showing === 'deactivated' })
  const invitations = useInvitations()
  const me = useMe()
  const overview = useCoachesOverview()
  const resend = useResendInvitation()
  const cancel = useCancelInvitation()
  const [adding, setAdding] = useState(false)
  const [resent, setResent] = useState<InviteResult | null>(null)
  const [cancelling, setCancelling] = useState<Invitation | null>(null)
  const [moving, setMoving] = useState<CoachClient | null>(null)
  const [deactivating, setDeactivating] = useState<CoachMember | null>(null)
  const [handingOver, setHandingOver] = useState<CoachMember | null>(null)
  const [assigning, setAssigning] = useState(false)

  if (coaches.isPending || invitations.isPending) return <LoadingState label="Loading your team" />
  if (coaches.isError || invitations.isError) {
    return (
      <ErrorState title="We could not load your team">
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => {
            void coaches.refetch()
            void invitations.refetch()
          }}
        >
          Retry
        </Button>
      </ErrorState>
    )
  }

  const people = coaches.data.coaches
  const pending = invitations.data.invitations
  const waiting = pending.filter((i) => i.status === 'pending').length
  const rows = toRows(people, pending, me.data?.user.id, overview.data)
  const clientTotal = people.reduce((sum, p) => sum + p.clientCount, 0)
  const selectedCoach = people.find((p) => p.userId === selected)
  const selectedInvite = pending.find((i) => inviteKey(i.id) === selected)
  const selectedRow = rows.find((r) => r.key === selected)

  async function doResend(invitation: Invitation) {
    try {
      const result = await resend.mutateAsync(invitation.id)
      if (result.delivery === 'email') toast.success(`Invitation sent again to ${invitation.email}`)
      else setResent(result)
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError && error.code === 'INVITE_LIMIT'
          ? 'You have reached the limit of 20 invitations a day.'
          : 'We could not resend the invitation. Try again.',
      )
    }
  }

  async function confirmCancel() {
    if (!cancelling) return
    try {
      await cancel.mutateAsync(cancelling.id)
      toast.success('Invitation cancelled')
      if (selected === inviteKey(cancelling.id)) onSelect(undefined)
    } catch {
      toast.error('We could not cancel the invitation. Try again.')
    }
    setCancelling(null)
  }

  const split = selectedCoach ?? selectedInvite
  const headerName = selectedRow?.name ?? ''

  return (
    // With a coach open the page is at least as tall as the window (the main area has 2rem of padding top and
    // bottom), so on a tall window the cards fill it and the page does not scroll. The client rows always keep
    // room for 5, so on a short window the page scrolls a little instead of squeezing the rows away.
    <div className={cn('flex flex-col gap-5', split && 'md:min-h-[calc(100dvh-4rem)]')}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="mt-1 mb-1.5 text-4xl font-extrabold tracking-tight">Your team</h1>
          <p className="text-[0.9375rem] text-muted-foreground">
            {people.length} {people.length === 1 ? 'coach' : 'coaches'} and {waiting}{' '}
            {waiting === 1 ? 'invite' : 'invites'} at {teamName}. Only you, the head coach, see this page.
          </p>
        </div>
        <Button variant="action" className={btn} onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.4} />
          Add coach
        </Button>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        <Tile
          tone="bg-tile-purple"
          dot="bg-metric-checkins"
          icon={Users}
          label="Clients, all coaches"
          value={String(clientTotal)}
          note="You pay per client, not per coach"
        />
        <Tile
          tone="bg-tile-blue"
          dot="bg-dot-blue"
          icon={ChartColumn}
          label="Compliance"
          value={overview.data?.compliance.both == null ? '—' : `${overview.data.compliance.both}%`}
          note="Training + nutrition · 30 days"
        />
        <Tile
          tone="bg-tile-purple"
          dot="bg-metric-checkins"
          icon={Clipboard}
          label="Check-ins reviewed"
          value="—"
          note="this week"
        />
        <Tile
          tone="bg-tile-green"
          dot="bg-metric-touchpoints"
          icon={MessageCircle}
          label="Touchpoints"
          value="—"
          note="this week"
        />
      </div>

      {!split ? (
        <>
          <div role="group" aria-label="Show coaches" className="inline-flex flex-wrap gap-0.5 self-start rounded-[0.875rem] bg-field p-1">
            {(['active', 'deactivated'] as const).map((value) => {
              const count = value === 'active' ? (coaches.data.counts?.active ?? left.data?.counts?.active ?? people.length) : (coaches.data.counts?.deactivated ?? left.data?.counts?.deactivated)
              const on = showing === value
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setShowing(value)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[0.625rem] px-3.5 py-2 text-[0.8125rem] font-bold',
                    on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
                  )}
                >
                  {value === 'active' ? 'Active' : 'Deactivated'}
                  {count === undefined ? null : <span className="text-xs font-extrabold">{count}</span>}
                </button>
              )
            })}
          </div>
          {showing === 'deactivated' ? (
            left.isPending ? (
              <LoadingState label="Loading deactivated coaches" />
            ) : left.isError ? (
              <ErrorState title="We could not load the deactivated coaches">
                <Button variant="outline" size="sm" className="mt-2" onClick={() => void left.refetch()}>
                  Retry
                </Button>
              </ErrorState>
            ) : left.data.coaches.length === 0 ? (
              <EmptyState title="No deactivated coaches">Coaches you deactivate will show here, so you can still see who they were.</EmptyState>
            ) : (
              <>
                <FullList rows={toDeactivatedRows(left.data.coaches)} onSelect={onSelect} readOnly />
                <p className="text-xs text-muted-foreground">
                  Deactivated coaches have no access and no clients. Their plans and notes still show them as the author.
                </p>
              </>
            )
          ) : (
            <>
              <FullList rows={rows} onSelect={onSelect} />
              <p className="text-xs text-muted-foreground">
                Click a coach to see their clients. The list folds into a narrow column on the left.
              </p>
            </>
          )}
        </>
      ) : (
        <div className="grid flex-1 grid-cols-[minmax(0,2fr)_minmax(0,8fr)] items-stretch gap-4">
          <FoldedList
            rows={rows}
            selected={selected ?? ''}
            onSelect={onSelect}
            onBack={() => onSelect(undefined)}
          />

          <section
            aria-label={`${headerName}'s clients`}
            className="flex min-w-0 flex-col gap-[1.125rem] rounded-[1.375rem] border border-border bg-card p-5"
          >
            <div className="flex flex-none flex-wrap items-center gap-3.5">
              <UserAvatar name={headerName} tone={selectedRow?.tone ?? 'plain'} className="size-14 text-lg" />
              <div className="min-w-[13.75rem] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-extrabold tracking-tight">
                    {selectedCoach
                      ? coachName(selectedCoach)
                      : (selectedInvite?.invitedName ?? selectedInvite?.email)}
                  </h2>
                  {selectedRow ? (
                    <span className={cn(st, ROLE_STYLE[selectedRow.kind])}>
                      {ROLE_LABEL[selectedRow.kind]}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                  {selectedCoach?.email ?? selectedInvite?.email}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedCoach ? (
                    <Tag kind="co">
                      {selectedCoach.clientCount} {selectedCoach.clientCount === 1 ? 'client' : 'clients'}
                    </Tag>
                  ) : selectedInvite ? (
                    <Tag kind="none">{sentText(selectedInvite)}</Tag>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className={btn2} disabled title="Messages are coming soon">
                  <MessageCircle aria-hidden="true" className="size-[1.0625rem]" />
                  Message
                </Button>
                {selectedCoach ? (
                  <Button variant="action" className={btn} onClick={() => setAssigning(true)}>
                    <Plus aria-hidden="true" className="size-[1.0625rem]" strokeWidth={2.4} />
                    Assign client
                  </Button>
                ) : null}
                {selectedCoach && selectedCoach.role === 'coach' ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-10 rounded-xl"
                        aria-label={`More actions for ${coachName(selectedCoach)}`}
                      >
                        <svg
                          width="17"
                          height="17"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <circle cx="5" cy="12" r="1.6" />
                          <circle cx="12" cy="12" r="1.6" />
                          <circle cx="19" cy="12" r="1.6" />
                        </svg>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setHandingOver(selectedCoach)}>
                        Make head coach (hands over the gym)
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeactivating(selectedCoach)}>
                        Deactivate coach
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            </div>

            {selectedCoach ? (
              <>
                <MetricCards training={overview.data?.coaches[selectedCoach.userId]?.training ?? null} nutrition={overview.data?.coaches[selectedCoach.userId]?.nutrition ?? null} />
                <ClientsTable key={selectedCoach.userId} coach={selectedCoach} onMove={setMoving} />
              </>
            ) : selectedInvite ? (
              <div className="flex flex-col items-start gap-2 rounded-[1.125rem] border-[1.5px] border-dashed border-border p-[1.375rem]">
                <b className="text-base">
                  {selectedInvite.status === 'expired'
                    ? `The invitation to ${firstName(selectedInvite.invitedName ?? selectedInvite.email)} expired`
                    : `Waiting for ${firstName(selectedInvite.invitedName ?? selectedInvite.email)} to join`}
                </b>
                <p className="text-[0.8125rem] text-muted-foreground">
                  {sentText(selectedInvite)} to {selectedInvite.email}. Clients you assign will show here once{' '}
                  {firstName(selectedInvite.invitedName ?? selectedInvite.email)} sets a password.
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button variant="action" className={btn} onClick={() => void doResend(selectedInvite)}>
                    Resend invite
                  </Button>
                  <Button variant="outline" className={btn2} onClick={() => setCancelling(selectedInvite)}>
                    Cancel invite
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}

      <AddCoachDialog open={adding} onOpenChange={setAdding} />
      {selectedCoach ? <AssignClientDialog key={selectedCoach.userId} coach={selectedCoach} coaches={people} open={assigning} onClose={() => setAssigning(false)} /> : null}
      {selectedCoach ? (
        <MoveClientDialog
          client={moving}
          from={selectedCoach}
          coaches={people}
          onClose={() => setMoving(null)}
        />
      ) : null}
      <DeactivateCoachDialog
        coach={deactivating}
        coaches={people}
        onClose={() => {
          if (deactivating && selected === deactivating.userId) onSelect(undefined)
          setDeactivating(null)
        }}
      />
      <MakeHeadDialog coach={handingOver} onClose={() => setHandingOver(null)} />

      <Dialog open={resent !== null} onOpenChange={(o) => !o && setResent(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invitation renewed</DialogTitle>
            <DialogDescription>
              A new link is ready, valid for 7 days. The old one no longer works.
            </DialogDescription>
          </DialogHeader>
          {resent ? <InviteLinkNotice result={resent} /> : null}
          <DialogFooter>
            <Button onClick={() => setResent(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelling !== null} onOpenChange={(o) => !o && setCancelling(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this invitation?</DialogTitle>
            <DialogDescription>
              {cancelling?.invitedName ?? cancelling?.email} will no longer be able to join with the link they
              were sent.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelling(null)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={() => void confirmCancel()}>
              Cancel invite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
