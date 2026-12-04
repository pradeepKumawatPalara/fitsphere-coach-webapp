import { useRef, useState } from 'react'
import { Settings } from 'lucide-react'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UserAvatar } from '@/components/user-avatar'
import { useTouchpointClients } from '@/features/app/queries'
import { toneFor } from '@/lib/avatar-tone'
import { AutoLoadMore } from './auto-load-more'
import { lastContactText } from './last-contact'
import { TOUCHPOINT_PAGE_SIZE, type DashboardScope } from './needs'
import { TouchpointSettingsDialog } from './touchpoint-settings-dialog'
import { useGymSettings } from './use-gym-settings'

/**
 * "Goal: 3 a week per client", or "No weekly goal" for 0. Over other dates than this week the goal grows with the weeks they
 * span, so the line says how many that asks of each client: "Goal: 1 a week per client · 5 in these dates".
 */
const goalLine = (goal: number, required: number | undefined, weeks: boolean, when: string) =>
  goal === 0 ? 'No weekly goal' : `Goal: ${goal} a week per client${weeks && required !== undefined ? ` · ${required} ${when}` : ''}`

/**
 * "Touchpoints for this week": the clients nobody has commented on, reacted to or planned for this week. Under the
 * heading, the gym's weekly goal; the head coach changes it from the settings button (D09.3 slice S2). Each row says
 * when any coach last touched that client ("Last contact 9 days ago"), from the Clients list's `lastContactAt`.
 */
export function TouchpointsCard({ scope, isHead, timeZone, when }: { scope: DashboardScope; isHead: boolean; timeZone: string; when: string }) {
  const now = new Date()
  const list = useTouchpointClients(scope.coaches, scope.range, TOUCHPOINT_PAGE_SIZE)
  const settings = useGymSettings()
  const [editing, setEditing] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const rows = (list.data?.pages ?? []).flatMap((p) => p.clients)
  const total = list.data?.pages[0]?.total
  const required = list.data?.pages[0]?.required

  return (
    <section aria-labelledby="touchpoints-heading" className="flex flex-col rounded-[1.375rem] border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Renamed from "No touchpoint yet this week" (Dashboard owner, 3 Dec 2026): one title, with the number of
            clients still to reach; the line below says what the list means. */}
        <h2 id="touchpoints-heading" className="flex-1 text-lg font-extrabold">
          Touchpoints {when === 'this week' ? 'for this week' : when}{total ? ` · ${total}` : ''}
        </h2>
        {isHead && settings.data ? (
          <Button variant="ghost" size="icon-sm" className="rounded-xl text-muted-foreground" aria-label="Touchpoint settings" onClick={() => setEditing(true)}>
            <Settings aria-hidden="true" className="size-[1.0625rem]" />
          </Button>
        ) : null}
      </div>
      {settings.data ? <p className="mt-1 text-[0.8125rem] font-bold">{goalLine(settings.data.touchpointWeeklyGoal, required, when !== 'this week', when)}</p> : null}
      <p className="mt-1 mb-1.5 text-[0.8125rem] text-muted-foreground">
        {rows.length > 0 ? `These clients still need a touchpoint ${when}. ` : ''}A comment, a reaction or a change to their calendar counts.
      </p>
      {settings.data ? <TouchpointSettingsDialog open={editing} settings={settings.data} onClose={() => setEditing(false)} /> : null}

      {list.isPending ? (
        <LoadingState label="Loading clients without a touchpoint" />
      ) : list.isError ? (
        <div className="space-y-3">
          <ErrorState title="We could not load these clients">Check your connection, then try again.</ErrorState>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Retry
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="py-2 text-sm font-bold">Every client has had a touchpoint {when}.</p>
      ) : (
        // with clients: about five rows tall on every screen, scrolling inside and loading more at the bottom (5.6)
        <div ref={scroller} className="min-h-0 max-h-[17.5rem] flex-1 overflow-y-auto pr-1">
        <ul aria-label={`Clients without a touchpoint ${when}`}>
          {/* Each row as the design (Main2): avatar, name, "Last contact N days ago", Message. No "Open calendar"
              and no "N of M this week" (Dashboard owner, 3 Dec 2026). */}
          {rows.map((client) => {
            const name = client.name ?? 'Unnamed client'
            return (
              <li key={client.userId} className="flex items-center gap-2.5 border-t border-border py-2 first:border-t-0">
                <UserAvatar name={name} tone={toneFor(client.userId)} className="size-[2.125rem] text-xs" />
                <b className="min-w-0 flex-1 truncate text-sm">{name}</b>
                <span className="text-xs text-muted-foreground">{lastContactText(client.lastContactAt, now, timeZone)}</span>
                <MessageSoonButton name={name} />
              </li>
            )
          })}
        </ul>
        <AutoLoadMore
          rootRef={scroller}
          hasMore={list.hasNextPage}
          loading={list.isFetchingNextPage}
          onMore={() => void list.fetchNextPage()}
          label="Loading more clients"
        />
        </div>
      )}
    </section>
  )
}

/**
 * The design's "Message" button. Chat is not in the MVP, so it is a placeholder: it does nothing and says
 * "Coming soon" on hover and keyboard focus. aria-disabled, not disabled, so it can still be focused for its tip.
 */
function MessageSoonButton({ name }: { name: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          aria-disabled="true"
          aria-label={`Message ${name}: coming soon`}
          className="h-[2.125rem] cursor-default rounded-xl px-3 text-xs font-extrabold"
          onClick={(e) => e.preventDefault()}
        >
          Message
        </Button>
      </TooltipTrigger>
      <TooltipContent>Messaging is coming soon</TooltipContent>
    </Tooltip>
  )
}
