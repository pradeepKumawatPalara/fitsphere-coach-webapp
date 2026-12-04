import { useEffect, useId, useState, type ReactNode } from 'react'
import { Building2, CircleCheck, Clock, Maximize2, Plus, Search, UserRoundCheck, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { UserAvatar } from '@/components/user-avatar'
import { useSettings } from '@/features/app/queries'
import { dateLineFor, firstName, greetingFor } from '@/features/dashboard/greeting'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiRequestError, type AdminGym, type AdminGymDetail, type GymStatus, type Invitation } from '@/lib/api'
import { toneFor } from '@/lib/avatar-tone'
import { cn } from '@/lib/utils'
import {
  CancelInviteDialog,
  EditGymDialog,
  InviteDialog,
  InviteLinkDialog,
  OnboardGymDialog,
  PromoteCoachDialog,
  RemoveCoachDialog,
  type InviteMode,
  type LinkResult,
} from './gym-dialogs'
import { DEFAULT_GYM_FILTERS, useAdminGym, useAdminGyms, useAdminResendInvite, type GymFilters } from './gym-queries'
import { GYM_ERRORS } from './schemas'

// The FitSphere admin's only page (board "06 · Admin · Gyms", CW-ADR-052): four tiles, filter dropdowns above
// the grid, and a click on a gym folds the list into a narrow column with the gym's summary on the right, the
// same pattern as the Coaches page. The admin sees client counts only, never client names or plans.

const PAGE = 25
const btn = 'h-11 rounded-[0.875rem] px-[1.125rem] text-sm font-extrabold'
const btn2 = 'h-11 rounded-[0.875rem] px-4 text-sm font-extrabold'
const st = 'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-extrabold whitespace-nowrap'
const ov = 'text-[0.6875rem] font-extrabold tracking-[1.2px] text-muted-foreground uppercase'

const STATUS_LABEL: Record<GymStatus, string> = { active: 'Active', pending: 'Invite pending', expired: 'Invite expired', none: 'No head coach' }
const STATUS_STYLE: Record<GymStatus, string> = {
  active: 'bg-success-soft text-success',
  pending: 'bg-accent text-accent-text',
  expired: 'bg-danger-soft text-danger-text',
  none: 'bg-field text-muted-foreground',
}

