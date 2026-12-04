import { Link } from '@tanstack/react-router'
import { ChevronLeft, Flame, MessageCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { EmptyState, ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { UserAvatar } from '@/components/user-avatar'
import { useSettings } from '@/features/app/queries'
import { dayIn } from '@/features/calendar/calendar-weeks'
import { ProgramStartDialog } from '@/features/calendar/program-start-dialog'
import { ApiRequestError } from '@/lib/api'
import { ClientPill } from './client-pill'
import { SHOWN_CLIENT_TABS } from './client-page-tabs'
import { useClient } from './client-queries'
import { toCardData } from './client-mapper'

// The client page (task D05.2, board "ClientCalendar2"): a black header with who the client is and how they are
// doing, the section tabs, and the section itself below. Only what the API knows is shown (CW-ADR-035): there is
// a Message button that does nothing yet (chat is not in the MVP) and no phone, birth date or health detail.

const since = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

const tabClass = 'mb-[-1px] border-b-[3px] px-3.5 py-2.5 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'

export function ClientPage({ clientId, children }: { clientId: string; children: ReactNode }) {
  const query = useClient(clientId)
  const settings = useSettings()
  const [assigning, setAssigning] = useState(false)

  if (query.isPending) {
    return (
      <div role="status" aria-live="polite" className="space-y-4">
        <span className="sr-only">Loading client</span>
        <Skeleton className="h-36 rounded-3xl" />
        <Skeleton className="h-10 rounded-xl" />
      </div>
    )
  }

  if (query.isError) {
    const missing = query.error instanceof ApiRequestError && query.error.status === 404
    return (
      <div className="space-y-4">
        <BackLink />
        {missing ? (
          <EmptyState title="We could not find this client">They may belong to another coach, or may have been removed.</EmptyState>
        ) : (
          <ErrorState title="We could not load this client">
            <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </ErrorState>
        )}
      </div>
    )
  }

  const row = query.data.client
  const card = toCardData(row)
  const streak = row.compliance?.streak

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Client" className="flex flex-wrap items-center gap-[1.125rem] rounded-3xl border-[1.5px] border-client-panel-line bg-client-panel px-[1.375rem] py-5 text-brand-panel-foreground">
        <div className="w-full">
          <BackLink onPanel />
        </div>
        <UserAvatar name={card.name} tone={card.tone} className="size-16 text-xl" />
        <div className="min-w-[13.75rem] flex-1">
          <h1 className="text-[1.75rem] font-extrabold tracking-tight">{card.name}</h1>
          <p className="mt-0.5 text-[0.8125rem] font-semibold text-brand-panel-muted">
            {card.coach} · {card.goal} · client since {since(row.startedAt)}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {streak ? (
              <span className="inline-flex min-h-[1.625rem] items-center gap-1.5 rounded-full bg-brand-panel-row px-2.5 text-xs font-bold">
                <Flame aria-hidden="true" className="size-3.5 text-brand-panel-accent" />
                Streak {streak.current} · best {streak.best}
              </span>
            ) : null}
            <ClientPill pill={card.status} />
            {card.tags.map((tag) => (
              <span key={tag} className="inline-flex min-h-[1.625rem] items-center rounded-full border border-brand-panel-accent px-2.5 text-xs font-bold text-brand-panel-accent">
                {tag}
              </span>
            ))}
          </div>
        </div>
        {/* Board "ClientCalendar2": Message is only a button for now (chat is not in the MVP, CW-D-19); it says so. */}
        <Button
          className="h-10 rounded-xl bg-brand-panel-accent px-4 font-extrabold text-brand-panel hover:bg-brand-panel-accent/90"
          onClick={() => toast('Messages are coming soon.')}
        >
          <MessageCircle aria-hidden="true" /> Message
        </Button>
        {/* Board "ClientCalendar2": the header's Assign program opens the same dialog as Program in a day's add menu,
            starting today (in the gym's time zone). */}
        <Button
          variant="outline"
          className="h-10 rounded-xl border-[1.5px] border-brand-panel-muted bg-transparent px-4 font-extrabold text-brand-panel-foreground hover:bg-brand-panel-row hover:text-brand-panel-foreground"
          onClick={() => setAssigning(true)}
        >
          Assign program
        </Button>
      </section>
      {assigning ? (
        <ProgramStartDialog
          clientId={clientId}
          day={dayIn(new Date(), settings.data?.timeZone ?? 'Asia/Kolkata')}
          onClose={() => setAssigning(false)}
        />
      ) : null}

      <nav aria-label="Client sections" className="flex flex-wrap gap-1 border-b border-border">
        {SHOWN_CLIENT_TABS.map((tab) =>
          tab.slug === 'calendar' ? (
            <Link
              key={tab.slug}
              to="/clients/$clientId/calendar"
              params={{ clientId }}
              className={tabClass}
              activeProps={{ 'aria-current': 'page', className: 'border-primary font-extrabold text-foreground' }}
              inactiveProps={{ className: 'border-transparent font-bold text-muted-foreground' }}
            >
              {tab.label}
            </Link>
          ) : tab.slug === 'profile' ? (
            <Link
              key={tab.slug}
              to="/clients/$clientId/profile"
              params={{ clientId }}
              className={tabClass}
              activeProps={{ 'aria-current': 'page', className: 'border-primary font-extrabold text-foreground' }}
              inactiveProps={{ className: 'border-transparent font-bold text-muted-foreground' }}
            >
              {tab.label}
            </Link>
          ) : tab.slug === 'notes' ? (
            <Link
              key={tab.slug}
              to="/clients/$clientId/notes"
              params={{ clientId }}
              className={tabClass}
              activeProps={{ 'aria-current': 'page', className: 'border-primary font-extrabold text-foreground' }}
              inactiveProps={{ className: 'border-transparent font-bold text-muted-foreground' }}
            >
              {tab.label}
            </Link>
          ) : (
            <Link
              key={tab.slug}
              to="/clients/$clientId/$tab"
              params={{ clientId, tab: tab.slug }}
              className={tabClass}
              activeProps={{ 'aria-current': 'page', className: 'border-primary font-extrabold text-foreground' }}
              inactiveProps={{ className: 'border-transparent font-bold text-muted-foreground' }}
            >
              {tab.label}
            </Link>
          ),
        )}
      </nav>

      {children}
    </div>
  )
}

function BackLink({ onPanel = false }: { onPanel?: boolean }) {
  return (
    <Link to="/clients" className={onPanel ? 'inline-flex items-center gap-1 text-[0.8125rem] font-bold text-brand-panel-accent hover:underline' : 'inline-flex items-center gap-1 text-sm font-bold text-accent-text hover:underline'}>
      <ChevronLeft aria-hidden="true" className="size-4" strokeWidth={2.4} />
      All clients
    </Link>
  )
}
