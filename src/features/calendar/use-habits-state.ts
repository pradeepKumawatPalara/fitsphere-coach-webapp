import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { useApi } from '@/features/auth/auth-context'
import { ApiRequestError, type Habit, type HabitInput, type HabitsRange } from '@/lib/api'
import { blocksFor, type HabitCell } from './habit-blocks'
import type { HabitActions, HabitResultsTarget, HabitTarget } from './habits-context'
import { dayName, type Day } from './calendar-weeks'

// The habits of one client on the calendar (D08.2, CW-D-42): reads in blocks of four weeks (habit-blocks.ts), and
// the writes of the habits API (api/src/routes/habits.ts). Server state stays in TanStack Query (CLAUDE.md rule 4);
// after a write the blocks are read again, so the cards always show what the server worked out (the end day, the
// status of each day). Query key: ['habits', clientId, from, to].

const MESSAGES: Record<string, string> = {
  CLIENT_ARCHIVED: 'This client is archived. Restore them first.',
  NOT_FOUND: 'That habit no longer exists.',
  VALIDATION_FAILED: 'Some details are not valid.',
}
const failureText = (error: unknown) =>
  error instanceof ApiRequestError && MESSAGES[error.code]
    ? MESSAGES[error.code]
    : 'Something went wrong. Nothing was changed.'

const keyOf = (clientId: string) => ['habits', clientId] as const

export function useHabitsState(clientId: string, firstMonday: Day, weekCount: number): HabitActions {
  const api = useApi()
  const qc = useQueryClient()
  const [drawer, setDrawer] = useState<HabitTarget | null>(null)
  const [resultsTarget, setResultsTarget] = useState<HabitResultsTarget | null>(null)
  const base = `/v1/coach/clients/${clientId}/habits`

  const blocks = useMemo(() => blocksFor(firstMonday, weekCount), [firstMonday, weekCount])
  const results = useQueries({
    queries: blocks.map((b) => ({
      queryKey: [...keyOf(clientId), b.from, b.to] as const,
      queryFn: () => api.get<HabitsRange>(`${base}?from=${b.from}&to=${b.to}`),
    })),
  })

  // results are new objects on every render; this text changes only when some block's data does
  const dataVersion = results.map((r) => r.dataUpdatedAt).join()
  const byDay = useMemo(() => {
    const habits = new Map<string, Habit>()
    for (const r of results) for (const h of r.data?.habits ?? []) if (!habits.has(h.id)) habits.set(h.id, h)
    const order = [...habits.keys()]
    const map = new Map<Day, HabitCell[]>()
    for (const r of results) {
      for (const entry of r.data?.entries ?? []) {
        const habit = habits.get(entry.habitId)
        if (habit) map.set(entry.day, [...(map.get(entry.day) ?? []), { habit, entry }])
      }
    }
    for (const [day, cells] of map)
      map.set(
        day,
        [...cells].sort((a, b) => order.indexOf(a.habit.id) - order.indexOf(b.habit.id)),
      )
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataVersion stands for the results
  }, [dataVersion])

  const today = results.find((r) => r.data)?.data?.today ?? null
  const loaded = results.length > 0 && results.every((r) => !r.isPending)
  const loadFailed = results.some((r) => r.isError)

  return useMemo<HabitActions>(() => {
    const refresh = () => qc.invalidateQueries({ queryKey: keyOf(clientId) })
    async function run(work: () => Promise<unknown>, success: string): Promise<boolean> {
      try {
        await work()
      } catch (error) {
        toast.error(failureText(error))
        return false
      }
      toast.success(success)
      await refresh()
      return true
    }
    // an open-ended habit sends no end day; one with weeks lets the server work the end out
    const body = (input: HabitInput) => ({ ...input, endDate: null })

    return {
      clientId,
      today,
      results: resultsTarget,
      openResults: setResultsTarget,
      closeResults: () => setResultsTarget(null),
      cellsFor: (day) => byDay.get(day) ?? [],
      loaded,
      loadFailed,
      retry: () => {
        for (const r of results) if (r.isError) void r.refetch()
      },
      drawer,
      openHabit: setDrawer,
      closeHabit: () => setDrawer(null),
      save: async (target, input) => {
        const ok =
          target.kind === 'new'
            ? await run(
                () => api.post(base, body(input)),
                `${input.name} added for ${dayName(input.startDate)}`,
              )
            : await run(() => api.patch(`${base}/${target.habit.id}`, body(input)), `${input.name} saved`)
        if (ok) setDrawer(null)
        return ok
      },
      // moving or deleting a habit closes its results, which would describe days it is no longer on
      moveHabit: async (habit, day) => {
        const ok = await run(
          () => api.patch(`${base}/${habit.id}`, { startDate: day }),
          `${habit.name} now starts on ${dayName(day)}`,
        )
        if (ok) setResultsTarget((t) => (t?.habit.id === habit.id ? null : t))
        return ok
      },
      copyHabit: (habit, day) =>
        run(
          () => api.post(`${base}/${habit.id}/copy`, { startDate: day }),
          `${habit.name} copied to ${dayName(day)}`,
        ),
      removeHabit: async (habit) => {
        const ok = await run(() => api.del(`${base}/${habit.id}`), `${habit.name} deleted`)
        if (ok) setResultsTarget((t) => (t?.habit.id === habit.id ? null : t))
        return ok
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- results change on every render; byDay stands for them
  }, [api, qc, clientId, base, byDay, today, loaded, loadFailed, drawer, resultsTarget])
}