function StatusTag({ status }: { status: GymStatus }) {
  return (
    <span className={cn(st, STATUS_STYLE[status])}>
      <i aria-hidden="true" className="block size-[0.4375rem] rounded-full bg-current" />
      {STATUS_LABEL[status]}
    </span>
  )
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—')
const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
const sentText = (iso: string) => (daysAgo(iso) === 0 ? 'sent today' : `sent ${daysAgo(iso)} ${daysAgo(iso) === 1 ? 'day' : 'days'} ago`)
const place = (g: { area: string | null; city: string | null }) => [g.area, g.city].filter(Boolean).join(', ')

function headLine(g: AdminGym): { name: string; line: string; muted: boolean } {
  if (g.headCoach) return { name: g.headCoach.name ?? g.headCoach.email, line: g.headCoach.email, muted: false }
  if (g.invite) {
    const what = g.status === 'expired' ? 'Invite expired' : `Invited · ${sentText(g.invite.sentAt)}`
    return { name: g.invite.name ?? g.invite.email, line: `${what} · ${g.invite.email}`, muted: true }
  }
  return { name: 'No head coach', line: 'Invite a head coach or promote a coach', muted: true }
}

function Tile({ tone, dot, icon: Icon, label, value, note }: { tone: string; dot: string; icon: LucideIcon; label: string; value: ReactNode; note: string }) {
  return (
    <div className={cn('flex min-h-28 flex-col gap-1.5 rounded-[1.375rem] px-[1.125rem] py-4', tone)}>
      <div className="flex items-center justify-between text-[0.8125rem] font-extrabold">
        {label}
        <span className={cn('flex size-[1.875rem] items-center justify-center rounded-full text-white', dot)}>
          <Icon aria-hidden="true" className="size-[0.9375rem]" strokeWidth={2.4} />
        </span>
      </div>
      <p className="mt-auto text-4xl leading-[38px] font-extrabold tracking-tight tabular-nums">{value}</p>
      <p className="text-xs font-bold text-muted-foreground">{note}</p>
    </div>
  )
}

/** What a row menu or a summary button asked for. Some need the gym's details, so the summary carries them out. */
export type GymAction =
  | { kind: 'invite-coach' | 'invite-head' | 'replace-head' | 'promote' | 'remove' | 'edit'; gymId: string }
  | { kind: 'resend' | 'cancel'; gymId: string; invitation: Pick<Invitation, 'id' | 'email' | 'invitedName' | 'role'> }

function menuFor(g: AdminGym): Array<{ label: string; action: GymAction; danger?: boolean }> {
  const id = g.id
  const invite = g.invite ? { id: g.invite.id, email: g.invite.email, invitedName: g.invite.name, role: 'head_coach' } : null
  const inviteActions = invite
    ? [
        { label: 'Resend invite (new link)', action: { kind: 'resend', gymId: id, invitation: invite } as GymAction },
        { label: 'Cancel invite', action: { kind: 'cancel', gymId: id, invitation: invite } as GymAction, danger: true },
      ]
    : []
  const common = [
    { label: 'Invite coach', action: { kind: 'invite-coach', gymId: id } as GymAction },
    { label: 'Edit gym details', action: { kind: 'edit', gymId: id } as GymAction },
  ]
  if (g.status === 'active') {
    return [
      { label: 'Promote a coach to head coach', action: { kind: 'promote', gymId: id } },
      ...(invite ? inviteActions : [{ label: 'Replace head coach (invite new)', action: { kind: 'replace-head', gymId: id } as GymAction }]),
      { label: 'Remove a coach from gym', action: { kind: 'remove', gymId: id }, danger: true },
      ...common,
    ]
  }
  if (g.status === 'none') {
    return [
      { label: 'Invite head coach', action: { kind: 'invite-head', gymId: id } },
      { label: 'Promote a coach to head coach', action: { kind: 'promote', gymId: id } },
      ...common,
    ]
  }
  return [...inviteActions, ...common]
}

const COLS = 'grid-cols-[minmax(11rem,1.35fr)_minmax(13rem,1.6fr)_minmax(8.5rem,1fr)_5rem_5rem_7rem_3.25rem]'

function GymTable({ gyms, onOpen, onAction }: { gyms: AdminGym[]; onOpen: (id: string) => void; onAction: (a: GymAction) => void }) {
  return (
    <section aria-label="Gyms table" className="overflow-hidden rounded-[1.375rem] border border-border bg-card">
      {/* relative: the screen-reader-only header text stays inside this scroll box instead of widening the page */}
      <div className="relative overflow-x-auto">
        <div role="table" aria-label="Gyms" className="min-w-[56.25rem]">
          <div role="row" className={cn('grid items-center gap-3 border-b border-border px-[1.125rem] py-3', COLS, ov)}>
            <span role="columnheader">Gym</span>
            <span role="columnheader">Head coach</span>
            <span role="columnheader">Status</span>
            <span role="columnheader" className="text-right">
              Coaches
            </span>
            <span role="columnheader" className="text-right">
              Clients
            </span>
            <span role="columnheader">Onboarded</span>
            <span role="columnheader">
              <span className="sr-only">Actions</span>
            </span>
          </div>
          {gyms.map((g) => {
            const head = headLine(g)
            return (
              <div role="row" key={g.id} className={cn('grid items-center gap-3 border-b border-border px-[1.125rem] py-3 text-sm font-semibold last:border-b-0', COLS)}>
                <span role="cell" className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpen(g.id)}
                    aria-label={`${g.name}, open summary`}
                    className="block max-w-full truncate text-left font-extrabold hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {g.name}
                  </button>
                  <span className="block truncate text-xs font-semibold text-muted-foreground">{place(g) || '—'}</span>
                </span>
                <span role="cell" className="min-w-0">
                  <b className={cn('block truncate', head.muted && 'font-bold text-muted-foreground')}>{head.name}</b>
                  <span className="block truncate text-xs text-muted-foreground">{head.line}</span>
                  {g.headCoach && g.invite ? <span className="block truncate text-xs font-bold text-accent-text">Replacement invited: {g.invite.name ?? g.invite.email}</span> : null}
                </span>
                <span role="cell">
                  <StatusTag status={g.status} />
                </span>
                <span role="cell" className="text-right tabular-nums">
                  {g.coaches}
                </span>
                <span role="cell" className="text-right tabular-nums">
                  {g.clients}
                </span>
                <span role="cell">{day(g.createdAt)}</span>
                <span role="cell" className="flex justify-end">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-9 rounded-[0.625rem]" aria-label={`Actions for ${g.name}`}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="5" cy="12" r="2" />
                          <circle cx="12" cy="12" r="2" />
                          <circle cx="19" cy="12" r="2" />
                        </svg>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                      <DropdownMenuItem onSelect={() => onOpen(g.id)}>View summary</DropdownMenuItem>
                      {menuFor(g).map((m) => (
                        <DropdownMenuItem key={m.label} variant={m.danger ? 'destructive' : 'default'} onSelect={() => onAction(m.action)}>
                          {m.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function Dropdown({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[0.6875rem] font-extrabold tracking-[1px] text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 min-w-[10.625rem] rounded-[0.875rem] border border-border bg-card px-3 text-sm font-bold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        {children}
      </select>
    </div>
  )
}

function FilterBar({ filters, counts, onChange }: { filters: GymFilters; counts: Record<string, number> | undefined; onChange: (next: GymFilters) => void }) {
  // The search box answers at once; the list follows a moment after typing stops.
  const [q, setQ] = useState(filters.q)
  // Clear filters (or the address) can change the search from outside: the box follows it.
  const [outside, setOutside] = useState(filters.q)
  if (outside !== filters.q) {
    setOutside(filters.q)
    setQ(filters.q)
  }
  useEffect(() => {
    if (q === filters.q) return
    const timer = setTimeout(() => onChange({ ...filters, q }), 300)
    return () => clearTimeout(timer)
  }, [q, filters, onChange])
  const n = (k: string) => (counts ? ` (${counts[k] ?? 0})` : '')
  const clean = filters.q === '' && filters.status === 'all' && filters.since === 'any' && filters.sort === 'new'
  return (
    <div role="search" aria-label="Filter gyms" className="flex flex-wrap items-end gap-2.5">
      <label className="flex h-11 max-w-[23.75rem] min-w-[16rem] flex-1 items-center gap-2.5 rounded-[0.875rem] border border-border bg-card px-3.5 text-muted-foreground focus-within:ring-3 focus-within:ring-ring/50">
        <Search aria-hidden="true" className="size-[1.125rem]" />
        <span className="sr-only">Search gyms</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search gym, city, head coach name or email"
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-foreground outline-none"
        />
      </label>
      <Dropdown label="STATUS" value={filters.status} onChange={(v) => onChange({ ...filters, status: v as GymFilters['status'] })}>
        <option value="all">All statuses{n('all')}</option>
        <option value="active">Active{n('active')}</option>
        <option value="pending">Invite pending{n('pending')}</option>
        <option value="expired">Invite expired{n('expired')}</option>
        <option value="none">No head coach{n('none')}</option>
      </Dropdown>
      <Dropdown label="ONBOARDED" value={filters.since} onChange={(v) => onChange({ ...filters, since: v as GymFilters['since'] })}>
        <option value="any">Any time</option>
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
      </Dropdown>
      <Dropdown label="SORT BY" value={filters.sort} onChange={(v) => onChange({ ...filters, sort: v as GymFilters['sort'] })}>
        <option value="new">Newest first</option>
        <option value="name">Gym name A–Z</option>
        <option value="clients">Most clients</option>
      </Dropdown>
      <Button variant="ghost" className="h-11 px-2 text-[0.8125rem] font-extrabold text-accent-text" disabled={clean} onClick={() => onChange(DEFAULT_GYM_FILTERS)}>
        Clear filters
      </Button>
    </div>
  )
}

function FoldedList({ gyms, selected, onSelect, onBack }: { gyms: AdminGym[]; selected: string; onSelect: (id: string) => void; onBack: () => void }) {
  return (
    <div className="relative min-h-[24rem] min-w-0">
      <nav aria-label="Gyms" className="absolute inset-0 flex flex-col overflow-hidden rounded-[1.375rem] border border-border bg-card">
        <div className="flex min-h-10 flex-none items-center gap-2 border-b border-border py-1 pr-2.5 pl-5">
          <span className={cn(ov, 'flex-1')}>Gym</span>
          <button
            type="button"
            aria-label="Back to full gym list"
            title="Back to full list"
            onClick={onBack}
            className="flex size-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Maximize2 aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.2} />
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {gyms.map((g) => {
            const on = g.id === selected
            const head = headLine(g)
            return (
              <li key={g.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => onSelect(g.id)}
                  aria-current={on ? 'true' : 'false'}
                  className={cn(
                    'flex w-full min-w-0 items-center gap-2.5 px-3.5 py-3 text-left hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                    on && 'bg-accent shadow-[inset_4px_0_0_var(--primary)] hover:bg-accent',
                  )}
                >
                  <UserAvatar name={g.name} tone={toneFor(g.id)} className={cn('size-9 rounded-xl text-xs', on && 'ring-2 ring-primary ring-offset-2 ring-offset-card')} />
                  <span className="min-w-0 flex-1">
                    <b className={cn('block truncate text-sm font-extrabold', on && 'text-accent-foreground')} title={g.name}>
                      {g.name}
                    </b>
                    <span className={cn('block truncate text-xs font-semibold', on ? 'text-accent-foreground' : 'text-muted-foreground')}>
                      {STATUS_LABEL[g.status]} · {head.name}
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

function Fact({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-2xl bg-field px-3.5 py-3">
      <b className="block text-[1.375rem] font-extrabold tracking-tight tabular-nums">{value}</b>
      <span className="text-xs font-bold text-muted-foreground">{label}</span>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0 rounded-[0.875rem] border border-border px-3 py-2.5">
      <dt className="text-[0.6875rem] font-extrabold tracking-[1px] text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm font-bold [overflow-wrap:anywhere]">{value || 'Not added'}</dd>
    </div>
  )
}

/** The right side of the split: one gym's details, head coach, and coaches with client counts. */
function GymSummary({ detail, onAction }: { detail: AdminGymDetail; onAction: (a: GymAction) => void }) {
  const { gym, coaches, invitations } = detail
  const head = gym.headCoach
  const headInvite = invitations.find((i) => i.role === 'head_coach')
  const coachInvites = invitations.filter((i) => i.role === 'coach')
  const others = coaches.filter((c) => c.role !== 'head_coach')
  const under = head ? (head.name ?? head.email) : 'this gym'
  const address = [gym.addressLine, gym.area, gym.city, [gym.state, gym.pinCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const id = gym.id

  return (
    <section aria-label={`${gym.name} summary`} className="flex min-w-0 flex-col gap-[1.125rem] rounded-[1.375rem] border border-border bg-card p-6">
      <div className="flex flex-wrap items-start gap-3.5">
        <UserAvatar name={gym.name} tone="orange" className="size-14 rounded-[1.125rem] text-lg" />
        <div className="min-w-[13.75rem] flex-1">
          <h2 className="mb-1.5 text-[1.625rem] font-extrabold tracking-tight">{gym.name}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <StatusTag status={gym.status} />
            <span className="text-xs font-bold text-muted-foreground">
              {place(gym) ? `${place(gym)} · ` : ''}Onboarded {day(gym.createdAt)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className={btn2} onClick={() => onAction({ kind: 'edit', gymId: id })}>
            Edit gym details
          </Button>
          <Button variant="outline" className={btn2} disabled={others.length === 0} title={others.length === 0 ? 'No coaches to promote yet' : undefined} onClick={() => onAction({ kind: 'promote', gymId: id })}>
            Promote a coach
          </Button>
          <Button variant="action" className={btn} onClick={() => onAction({ kind: 'invite-coach', gymId: id })}>
            <Plus aria-hidden="true" className="size-[1.0625rem]" strokeWidth={2.4} />
            Invite coach
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-11 rounded-[0.875rem]" aria-label={`More actions for ${gym.name}`}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="5" cy="12" r="1.6" />
                  <circle cx="12" cy="12" r="1.6" />
                  <circle cx="19" cy="12" r="1.6" />
                </svg>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {headInvite ? null : head ? (
                <DropdownMenuItem onSelect={() => onAction({ kind: 'replace-head', gymId: id })}>Replace head coach (invite new)</DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onAction({ kind: 'invite-head', gymId: id })}>Invite head coach</DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" disabled={others.length === 0} onSelect={() => onAction({ kind: 'remove', gymId: id })}>
                Remove a coach from gym
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <Fact value={gym.coaches} label="coaches incl. head coach" />
        <Fact value={gym.clients} label="active clients (count only)" />
        <Fact value={gym.openInvites} label="open invites" />
      </div>

      <h3 className={ov}>Gym details</h3>
      <dl className="grid grid-cols-3 gap-2.5">
        <Detail label="Address" value={address} />
        <Detail label="Gym phone" value={gym.phone} />
        <Detail label="Gym email" value={gym.email} />
        <Detail label="Time zone" value={gym.timezone === 'Asia/Kolkata' ? 'Asia/Kolkata (IST)' : gym.timezone} />
        <Detail label="GSTIN" value={gym.gstin} />
      </dl>

      <h3 className={ov}>Head coach</h3>
      {head ? (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-[1.125rem] border-[1.5px] border-primary bg-accent p-3.5">
            <UserAvatar name={head.name ?? head.email} tone="plain" className="size-11 text-sm" />
            <div className="min-w-0 flex-1">
              <b className="block text-[0.9375rem]">{head.name ?? head.email}</b>
              <span className="text-xs font-semibold text-muted-foreground">
                {[head.email, head.phone, head.since ? `head coach since ${day(head.since)}` : null].filter(Boolean).join(' · ')}
              </span>
            </div>
            <div className="text-right font-extrabold tabular-nums">
              {head.clients}
              <small className="block text-[0.6875rem] font-bold text-muted-foreground">{head.clients === 1 ? 'client' : 'clients'}</small>
            </div>
            {headInvite ? null : (
              <Button variant="outline" className="h-[2.375rem] rounded-xl text-[0.8125rem] font-extrabold" onClick={() => onAction({ kind: 'replace-head', gymId: id })}>
                Replace head coach
              </Button>
            )}
          </div>
          {headInvite ? (
            <div className="flex flex-wrap items-center gap-2 rounded-[0.875rem] bg-accent p-3 text-[0.8125rem] font-bold text-accent-text">
              <p className="min-w-0 flex-1">
                Replacement invited: {headInvite.invitedName ?? headInvite.email} ({headInvite.status === 'expired' ? 'invite expired' : sentText(headInvite.sentAt)}). {head.name ?? head.email} stays head coach until it is accepted, then becomes a
                coach and keeps their clients.
              </p>
              <Button size="sm" variant="outline" onClick={() => onAction({ kind: 'resend', gymId: id, invitation: headInvite })}>
                Resend
              </Button>
              <Button size="sm" variant="outline" onClick={() => onAction({ kind: 'cancel', gymId: id, invitation: headInvite })}>
                Cancel
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-[1.125rem] border-[1.5px] border-dashed border-primary bg-accent p-3.5">
          <div className="min-w-0 flex-1">
            <b className="block text-[0.9375rem]">
              {headInvite ? `${headInvite.invitedName ?? headInvite.email} · ${headInvite.status === 'expired' ? 'invite expired' : 'invite pending'}` : 'No head coach yet'}
            </b>
            <span className="text-xs font-semibold text-muted-foreground">
              {headInvite
                ? `${headInvite.status === 'expired' ? `Expired ${day(headInvite.expiresAt)}` : `Invited · ${sentText(headInvite.sentAt)}`} · ${headInvite.email}`
                : others.length > 0
                  ? 'Invite one, or promote one of the gym’s coaches.'
                  : 'Invite one, or promote a coach once the gym has coaches.'}
            </span>
          </div>
          {headInvite ? (
            <>
              <Button variant="outline" className="h-[2.375rem] rounded-xl text-[0.8125rem] font-extrabold" onClick={() => onAction({ kind: 'resend', gymId: id, invitation: headInvite })}>
                {headInvite.status === 'expired' ? 'Resend invite' : 'New link'}
              </Button>
              <Button variant="outline" className="h-[2.375rem] rounded-xl text-[0.8125rem] font-extrabold" onClick={() => onAction({ kind: 'cancel', gymId: id, invitation: headInvite })}>
                Cancel invite
              </Button>
            </>
          ) : (
            <Button variant="outline" className="h-[2.375rem] rounded-xl text-[0.8125rem] font-extrabold" onClick={() => onAction({ kind: 'invite-head', gymId: id })}>
              Invite head coach
            </Button>
          )}
        </div>
      )}

      <div className="flex items-baseline justify-between gap-2.5">
        <h3 className={ov}>Coaches under {under}</h3>
        <span className="text-xs font-bold text-muted-foreground">Clients per coach (count only)</span>
      </div>
      {coaches.length === 0 && coachInvites.length === 0 ? (
        <div className="rounded-[1.125rem] border border-border p-5 text-center">
          <b className="text-sm">No coaches yet</b>
          <p className="text-[0.8125rem] text-muted-foreground">The head coach invites coaches after joining. You can invite one now too.</p>
        </div>
      ) : (
        <ul aria-label={`Coaches at ${gym.name}`} className="overflow-hidden rounded-[1.125rem] border border-border">
          {coaches.map((c) => (
            <li key={c.userId} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto_4.75rem] items-center gap-3 border-b border-border px-3.5 py-2.5 last:border-b-0">
              <UserAvatar name={c.name ?? c.email} tone={c.role === 'head_coach' ? 'orange' : toneFor(c.userId)} className="size-9 text-xs" />
              <span className="min-w-0">
                <b className="block truncate text-sm">{c.name ?? c.email}</b>
                <span className="block truncate text-xs font-semibold text-muted-foreground">{c.email}</span>
              </span>
              <span className={cn('rounded-lg px-2 py-0.5 text-[0.6875rem] font-extrabold whitespace-nowrap', c.role === 'head_coach' ? 'bg-action text-action-foreground' : 'bg-field text-muted-foreground')}>
                {c.role === 'head_coach' ? 'Head coach' : 'Coach'}
              </span>
              <span className="text-right font-extrabold tabular-nums">
                {c.clients}
                <small className="block text-[0.6875rem] font-bold text-muted-foreground">{c.clients === 1 ? 'client' : 'clients'}</small>
              </span>
            </li>
          ))}
          {coachInvites.map((i) => (
            <li key={i.id} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-border px-3.5 py-2.5 last:border-b-0">
              <UserAvatar name={i.invitedName ?? i.email} tone="plain" className="size-9 text-xs" />
              <span className="min-w-0">
                <b className="block truncate text-sm">{i.invitedName ?? i.email}</b>
                <span className="block truncate text-xs font-semibold text-muted-foreground">
                  {i.email} · {i.status === 'expired' ? 'invite expired' : `invite ${sentText(i.sentAt)}`}
                </span>
              </span>
              <span className={cn('rounded-lg px-2 py-0.5 text-[0.6875rem] font-extrabold', i.status === 'expired' ? 'bg-danger-soft text-danger-text' : 'bg-accent text-accent-text')}>
                {i.status === 'expired' ? 'Expired' : 'Invited'}
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8 rounded-lg" aria-label={`Invitation actions for ${i.invitedName ?? i.email}`}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="5" cy="12" r="2" />
                      <circle cx="12" cy="12" r="2" />
                      <circle cx="19" cy="12" r="2" />
                    </svg>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => onAction({ kind: 'resend', gymId: id, invitation: i })}>Resend invite (new link)</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => onAction({ kind: 'cancel', gymId: id, invitation: i })}>
                    Cancel invite
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">The expand button at the top of the gym list goes back to the full table. Admins see client counts only, never client names or plans.</p>
    </section>
  )
}

function SummarySkeleton() {
  return (
    <section aria-label="Loading gym summary" className="flex flex-col gap-4 rounded-[1.375rem] border border-border bg-card p-6">
      <span role="status" className="sr-only">
        Loading the gym summary
      </span>
      <div className="flex items-center gap-3.5">
        <Skeleton className="size-14 rounded-[1.125rem]" />
        <Skeleton className="h-8 w-64" />
      </div>
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
    </section>
  )
}

export function GymsPage({
  filters,
  selected,
  onFilters,
  onSelect,
}: {
  filters: GymFilters
  selected: string | undefined
  onFilters: (next: GymFilters) => void
  onSelect: (gymId: string | undefined) => void
}) {
  // The admin shell already loads the settings; this reads the same cached answer for the greeting's name and time zone.
  const settings = useSettings()
  const [limit, setLimit] = useState(PAGE)
  const list = useAdminGyms(filters, limit)
  // The tiles always count every gym, whatever the filters.
  const totals = useAdminGyms(DEFAULT_GYM_FILTERS, 1)
  const [onboarding, setOnboarding] = useState(false)
  // The menu or button the admin chose. Promote, remove, edit and invite need the gym's detail, so it is loaded first.
  const [action, setAction] = useState<GymAction | null>(null)
  const [link, setLink] = useState<LinkResult | null>(null)
  // A row menu action on a gym whose summary is not open yet opens it first, then runs here once the detail is in.
  const actionGym = action?.gymId ?? selected
  const detail = useAdminGym(actionGym)
  const selectedDetail = useAdminGym(selected)
  const resend = useAdminResendInvite()

  // A new search or filter starts again from the first page.
  const filterKey = `${filters.q}|${filters.status}|${filters.since}|${filters.sort}`
  const [limitKey, setLimitKey] = useState(filterKey)
  if (limitKey !== filterKey) {
    setLimitKey(filterKey)
    setLimit(PAGE)
  }

  const counts = totals.data?.counts
  const waiting = counts ? counts.pending + counts.expired + counts.none : 0

  async function doResend(gymId: string, gymName: string, invitation: Pick<Invitation, 'id' | 'email' | 'invitedName' | 'role'>) {
    try {
      const result = await resend.mutateAsync({ gymId, invitationId: invitation.id })
      const name = invitation.invitedName ?? invitation.email
      if (result.inviteLink) {
        setLink({
          title: `New link for ${name}`,
          name,
          email: invitation.email,
          link: result.inviteLink,
          note: `The old link no longer works. ${invitation.role === 'head_coach' ? `${gymName} shows "Invite pending" until ${firstName(name) ?? name} accepts.` : ''}`.trim(),
        })
      }
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? (GYM_ERRORS[error.code] ?? 'We could not resend the invitation. Try again.') : 'We could not resend the invitation. Try again.')
    }
  }

  function run(a: GymAction) {
    if (a.kind === 'resend') {
      const name = list.data?.gyms.find((g) => g.id === a.gymId)?.name ?? selectedDetail.data?.gym.name ?? ''
      setAction(null)
      void doResend(a.gymId, name, a.invitation)
      return
    }
    setAction(a)
  }

  const gymOf = detail.data?.gym
  const inviteMode: InviteMode | null =
    action && gymOf && (action.kind === 'invite-coach' || action.kind === 'invite-head' || action.kind === 'replace-head')
      ? {
          gymId: gymOf.id,
          gymName: gymOf.name,
          role: action.kind === 'invite-coach' ? 'coach' : 'head_coach',
          replacing: action.kind === 'replace-head' ? (gymOf.headCoach?.name ?? gymOf.headCoach?.email ?? null) : null,
        }
      : null

  const split = Boolean(selected)
  const gyms = list.data?.gyms ?? []

  let body: ReactNode
  if (list.isPending) body = <LoadingState label="Loading gyms" />
  else if (list.isError)
    body = (
      <ErrorState title="We could not load gyms">
        Check your connection, then try again.
        <Button variant="outline" size="sm" className="mt-2 ml-2" onClick={() => void list.refetch()}>
          Retry
        </Button>
      </ErrorState>
    )
  else if (counts?.all === 0)
    body = (
      <EmptyState title="No gyms yet">
        Onboard your first gym and invite its head coach.
        <span className="mt-3 block">
          <Button variant="action" className={btn} onClick={() => setOnboarding(true)}>
            Onboard gym
          </Button>
        </span>
      </EmptyState>
    )
  else if (gyms.length === 0)
    body = (
      <EmptyState title="No gyms match">
        Try a different search or filter.
        <span className="mt-3 block">
          <Button variant="outline" className={btn2} onClick={() => onFilters(DEFAULT_GYM_FILTERS)}>
            Clear search and filters
          </Button>
        </span>
      </EmptyState>
    )
  else
    body = (
      <>
        <GymTable gyms={gyms} onOpen={onSelect} onAction={run} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Showing {gyms.length} of {list.data.total}. Click a gym to see its summary. The list folds into a narrow column on the left. Admins see client counts only, never client names or plans.
          </p>
          {gyms.length < list.data.total ? (
            <Button variant="outline" className={btn2} disabled={list.isFetching} onClick={() => setLimit((l) => l + PAGE)}>
              {list.isFetching ? 'Loading…' : 'Show more'}
            </Button>
          ) : null}
        </div>
      </>
    )

  // Same header as the coach Dashboard: date line, then greeting and the admin's first name.
  const now = new Date()
  const timeZone = settings.data?.timeZone
  const adminName = firstName(settings.data?.displayName)
  const greeting = greetingFor(now, timeZone)

  return (
    <div className={cn('flex flex-col gap-5', split && 'md:min-h-[calc(100dvh-4rem)]')}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">{dateLineFor(now, timeZone)}</p>
          <h1 className="mt-1 mb-1.5 text-4xl font-extrabold tracking-tight">{adminName ? `${greeting}, ${adminName}` : greeting}</h1>
          <p className="text-[0.9375rem] text-muted-foreground">
            {counts ? `${counts.all} ${counts.all === 1 ? 'gym' : 'gyms'} · ${counts.active} active · ${waiting} waiting for a head coach` : 'Every gym on FitSphere'}
          </p>
        </div>
        <Button variant="action" className={btn} onClick={() => setOnboarding(true)}>
          <Plus aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.4} />
          Onboard gym
        </Button>
      </div>

      <div className="grid grid-cols-4 gap-3.5">
        <Tile tone="bg-tile-purple" dot="bg-metric-checkins" icon={Building2} label="Gyms" value={counts?.all ?? '—'} note={counts ? `${counts.onboardedLast30Days} onboarded in the last 30 days` : 'Loading'} />
        <Tile tone="bg-tile-green" dot="bg-metric-touchpoints" icon={CircleCheck} label="Active gyms" value={counts?.active ?? '—'} note="have a head coach" />
        <Tile
          tone="bg-accent"
          dot="bg-accent-text"
          icon={Clock}
          label="Need a head coach"
          value={counts ? waiting : '—'}
          note={counts ? `${counts.pending} pending · ${counts.expired} expired · ${counts.none} not invited` : 'Loading'}
        />
        <Tile tone="bg-tile-blue" dot="bg-dot-blue" icon={UserRoundCheck} label="Coaches" value={counts?.coaches ?? '—'} note="head coaches and coaches, all gyms" />
      </div>

      {split && selected ? (
        <div className="grid flex-1 grid-cols-[minmax(0,2fr)_minmax(0,8fr)] items-stretch gap-4">
          <FoldedList gyms={gyms} selected={selected} onSelect={onSelect} onBack={() => onSelect(undefined)} />
          {selectedDetail.isPending ? (
            <SummarySkeleton />
          ) : selectedDetail.isError ? (
            <ErrorState title="We could not load this gym">
              {selectedDetail.error instanceof ApiRequestError && selectedDetail.error.code === 'NOT_FOUND' ? 'It may have been removed.' : 'Check your connection, then try again.'}
              <Button variant="outline" size="sm" className="mt-2 ml-2" onClick={() => void selectedDetail.refetch()}>
                Retry
              </Button>
            </ErrorState>
          ) : (
            <GymSummary detail={selectedDetail.data} onAction={run} />
          )}
        </div>
      ) : (
        <>
          <FilterBar filters={filters} counts={counts} onChange={onFilters} />
          {body}
        </>
      )}

      <OnboardGymDialog open={onboarding} onOpenChange={setOnboarding} onDone={() => undefined} />
      <InviteDialog mode={inviteMode} onClose={() => setAction(null)} onLink={setLink} />
      <EditGymDialog gym={action?.kind === 'edit' && gymOf ? gymOf : null} onClose={() => setAction(null)} />
      {gymOf ? (
        <>
          <PromoteCoachDialog gym={gymOf} coaches={detail.data?.coaches ?? []} open={action?.kind === 'promote'} onClose={() => setAction(null)} />
          <RemoveCoachDialog gym={gymOf} coaches={detail.data?.coaches ?? []} open={action?.kind === 'remove'} onClose={() => setAction(null)} />
          <CancelInviteDialog
            gym={gymOf}
            invitation={action?.kind === 'cancel' ? action.invitation : null}
            onClose={() => setAction(null)}
          />
        </>
      ) : null}
      <InviteLinkDialog result={link} onClose={() => setLink(null)} />
    </div>
  )
}
