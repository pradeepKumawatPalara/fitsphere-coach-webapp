import { useState } from 'react'

import { useCoaches, useSettings } from '@/features/app/queries'
import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import { ClientServicesDialog } from '@/features/clients/client-services-dialog'
import { toCardData } from '@/features/clients/client-mapper'
import { MoveClientDialog } from '@/features/coaches/coach-dialogs'
import type { AlertClient, TeamRole } from '@/lib/api'
import { ALL_COACHES, DashboardHeader } from './dashboard-header'
import { DashboardTiles } from './dashboard-tiles'
import { FirstVisitSteps } from './first-visit-steps'
import { NeedsAttentionCard, type RowActions } from './needs-attention-card'
import { TouchpointsCard } from './touchpoints-card'
import { LiveFeedCard, TodoCard } from './upcoming-cards'

type Props = { team: { name: string; role: TeamRole } }

const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

/**
 * The Dashboard, laid out as design "01 · Dashboard · Needs attention as a list... | 2 · Live feed collapsed
 * headlines · LIGHT" (Main2): header, four tiles, then a wide column (Needs attention, touchpoints) beside a
 * narrow one (to-do, live feed). The columns wrap the way the design's own flex layout does.
 * The "Showing" switcher (head coach only) narrows the tiles and the lists to one coach's clients (D09.2).
 */
export function DashboardPage({ team }: Props) {
  const isHead = team.role === 'head_coach'
  const settings = useSettings()
  const people = useCoaches({ enabled: isHead }).data?.coaches ?? []
  const [coach, setCoach] = useState(ALL_COACHES)
  const [search, setSearch] = useState('')
  const q = useDebouncedValue(search).trim()
  const coaches = isHead && coach !== ALL_COACHES ? [coach] : []
  const scope = { search: q, coaches }
  const timeZone = settings.data?.timeZone ?? DEFAULT_TIME_ZONE

  // the row menu's dialogs, reused from the Clients tab
  const [services, setServices] = useState<AlertClient | null>(null)
  const [moving, setMoving] = useState<AlertClient | null>(null)
  const from = moving ? people.find((p) => p.userId === moving.coach?.userId) : undefined
  const actions: RowActions = { services: setServices, move: isHead && people.length > 0 ? setMoving : undefined }

  return (
    <div className="flex flex-col gap-[1.375rem]">
      <DashboardHeader isHead={isHead} coach={coach} onCoachChange={setCoach} search={search} onSearchChange={setSearch} />
      {/* D03.3: first-visit steps, head coach only, while the team has no clients (design "01b", F). */}
      {isHead ? <FirstVisitSteps teamName={team.name} /> : null}
      <DashboardTiles coaches={coaches} people={people} />
      <div className="flex flex-wrap items-start gap-[1.375rem]">
        <div className="flex min-w-0 flex-[999_1_37.5rem] flex-col gap-4">
          <NeedsAttentionCard scope={scope} timeZone={timeZone} actions={actions} />
          <TouchpointsCard scope={scope} />
        </div>
        <div className="flex min-w-0 flex-[1_1_22.5rem] flex-col gap-4">
          <TodoCard />
          <LiveFeedCard />
        </div>
      </div>
      <ClientServicesDialog client={services ? toCardData(services) : null} onClose={() => setServices(null)} />
      {from && moving ? (
        <MoveClientDialog
          client={{ userId: moving.userId, name: moving.name ?? 'this client', goal: moving.goal ?? '', since: '' }}
          from={from}
          coaches={people}
          onClose={() => setMoving(null)}
        />
      ) : null}
    </div>
  )
}
