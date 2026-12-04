import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { useApi } from '@/features/auth/auth-context'
import { contentToInput } from '@/features/workouts/workout-draft'
import {
  ApiRequestError,
  type CalendarActivity,
  type CalendarItem,
  type ClientCalendar,
  type WorkoutPhotoLinks,
  type WorkoutResults,
} from '@/lib/api'
import type {
  CalendarActions,
  Clipboard,
  EntryChange,
  EntryInput,
  WorkoutTarget,
} from './calendar-actions-context'
import { addDays, dayDiff, dayName, type Day } from './calendar-weeks'

// The calendar writes (task D06.3) over the calendar API (routes/calendar.ts, CW-ADR-037): a new item is a draft
// the client cannot see until Publish; editing a published item saves a working copy that waits for Publish;
// move, copy and delete apply at once (delete keeps a tombstone). Server state stays in TanStack Query (CLAUDE.md
// rule 4): move and delete change the cached weeks at once (rule 9) and roll back when the server says no.
// Delete waits a few seconds before it is sent, so "Undo" is a real undo and brings back the exercises.

export const UNDO_MS = 6000
/**
 * How long a deleted item can be brought back before the server is asked to delete it. It is 6 s (UNDO_MS) for
 * everyone; it is an object only so a test can make it long enough that a slow runner cannot let it run out.
 */
export const undoWindow = { ms: UNDO_MS }
const BIG = 1_000_000 // a moved entry goes to the end of its new day until the next reload gives its real position
const MAX_IDS = 50 // the API copies at most this many items in one call

const MESSAGES: Record<string, string> = {
  WORKOUT_DONE: 'The client already finished this workout, so it cannot be changed.',
  CLIENT_ARCHIVED: 'This client is archived. Restore them first.',
  NOT_FOUND: 'That entry no longer exists.',
  NEVER_PUBLISHED: 'This entry has never been published. Delete it instead.',
  VALIDATION_FAILED: 'Some details are not valid.',
}
const failureText = (error: unknown) =>
  error instanceof ApiRequestError && MESSAGES[error.code]
    ? MESSAGES[error.code]
    : 'Something went wrong. Nothing was changed.'

type Snapshot = [QueryKey, ClientCalendar | undefined][]

const keyOf = (clientId: string) => ['calendar', clientId] as const
const snapshotOf = (qc: QueryClient, clientId: string): Snapshot =>
  qc.getQueriesData<ClientCalendar>({ queryKey: keyOf(clientId) })
const restore = (qc: QueryClient, snapshot: Snapshot) => {
  for (const [key, data] of snapshot) qc.setQueryData(key, data)
}
const refresh = (qc: QueryClient, clientId: string) => qc.invalidateQueries({ queryKey: keyOf(clientId) })
const patch = (qc: QueryClient, clientId: string, change: (c: ClientCalendar) => ClientCalendar) =>
  qc.setQueriesData<ClientCalendar>({ queryKey: keyOf(clientId) }, (old) => (old ? change(old) : old))

/** What the screen shows for a move, as the server will do it (the day first planned for is kept; moving back clears it). */
export function movedActivity(a: CalendarActivity, day: Day): CalendarActivity {
  const firstDay = a.movedFromDay ?? a.day
  return { ...a, day, position: BIG, movedFromDay: firstDay === day ? null : firstDay }
}

type ItemResponse = { item: CalendarItem }
type ItemsResponse = { items: CalendarItem[] }

const entries = (n: number) => (n === 1 ? '1 entry' : `${n} entries`)
const chunks = <T>(list: T[]): T[][] =>
  Array.from({ length: Math.ceil(list.length / MAX_IDS) }, (_, i) => list.slice(i * MAX_IDS, (i + 1) * MAX_IDS))

/** The workout the results drawer shows. It lives in the address, so the screen passes it in. */
export type ResultsControl = { id: string | null; set: (id: string | null) => void }

