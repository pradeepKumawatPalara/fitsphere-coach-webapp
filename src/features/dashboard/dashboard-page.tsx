import { useState } from 'react'

import { useCoaches, useSettings } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { ClientServicesDialog } from '@/features/clients/client-services-dialog'
import { toCardData } from '@/features/clients/client-mapper'
import { MoveClientDialog } from '@/features/coaches/coach-dialogs'
import type { AlertClient, TeamRole } from '@/lib/api'
import { dayIn } from './alerts'
import { ALL_COACHES, DashboardHeader } from './dashboard-header'
import { DashboardTiles } from './dashboard-tiles'
import { FirstVisitSteps } from './first-visit-steps'
import { currentWeek, rangeWords, type DateRange } from './needs'
import { useGymSettings } from './use-gym-settings'
import { NeedsAttentionCard, type RowActions } from './needs-attention-card'
import { LiveFeedCard } from './live-feed-card'
import { TodoCard } from './todo-card'
import { TouchpointsCard } from './touchpoints-card'

type Props = { team: { name: string; role: TeamRole } }

const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

/**
 * The Dashboard, laid out as design "01 · Dashboard · Needs attention as a list... | 2 · Live feed collapsed
 * headlines · LIGHT" (Main2): header, four tiles, then a wide column (Needs attention, touchpoints) beside a
 * narrow one (to-do, live feed). The structure is the same at every width from 768 px up (Dashboard owner, 2 Dec
 * 2026; spec D09.3 5.6): the two columns always sit side by side and only get narrower.
 * The "Showing" switcher (head coach only) narrows the tiles and the lists to one coach's clients (D09.2).
 */
export function DashboardPage({ team }: Props) {
  const isHead = team.role === 'head_coach'
  const settings = useSettings()
  const people = useCoaches({ enabled: isHead }).data?.coaches ?? []
  const meId = useMe().data?.user.id
  // The "Showing" switcher opens on the signed-in person's own clients (Dashboard owner, 4 Dec 2026); "All coaches"
  // is one choice away. Until the person picks, it follows who is signed in, and falls back to everyone when they
  // are not in the team list (a head coach with no coaching role of their own).
  const [picked, setCoach] = useState<string | null>(null)
  const coach = picked ?? (meId && people.some((p) => p.userId === meId) ? meId : ALL_COACHES)
  const coaches = isHead && coach !== ALL_COACHES ? [coach] : []
  const timeZone = settings.data?.timeZone ?? DEFAULT_TIME_ZONE
  // The dates every part of the page follows (CW-ADR-054). It opens on this gym week; the start and end dates in the
  // header change it, and until they are touched it follows the clock and the gym's week-start day.
  const gym = useGymSettings()
  const week = currentWeek(dayIn(new Date(), timeZone), gym.data?.weekResetDay ?? 1)
  const [pickedRange, setRange] = useState<DateRange | null>(null)
  const range = pickedRange ?? week
  const scope = { coaches, range }

  // the row menu's dialogs, reused from the Clients tab
  const [services, setServices] = useState<AlertClient | null>(null)
  const [moving, setMoving] = useState<AlertClient | null>(null)
  const from = moving ? people.find((p) => p.userId === moving.coach?.userId) : undefined
  const actions: RowActions = {
    services: setServices,
    move: isHead && people.length > 0 ? setMoving : undefined,
  }

  return (
    <div className="flex flex-col gap-[1.375rem]">
      <DashboardHeader
        isHead={isHead}
        coach={coach}
        onCoachChange={setCoach}
        range={range}
        onRangeChange={setRange}
      />
      {/* D03.3: first-visit steps, head coach only, while the team has no clients (design "01b", F). */}
      {isHead ? <FirstVisitSteps teamName={team.name} /> : null}
      <DashboardTiles coaches={coaches} range={range} when={rangeWords(range, week)} />
      {/* the narrow column is the design's 22.5rem, and never more than 36 % of the width on smaller screens.
          The two columns are always the same height: whatever the data, the last card of the shorter one grows to
          meet the other, so the bottom edges line up (Dashboard owner, 4 Dec 2026). */}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,min(22.5rem,36%))] items-stretch gap-[1.375rem]">
        <div className="flex min-w-0 flex-col gap-4 [&>section:last-child]:flex-1">
          <NeedsAttentionCard scope={scope} timeZone={timeZone} actions={actions} />
          <TouchpointsCard scope={scope} isHead={isHead} timeZone={timeZone} when={rangeWords(range, week)} />
        </div>
        <div className="flex min-w-0 flex-col gap-4 [&>section:last-child]:flex-1">
          <TodoCard timeZone={timeZone} coaches={coaches} range={range} />
          <LiveFeedCard scope={scope} timeZone={timeZone} />
        </div>
      </div>
      <ClientServicesDialog
        client={services ? toCardData(services) : null}
        onClose={() => setServices(null)}
      />
      {from && moving ? (
        <MoveClientDialog
          client={{
            userId: moving.userId,
            name: moving.name ?? 'this client',
            goal: moving.goal ?? '',
            since: '',
            training30: null,
            nutrition30: null,
          }}
          from={from}
          coaches={people}
          onClose={() => setMoving(null)}
        />
      ) : null}
    </div>
  )
}
