import { useQueries } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import { useApi } from '@/features/auth/auth-context'
import type { CalendarActivity, CalendarTraining, ClientCalendar } from '@/lib/api'
import { addDays, dayDiff, dayIn, mondayOf, type Day } from './calendar-weeks'

// The calendar loads a few weeks at a time (CLAUDE.md rule 5): the centre is this week with two weeks either
// side, and every further load adds two weeks at one end. Each chunk is its own query, so a chunk is fetched
// once and kept. Query key per CLAUDE.md: ['calendar', clientId, from, to].

const DEFAULT_ZONE = 'Asia/Kolkata'
export const WEEKS_AROUND = 2
const CHUNK_WEEKS = 2
const MAX_CHUNKS = 26 // a year either side

export type Side = 'idle' | 'loading' | 'error'

export type CalendarWindow = {
  status: 'pending' | 'error' | 'ready'
  today: Day | null
  firstMonday: Day
  weekCount: number
  activities: CalendarActivity[]
  trainings: CalendarTraining[]
  older: Side
  newer: Side
  loadOlder: () => void
  loadNewer: () => void
  /** Makes sure the week starting on this Monday is loaded. False when it is beyond a year from this week. */
  reach: (monday: Day) => boolean
  retry: () => void
}

/** One client's calendar for a range of days (at most 120). */
function useRanges(clientId: string, ranges: { from: Day; to: Day }[]) {
  const api = useApi()
  return useQueries({
    queries: ranges.map((r) => ({
      queryKey: ['calendar', clientId, r.from, r.to] as const,
      queryFn: () =>
        api.get<ClientCalendar>(`/v1/coach/clients/${clientId}/calendar/overview?from=${r.from}&to=${r.to}`),
    })),
  })
}

export function useCalendarWindow(clientId: string): CalendarWindow {
  // The weeks are laid out around this week as the gym's clock reads it. The server's own "today" (in the
  // client's time zone) only marks which day is today; a minute either side of midnight the two can differ by
  // a day, and the window of five weeks still holds it.
  const [anchor] = useState(() => mondayOf(dayIn(new Date(), DEFAULT_ZONE)))
  const [olderCount, setOlderCount] = useState(0)
  const [newerCount, setNewerCount] = useState(0)

  const centerFrom = addDays(anchor, -7 * WEEKS_AROUND)
  const centerTo = addDays(anchor, 7 * (WEEKS_AROUND + 1) - 1)
  const olderFrom = (i: number) => addDays(centerFrom, -7 * CHUNK_WEEKS * (i + 1))
  const newerFrom = (i: number) => addDays(centerTo, 1 + 7 * CHUNK_WEEKS * i)

  const ranges = [
    { from: centerFrom, to: centerTo },
    ...Array.from({ length: olderCount }, (_, i) => ({
      from: olderFrom(i),
      to: addDays(olderFrom(i), 7 * CHUNK_WEEKS - 1),
    })),
    ...Array.from({ length: newerCount }, (_, i) => ({
      from: newerFrom(i),
      to: addDays(newerFrom(i), 7 * CHUNK_WEEKS - 1),
    })),
  ]
  const results = useRanges(clientId, ranges)
  const center = results[0]
  const olderResults = results.slice(1, 1 + olderCount)
  const newerResults = results.slice(1 + olderCount)

  const serverToday = center?.data?.today

  // Only weeks whose chunks arrived, in an unbroken run from the centre, are shown.
  let olderLoaded = 0
  while (olderLoaded < olderCount && olderResults[olderLoaded]?.isSuccess) olderLoaded++
  let newerLoaded = 0
  while (newerLoaded < newerCount && newerResults[newerLoaded]?.isSuccess) newerLoaded++
  const side = (loaded: number, count: number, list: typeof results): Side =>
    loaded >= count ? 'idle' : list[loaded]?.isError ? 'error' : 'loading'
  const older = side(olderLoaded, olderCount, olderResults)
  const newer = side(newerLoaded, newerCount, newerResults)

  // results are new objects on every render; this text changes only when some chunk's data does
  const dataVersion = results.map((r) => r.dataUpdatedAt).join()
  const { activities, trainings } = useMemo(() => {
    const seen = new Set<string>()
    const merged: CalendarActivity[] = []
    const programs = new Map<string, CalendarTraining>()
    const shown = [results[0], ...olderResults.slice(0, olderLoaded), ...newerResults.slice(0, newerLoaded)]
    for (const r of shown) {
      for (const a of r?.data?.activities ?? []) {
        if (!seen.has(a.id)) {
          seen.add(a.id)
          merged.push(a)
        }
      }
      for (const t of r?.data?.trainings ?? []) programs.set(t.id, t)
    }
    return { activities: merged, trainings: [...programs.values()] }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataVersion stands for the results
  }, [dataVersion, olderLoaded, newerLoaded])

  const loadOlder = useCallback(() => setOlderCount((n) => (n < MAX_CHUNKS ? n + 1 : n)), [])
  const loadNewer = useCallback(() => setNewerCount((n) => (n < MAX_CHUNKS ? n + 1 : n)), [])
  const reach = useCallback(
    (monday: Day) => {
      const weeks = Math.round(dayDiff(monday, anchor) / 7)
      if (
        weeks < -(WEEKS_AROUND + MAX_CHUNKS * CHUNK_WEEKS) ||
        weeks > WEEKS_AROUND + MAX_CHUNKS * CHUNK_WEEKS
      )
        return false
      const needOlder = Math.ceil(Math.max(0, -weeks - WEEKS_AROUND) / CHUNK_WEEKS)
      const needNewer = Math.ceil(Math.max(0, weeks - WEEKS_AROUND) / CHUNK_WEEKS)
      setOlderCount((n) => Math.max(n, needOlder))
      setNewerCount((n) => Math.max(n, needNewer))
      return true
    },
    [anchor],
  )
  const retry = () => {
    for (const r of results) if (r.isError) void r.refetch()
  }

  const status = center?.isPending ? 'pending' : center?.isError ? 'error' : 'ready'
  return {
    status,
    today: serverToday ?? null,
    firstMonday: addDays(anchor, -7 * (WEEKS_AROUND + CHUNK_WEEKS * olderLoaded)),
    weekCount: 2 * WEEKS_AROUND + 1 + CHUNK_WEEKS * (olderLoaded + newerLoaded),
    activities,
    trainings,
    older,
    newer,
    loadOlder,
    loadNewer,
    reach,
    retry,
  }
}