export function useCalendarActionsState(clientId: string, results: ResultsControl): CalendarActions {
  const api = useApi()
  const qc = useQueryClient()
  const [clipboard, setClipboard] = useState<Clipboard | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [workoutDrawer, setWorkoutDrawer] = useState<WorkoutTarget | null>(null)
  const base = `/v1/coach/clients/${clientId}/calendar`
  const apiRef = useRef(api)
  apiRef.current = api
  const setResults = useRef(results.set)
  setResults.current = results.set

  return useMemo<CalendarActions>(() => {
    const call = apiRef
    const label = (a: CalendarActivity) => a.title ?? (a.type === 'rest' ? 'Rest day' : 'Workout')

    /** Copies items to one day (toDay) or shifts them by some days (offsetDays); the copies start as drafts. */
    async function copyItems(ids: string[], target: { toDay: Day } | { offsetDays: number }): Promise<string[]> {
      const made: string[] = []
      for (const part of chunks(ids)) {
        const res = await call.current.post<ItemsResponse>(`${base}/copy`, { ids: part, ...target })
        made.push(...res.items.map((i) => i.id))
      }
      return made
    }
    const deleteAll = (ids: string[]) => Promise.all(ids.map((id) => call.current.del(`${base}/${id}`)))

    /** A toast for new entries with an Undo that deletes them again. */
    function offerUndoCopy(message: string, ids: string[]) {
      toast.success(message, {
        duration: UNDO_MS,
        action: {
          label: 'Undo',
          onClick: () => {
            void deleteAll(ids).then(
              () => refresh(qc, clientId),
              () => toast.error('We could not undo the copy.'),
            )
          },
        },
      })
    }

    async function copyEntries(ids: string[], day: Day, message: string): Promise<boolean> {
      try {
        const made = await copyItems(ids, { toDay: day })
        await refresh(qc, clientId)
        offerUndoCopy(message, made)
        return true
      } catch (error) {
        toast.error(failureText(error))
        return false
      }
    }

    async function moveEntry(a: CalendarActivity, day: Day, offerUndo: boolean): Promise<boolean> {
      if (a.day === day) return true
      const snapshot = snapshotOf(qc, clientId)
      const from = a.day
      patch(qc, clientId, (c) => ({
        ...c,
        activities: [
          ...c.activities.filter((x) => x.id !== a.id),
          ...(day >= c.from && day <= c.to ? [movedActivity(a, day)] : []),
        ],
      }))
      try {
        await call.current.post(`${base}/${a.id}/move`, { day })
        await refresh(qc, clientId)
        if (offerUndo)
          toast.success(`Moved ${label(a)} to ${dayName(day)}`, {
            duration: UNDO_MS,
            action: { label: 'Undo', onClick: () => void moveEntry(movedActivity(a, day), from, false) },
          })
        return true
      } catch (error) {
        restore(qc, snapshot)
        toast.error(failureText(error))
        return false
      }
    }

    async function bulkMoveEntries(
      items: CalendarActivity[],
      day: Day,
      offerUndo: boolean,
    ): Promise<boolean> {
      const moving = items.filter((a) => a.day !== day)
      if (moving.length === 0) return true
      const snapshot = snapshotOf(qc, clientId)
      const ids = new Set(moving.map((a) => a.id))
      patch(qc, clientId, (c) => ({
        ...c,
        activities: [
          ...c.activities.filter((x) => !ids.has(x.id)),
          ...(day >= c.from && day <= c.to ? moving.map((a) => movedActivity(a, day)) : []),
        ],
      }))
      try {
        // one after the other, so they land in the order they were ticked
        for (const a of moving) await call.current.post(`${base}/${a.id}/move`, { day })
        await refresh(qc, clientId)
        if (offerUndo)
          toast.success(`Moved ${entries(moving.length)} to ${dayName(day)}`, {
            duration: UNDO_MS,
            action: {
              label: 'Undo',
              onClick: () => {
                // each entry goes back to the day it came from
                const byDay = new Map<string, CalendarActivity[]>()
                for (const a of moving) byDay.set(a.day, [...(byDay.get(a.day) ?? []), movedActivity(a, day)])
                void Promise.all([...byDay].map(([back, list]) => bulkMoveEntries(list, back, false)))
              },
            },
          })
        return true
      } catch (error) {
        restore(qc, snapshot)
        await refresh(qc, clientId) // some of them may have moved before one failed
        toast.error(failureText(error))
        return false
      }
    }

    /** Hides the entries now and deletes them for real after the undo time unless "Undo" is pressed. */
    function removeLater(items: CalendarActivity[], message: string) {
      const snapshot = snapshotOf(qc, clientId)
      const ids = new Set(items.map((a) => a.id))
      patch(qc, clientId, (c) => ({ ...c, activities: c.activities.filter((x) => !ids.has(x.id)) }))
      const timer = setTimeout(() => {
        deleteAll([...ids]).then(
          () => refresh(qc, clientId),
          (error: unknown) => {
            restore(qc, snapshot)
            toast.error(failureText(error))
            void refresh(qc, clientId)
          },
        )
      }, undoWindow.ms)
      toast(message, {
        duration: undoWindow.ms,
        action: {
          label: 'Undo',
          onClick: () => {
            clearTimeout(timer)
            restore(qc, snapshot)
          },
        },
      })
    }

    async function publishEntries(items: CalendarActivity[]): Promise<boolean> {
      const waiting = items.filter((a) => a.state !== 'published')
      if (waiting.length === 0) {
        toast.info('Nothing to publish.')
        return true
      }
      try {
        for (const a of waiting) await call.current.post<ItemResponse>(`${base}/${a.id}/publish`, {})
        await refresh(qc, clientId)
        toast.success(
          waiting.length === 1
            ? `Published ${label(waiting[0] as CalendarActivity)}. The client can see it.`
            : `Published ${entries(waiting.length)}. The client can see them.`,
        )
        return true
      } catch (error) {
        await refresh(qc, clientId)
        toast.error(failureText(error))
        return false
      }
    }

    /** Shows one saved workout to the client; used by the "Publish" button of the save toast. */
    async function publishById(id: string, name: string) {
      try {
        await call.current.post<ItemResponse>(`${base}/${id}/publish`, {})
        await refresh(qc, clientId)
        toast.success(`Published ${name}. The client can see it.`)
      } catch (error) {
        toast.error(failureText(error))
      }
    }

    return {
      resultsId: results.id,
      openResults: (id) => setResults.current(id),
      closeResults: () => setResults.current(null),
      readItem: async (id) => (await call.current.get<ItemResponse>(`${base}/${id}`)).item,
      readResults: (id) => call.current.get<WorkoutResults>(`${base}/${id}/results`),
      readPhoto: (id, mediaId) => call.current.get<WorkoutPhotoLinks>(`${base}/${id}/photos/${mediaId}`),
      workoutDrawer,
      openWorkout: setWorkoutDrawer,
      closeWorkout: () => setWorkoutDrawer(null),
      readWorkout: async (id) => {
        const { item } = await call.current.get<ItemResponse>(`${base}/${id}`)
        if (item.content.kind !== 'workout') throw new Error('This entry is not a workout.')
        return item.content
      },
      saveWorkout: async (target, content) => {
        try {
          // The whole workout goes in one call, never row by row while the coach types (client-app contract C6).
          const { item } =
            target.kind === 'new'
              ? await call.current.post<ItemResponse>(base, { day: target.day, type: 'workout', content })
              : await call.current.put<ItemResponse>(`${base}/${target.activity.id}`, content)
          await refresh(qc, clientId)
          setWorkoutDrawer(null)
          if (item.state === 'published') toast.success(`Saved ${content.name}.`)
          else
            toast.success(
              item.state === 'changed'
                ? `Saved ${content.name}. The client sees the changes after you publish.`
                : `Saved ${content.name} as a draft. The client cannot see it yet.`,
              {
                duration: UNDO_MS,
                action: { label: 'Publish', onClick: () => void publishById(item.id, content.name) },
              },
            )
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      clipboard,
      copy: (a) => {
        setClipboard({ id: a.id, title: label(a) })
        toast.success(`Copied ${label(a)}. Use Paste on an empty day.`)
      },
      add: async (input: EntryInput) => {
        try {
          const content =
            input.type === 'rest'
              ? { coachNote: input.coachNote ?? null }
              : {
                  name: input.title || 'Workout',
                  coachNote: input.coachNote ?? null,
                  warmup: null,
                  cooldown: null,
                  weightUnit: 'kg',
                  exercises: [],
                }
          await call.current.post<ItemResponse>(base, { day: input.day, type: input.type, content })
          await refresh(qc, clientId)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      edit: async (id: string, change: EntryChange) => {
        try {
          // the API replaces a whole item, so what is not changing is read first and sent back as it is
          const { item } = await call.current.get<ItemResponse>(`${base}/${id}`)
          const coachNote = change.coachNote !== undefined ? change.coachNote : item.content.coachNote
          if (item.content.kind === 'rest') await call.current.put<ItemResponse>(`${base}/${id}`, { coachNote })
          else
            await call.current.put<ItemResponse>(`${base}/${id}`, {
              ...contentToInput(item.content),
              name: change.title ?? item.content.name,
              coachNote,
            })
          await refresh(qc, clientId)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      move: (a, day) => moveEntry(a, day, true),
      copyTo: (a, day) => copyEntries([a.id], day, `Copied ${label(a)} to ${dayName(day)}`),
      paste: (day) =>
        clipboard ? copyEntries([clipboard.id], day, `Copied ${clipboard.title} to ${dayName(day)}`) : Promise.resolve(false),
      publish: (a) => publishEntries([a]),
      discard: async (a) => {
        try {
          await call.current.post<ItemResponse>(`${base}/${a.id}/discard`, {})
          await refresh(qc, clientId)
          toast.success(`Went back to the published ${label(a)}.`)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      bulkPublish: async (items) => {
        const ok = await publishEntries(items)
        if (ok) setSelected(new Set())
        return ok
      },
      selecting,
      setSelecting: (on) => {
        setSelecting(on)
        if (!on) setSelected(new Set())
      },
      selected,
      toggle: (id) =>
        setSelected((current) => {
          const next = new Set(current)
          if (!next.delete(id)) next.add(id)
          return next
        }),
      selectMany: (ids) => {
        setSelecting(true)
        setSelected((current) => new Set([...current, ...ids]))
      },
      clearSelection: () => setSelected(new Set()),
      bulkCopy: async (items, day) => {
        const ok = await copyEntries(
          items.map((a) => a.id),
          day,
          `Copied ${entries(items.length)} to ${dayName(day)}`,
        )
        if (ok) setSelected(new Set())
        return ok
      },
      bulkMove: async (items, day) => {
        const ok = await bulkMoveEntries(items, day, true)
        if (ok) setSelected(new Set())
        return ok
      },
      bulkRemove: (items) => {
        setSelected(new Set())
        removeLater(items, `Deleted ${entries(items.length)}`)
      },
      copyDays: async (fromDay, days, toDay) => {
        // the workouts and rest days of those days that are on screen (the weeks shown are loaded)
        const last = addDays(fromDay, days - 1)
        const seen = new Map<string, CalendarActivity>()
        for (const [, data] of snapshotOf(qc, clientId))
          for (const a of data?.activities ?? [])
            if ((a.type === 'workout' || a.type === 'rest') && a.day >= fromDay && a.day <= last) seen.set(a.id, a)
        if (seen.size === 0) {
          toast.info(days === 1 ? 'That day has nothing to copy.' : 'That week has nothing to copy.')
          return true
        }
        try {
          const made = await copyItems([...seen.keys()], { offsetDays: dayDiff(toDay, fromDay) })
          await refresh(qc, clientId)
          offerUndoCopy(`Copied ${entries(made.length)} to ${dayName(toDay)}`, made)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      remove: (a) => removeLater([a], `Deleted ${label(a)}`),
    }
  }, [qc, clientId, base, clipboard, selecting, selected, workoutDrawer, results.id])
}
