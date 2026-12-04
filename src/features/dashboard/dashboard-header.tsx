import { useState } from 'react'
import { Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useCoaches, useSettings } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { AddClientDialog } from '@/features/clients/add-client-dialog'
import { dateLineFor, firstName, greetingFor } from './greeting'
import { fitRange, type DateRange } from './needs'

export const ALL_COACHES = 'all'

type Props = {
  isHead: boolean
  coach: string
  onCoachChange: (coach: string) => void
  range: DateRange
  onRangeChange: (range: DateRange) => void
}

/**
 * Date and greeting on the left; in the free space to their right, the "Showing" coach switcher (head coach), the
 * start and end dates that every part of the Dashboard follows (CW-ADR-054), and Invite client. The search box now
 * lives in Needs attention (4 Dec 2026).
 */
export function DashboardHeader({ isHead, coach, onCoachChange, range, onRangeChange }: Props) {
  // The shell already loads the settings and the person; these read the same cached answers.
  const settings = useSettings()
  const me = useMe()
  const coaches = useCoaches({ enabled: isHead })
  const [adding, setAdding] = useState(false)
  const people = coaches.data?.coaches ?? []
  const meId = me.data?.user.id

  const now = new Date()
  const timeZone = settings.data?.timeZone
  const name = firstName(settings.data?.displayName)
  const greeting = greetingFor(now, timeZone)

  // The filters always sit to the right of the greeting, at every width; if they are too wide for the space they wrap
  // among themselves, still on the right, and never drop below the greeting (Dashboard owner, 4 Dec 2026).
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">
          {dateLineFor(now, timeZone)}
        </p>
        <h1 className="mt-1 mb-1.5 text-4xl font-extrabold tracking-tight">
          {name ? `${greeting}, ${name}` : greeting}
        </h1>
        <p className="text-[0.9375rem] text-muted-foreground">
          Here&apos;s who needs you and what came in since yesterday.
        </p>
      </div>
      <div className="flex max-w-[68%] flex-none flex-wrap items-center justify-end gap-2.5">
        {isHead && people.length > 0 ? (
          <label className="flex items-center gap-2 text-[0.8125rem] font-bold text-muted-foreground">
            Showing
            <select
              value={coach}
              onChange={(e) => onCoachChange(e.target.value)}
              className="h-11 rounded-[0.875rem] border border-border bg-card px-3 text-sm font-bold text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <option value={ALL_COACHES}>All coaches ({people.length})</option>
              {people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {(p.displayName ?? p.email) + (p.userId === meId ? ' (me)' : '')}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {/* One choice for the whole page: the cards, Needs attention, My Task and the Live feed follow these dates. */}
        <div
          role="group"
          aria-label="Dates"
          className="flex h-11 items-center gap-2 rounded-[0.875rem] border border-border bg-card px-3.5 text-[0.8125rem] font-bold text-muted-foreground focus-within:ring-3 focus-within:ring-ring/50"
        >
          <label className="flex items-center gap-1.5">
            From
            <input
              type="date"
              aria-label="Start date"
              value={range.from}
              max={range.to}
              onChange={(e) => onRangeChange(fitRange(range, 'from', e.target.value))}
              className="bg-transparent text-sm font-bold text-foreground outline-none"
            />
          </label>
          <label className="flex items-center gap-1.5">
            To
            <input
              type="date"
              aria-label="End date"
              value={range.to}
              min={range.from}
              onChange={(e) => onRangeChange(fitRange(range, 'to', e.target.value))}
              className="bg-transparent text-sm font-bold text-foreground outline-none"
            />
          </label>
        </div>
        <Button
          variant="action"
          className="h-11 gap-2 rounded-[0.875rem] px-[1.125rem] text-sm font-extrabold"
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.4} />
          Invite client
        </Button>
      </div>
      {/* The Clients tab's own Add client dialog (CW-ADR-033), reused as it is. */}
      <AddClientDialog open={adding} onOpenChange={setAdding} coaches={people} isHead={isHead} meId={meId} />
    </div>
  )
}
