import { Flame } from 'lucide-react'

import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'
import { ClientMenu } from './client-menu'
import { AdherenceBar, ClientPill } from './client-pill'
import type { Adherence, ClientActions, ClientCardData } from './client-types'

// List view from board "02 · Clients | 2": one row per client. Same data and actions as the cards; a
// table that is too wide scrolls inside its card instead of changing layout. An invited client has no
// calendar yet, so its name is plain text, and "Next" shows when the invitation ends.

const COLS = 'grid-cols-[minmax(200px,1.8fr)_minmax(150px,1.3fr)_90px_90px_64px_minmax(110px,1fr)_36px]'
const head = 'text-[0.6875rem] font-extrabold tracking-[1.2px] text-muted-foreground uppercase'

function Percent({ value }: { value: Adherence | null }) {
  return (
    <div>
      <div className="mb-1 text-xs font-extrabold">{value?.percent == null ? '—' : `${value.percent}%`}</div>
      <AdherenceBar percent={value?.percent ?? null} />
    </div>
  )
}

function Identity({ client }: { client: ClientCardData }) {
  const ring = client.touchpointDone === true ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--success)]' : 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--border)]'
  return (
    <>
      <UserAvatar name={client.name} tone={client.tone} className={cn('size-10 text-[0.8125rem]', ring)} />
      <span className="min-w-0">
        <b className="block truncate text-sm font-extrabold">{client.name}</b>
        <span className="block truncate text-xs font-semibold text-muted-foreground">
          {client.coach} · {client.invitation ? client.invitation.email : client.goal}
        </span>
      </span>
    </>
  )
}

// The section is `relative`: the hidden screen-reader text inside is absolutely positioned, and without a
// positioned container it escapes the scroll area and makes the whole page scroll sideways.
export function ClientList({ clients, onOpen, actions }: { clients: ClientCardData[]; onOpen: (client: ClientCardData) => void; actions?: ClientActions | undefined }) {
  return (
    <section aria-label="Clients table" className="relative overflow-x-auto rounded-[1.375rem] border border-border bg-card">
      <div className="min-w-[55.75rem]">
        <div className={cn('grid items-center gap-3 px-4 py-3', COLS, head)}>
          <span>Client</span>
          <span>Status</span>
          <span>Training</span>
          <span>Nutrition</span>
          <span>Streak</span>
          <span>Next</span>
          <span />
        </div>
        <ul aria-label="Clients">
          {clients.map((c) => (
            <li key={c.id} className={cn('grid items-center gap-3 border-t border-border px-4 py-2.5', COLS)}>
              {c.invitation ? (
                <div className="flex min-w-0 items-center gap-2.5">
                  <Identity client={c} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(c)}
                  className="flex min-w-0 items-center gap-2.5 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {/* the button is named by what it shows (WCAG 2.5.3); this says what it does */}
                  <span className="sr-only">Open calendar of </span>
                  <Identity client={c} />
                </button>
              )}
              <span className="min-w-0">
                <ClientPill pill={c.status} dot className="h-auto px-2.5 py-1" />
              </span>
              <Percent value={c.training} />
              <Percent value={c.nutrition} />
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-muted-foreground" title="Current streak">
                <Flame aria-hidden="true" className="size-[0.8125rem] fill-primary text-primary" />
                <span className="sr-only">Streak: </span>
                {c.streak ?? '—'}
              </span>
              <span className="text-xs font-bold text-muted-foreground">{c.invitation ? c.invitation.expiryLabel : (c.nextDue?.label ?? '—')}</span>
              <ClientMenu client={c} onOpen={onOpen} actions={actions} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
