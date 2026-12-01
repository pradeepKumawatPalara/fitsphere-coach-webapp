import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { useApi } from '@/features/auth/auth-context'
import { ApiRequestError, type CalendarActivity, type ClientCalendar } from '@/lib/api'
import type { CalendarActions, Clipboard, EntryChange, EntryInput } from './calendar-actions-context'
import { dayName, type Day } from './calendar-weeks'

// The calendar writes (task D06.3) over the entries API (task D05.4). Server state stays in TanStack Query
// (CLAUDE.md rule 4): move and delete change the cached weeks at once (rule 9) and roll back when the server
// says no. Delete waits a few seconds before it is sent, so "Undo" is a real undo and brings back the exercises.

export const UNDO_MS = 6000
const BIG = 1_000_000 // a moved entry goes to the end of its new day until the next reload gives its real position

const MESSAGES: Record<string, string> = {
  ENTRY_LOCKED: 'The client already finished this workout, so it cannot be changed.',
  CLIENT_ARCHIVED: 'This client is archived. Restore them first.',
  NOT_FOUND: 'That entry no longer exists.',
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

type EntryResponse = { entry: { id: string } }
type BulkResponse = { count: number; ids: string[] }

const entries = (n: number) => (n === 1 ? '1 entry' : `${n} entries`)

export function useCalendarActionsState(clientId: string): CalendarActions {
  const api = useApi()
  const qc = useQueryClient()
  const [clipboard, setClipboard] = useState<Clipboard | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const base = `/v1/coach/clients/${clientId}/calendar/entries`
  const apiRef = useRef(api)
  apiRef.current = api

  return useMemo<CalendarActions>(() => {
    const call = apiRef
    const label = (a: CalendarActivity) => a.title ?? (a.type === 'rest' ? 'Rest day' : 'Workout')

    async function createCopy(id: string, day: Day, title: string): Promise<boolean> {
      try {
        const made = await call.current.post<EntryResponse>(`${base}/${id}/copy`, { day })
        await refresh(qc, clientId)
        toast.success(`Copied ${title} to ${dayName(day)}`, {
          duration: UNDO_MS,
          action: {
            label: 'Undo',
            onClick: () => {
              void call.current.del(`${base}/${made.entry.id}`).then(
                () => refresh(qc, clientId),
                () => toast.error('We could not undo the copy.'),
              )
            },
          },
        })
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

    const bulk = (payload: { action: 'move' | 'copy' | 'delete'; ids: string[]; day?: Day }) =>
      call.current.post<BulkResponse>(`${base}/bulk`, payload)

    /** A toast for new entries with an Undo that deletes them again. */
    function offerUndoCopy(message: string, ids: string[]) {
      toast.success(message, {
        duration: UNDO_MS,
        action: {
          label: 'Undo',
          onClick: () => {
            void bulk({ action: 'delete', ids }).then(
              () => refresh(qc, clientId),
              () => toast.error('We could not undo the copy.'),
            )
          },
        },
      })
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
        await bulk({ action: 'move', ids: [...ids], day })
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
        toast.error(failureText(error))
        return false
      }
    }

    return {
      clipboard,
      copy: (a) => {
        setClipboard({ id: a.id, title: label(a) })
        toast.success(`Copied ${label(a)}. Use Paste on an empty day.`)
      },
      add: async (input: EntryInput) => {
        try {
          await call.current.post<EntryResponse>(base, input)
          await refresh(qc, clientId)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      edit: async (id: string, change: EntryChange) => {
        try {
          await call.current.patch<EntryResponse>(`${base}/${id}`, change)
          await refresh(qc, clientId)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      move: (a, day) => moveEntry(a, day, true),
      copyTo: (a, day) => createCopy(a.id, day, label(a)),
      paste: (day) => (clipboard ? createCopy(clipboard.id, day, clipboard.title) : Promise.resolve(false)),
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
        try {
          const made = await bulk({ action: 'copy', ids: items.map((a) => a.id), day })
          await refresh(qc, clientId)
          setSelected(new Set())
          offerUndoCopy(`Copied ${entries(made.count)} to ${dayName(day)}`, made.ids)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      bulkMove: async (items, day) => {
        const ok = await bulkMoveEntries(items, day, true)
        if (ok) setSelected(new Set())
        return ok
      },
      bulkRemove: (items) => {
        const snapshot = snapshotOf(qc, clientId)
        const ids = new Set(items.map((a) => a.id))
        patch(qc, clientId, (c) => ({ ...c, activities: c.activities.filter((x) => !ids.has(x.id)) }))
        setSelected(new Set())
        const timer = setTimeout(() => {
          bulk({ action: 'delete', ids: [...ids] }).then(
            () => refresh(qc, clientId),
            (error: unknown) => {
              restore(qc, snapshot)
              toast.error(failureText(error))
              void refresh(qc, clientId)
            },
          )
        }, UNDO_MS)
        toast(`Deleted ${entries(items.length)}`, {
          duration: UNDO_MS,
          action: {
            label: 'Undo',
            onClick: () => {
              clearTimeout(timer)
              restore(qc, snapshot)
            },
          },
        })
      },
      copyDays: async (fromDay, days, toDay) => {
        try {
          const made = await call.current.post<BulkResponse>(`${base}/copy-days`, { fromDay, days, toDay })
          await refresh(qc, clientId)
          if (made.count === 0)
            toast.info(days === 1 ? 'That day has nothing to copy.' : 'That week has nothing to copy.')
          else offerUndoCopy(`Copied ${entries(made.count)} to ${dayName(toDay)}`, made.ids)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
      remove: (a) => {
        const snapshot = snapshotOf(qc, clientId)
        patch(qc, clientId, (c) => ({ ...c, activities: c.activities.filter((x) => x.id !== a.id) }))
        const timer = setTimeout(() => {
          call.current.del(base + `/${a.id}`).then(
            () => refresh(qc, clientId),
            (error: unknown) => {
              restore(qc, snapshot)
              toast.error(failureText(error))
              void refresh(qc, clientId)
            },
          )
        }, UNDO_MS)
        toast(`Deleted ${label(a)}`, {
          duration: UNDO_MS,
          action: {
            label: 'Undo',
            onClick: () => {
              clearTimeout(timer)
              restore(qc, snapshot)
            },
          },
        })
      },
    }
  }, [qc, clientId, base, clipboard, selecting, selected])
}
