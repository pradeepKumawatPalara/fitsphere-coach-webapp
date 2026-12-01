import { ChevronDown, Flame } from 'lucide-react'

import { UserAvatar } from '@/components/user-avatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ClientMenu } from './client-menu'
import { AdherenceBar, ClientPill } from './client-pill'
import { InvitedCard } from './invited-card'
import type { Adherence, ClientActions, ClientCardData } from './client-types'

// Card from board "02 · Clients | 2": minimal by default (click opens the calendar), "Details" expands
// due date, diet, compliance, last check-in and tags. The green ring means this week's touchpoint is done.

function Compliance({ label, value }: { label: string; value: Adherence | null }) {
  // null: the number is not calculated yet (D04.1), so say so instead of showing 0
  const text = value === null ? 'not available yet' : value.percent === null ? (value.empty ?? 'not coached') : `${value.percent}%`
  return (
    <div>
      <div className="mb-[0.3125rem] flex justify-between text-xs font-extrabold">
        {label} · {text}
        <span className="font-bold text-muted-foreground">7d · 90d: {value?.recent ?? '—'}</span>
      </div>
      <AdherenceBar percent={value?.percent ?? null} />
    </div>
  )
}

export function ClientCard({ client, open, onToggle, onOpen, actions }: { client: ClientCardData; open: boolean; onToggle: () => void; onOpen: (client: ClientCardData) => void; actions?: ClientActions | undefined }) {
  if (client.invitation) return <InvitedCard client={client} invitation={client.invitation} actions={actions} />
  const panelId = `client-details-${client.id}`
  const ring = client.touchpointDone === true ? 'shadow-[0_0_0_3px_var(--card),0_0_0_5px_var(--success)]' : 'shadow-[0_0_0_3px_var(--card),0_0_0_5px_var(--border)]'
  return (
    <article className={cn('flex min-w-0 flex-col gap-2.5 rounded-[1.375rem] bg-card p-4', open ? 'border-[1.5px] border-primary' : 'border border-border')}>
      <button type="button" onClick={() => onOpen(client)} className="flex flex-col gap-2.5 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        {/* the button is named by what it shows (WCAG 2.5.3); this says what it does */}
        <span className="sr-only">Open calendar of </span>
        <span className="flex items-center gap-3">
          <UserAvatar
            name={client.name}
            tone={client.tone}
            className={cn('size-12 text-[0.9375rem]', ring)}
          />
          <span className="min-w-0 flex-1">
            <b className="block truncate text-base font-extrabold">{client.name}</b>
            <span className="block truncate text-xs font-semibold text-muted-foreground">
              {client.coach} · {client.goal}
            </span>
          </span>
        </span>
        <ClientPill pill={client.status} dot className="self-start" />
      </button>
      <p className="sr-only">{client.touchpointDone === null ? 'Touchpoint not available yet' : client.touchpointDone ? 'Touchpoint done this week' : 'No touchpoint yet this week'}</p>

      <div className="flex items-center gap-1.5 border-t border-border pt-2">
        <span className="inline-flex items-center gap-[0.1875rem] text-xs font-extrabold text-muted-foreground" title="Current streak">
          <Flame aria-hidden="true" className="size-[0.8125rem] fill-primary text-primary" />
          <span className="sr-only">Streak: </span>
          {client.streak ?? '—'}
        </span>
        <span className="flex-1" />
        <Button variant="secondary" size="sm" className="h-8 rounded-[0.625rem] bg-field px-2.5 text-xs font-extrabold text-foreground hover:bg-field/80" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
          {open ? 'Less' : 'Details'}
          <ChevronDown aria-hidden="true" className={cn('size-3.5', open && 'rotate-180')} strokeWidth={2.4} />
        </Button>
        <ClientMenu client={client} onOpen={onOpen} actions={actions} />
      </div>

      {open ? (
        <div id={panelId} className="flex flex-col gap-2.5">
          {client.nextDue || client.diet ? (
            <div className="flex flex-wrap gap-1.5">
              {client.nextDue ? <ClientPill pill={client.nextDue} /> : null}
              {client.diet ? <ClientPill pill={client.diet} /> : null}
            </div>
          ) : null}
          <Compliance label="Training" value={client.training} />
          <Compliance label="Nutrition" value={client.nutrition} />
          <p className="text-xs text-muted-foreground">{client.lastCheckIn ? `Last check-in ${client.lastCheckIn}` : 'No check-in yet'}</p>
          <div className="flex flex-wrap gap-1.5">
            {client.tags.map((t) => (
              <span key={t} className="inline-flex h-6 items-center rounded-lg bg-field px-2 text-xs font-bold">
                {t}
              </span>
            ))}
            <button type="button" disabled title="Tags are coming soon" className="h-6 rounded-lg border border-dashed border-border px-2 text-xs font-bold text-muted-foreground disabled:cursor-not-allowed">
              + Tag
            </button>
          </div>
        </div>
      ) : null}
    </article>
  )
}
