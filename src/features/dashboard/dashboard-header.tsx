import { useState } from 'react'
import { Plus, Search } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useCoaches, useSettings } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { AddClientDialog } from '@/features/clients/add-client-dialog'
import { dateLineFor, firstName, greetingFor } from './greeting'

export const ALL_COACHES = 'all'

type Props = {
  isHead: boolean
  coach: string
  onCoachChange: (coach: string) => void
  search: string
  onSearchChange: (search: string) => void
}

/** Date, greeting, and on the right the "Showing" coach switcher (head coach), search and Invite client. */
export function DashboardHeader({ isHead, coach, onCoachChange, search, onSearchChange }: Props) {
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

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">{dateLineFor(now, timeZone)}</p>
        <h1 className="mt-1 mb-1.5 text-4xl font-extrabold tracking-tight">{name ? `${greeting}, ${name}` : greeting}</h1>
        <p className="text-[0.9375rem] text-muted-foreground">Here&apos;s who needs you and what came in since yesterday.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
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
        <label className="flex h-11 w-[15rem] max-w-full items-center gap-2.5 rounded-[0.875rem] border border-border bg-card px-3.5 text-muted-foreground focus-within:ring-3 focus-within:ring-ring/50">
          <Search aria-hidden="true" className="size-4 flex-none" />
          <input
            type="search"
            aria-label="Search clients"
            placeholder="Search clients…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
        <Button variant="action" className="h-11 gap-2 rounded-[0.875rem] px-[1.125rem] text-sm font-extrabold" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.4} />
          Invite client
        </Button>
      </div>
      {/* The Clients tab's own Add client dialog (CW-ADR-033), reused as it is. */}
      <AddClientDialog open={adding} onOpenChange={setAdding} coaches={people} isHead={isHead} meId={meId} />
    </div>
  )
}
