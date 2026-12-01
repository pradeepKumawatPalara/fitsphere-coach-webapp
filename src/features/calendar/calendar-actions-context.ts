import { createContext, useContext } from 'react'

import type { CalendarActivity } from '@/lib/api'
import type { Day } from './calendar-weeks'

// What the day cells can do to a client's calendar (task D06.3). The provider is in client-calendar.tsx and the
// logic in use-calendar-actions.ts, so a day cell only asks for an action and never knows about the API.

export type EntryInput = { day: Day; type: 'workout' | 'rest'; title?: string; coachNote?: string }
export type EntryChange = { title?: string | null; coachNote?: string | null }
export type Clipboard = { id: string; title: string }

export type CalendarActions = {
  /** Each action reports a failure with a toast and answers false, so a form can stay open. */
  add: (input: EntryInput) => Promise<boolean>
  edit: (id: string, change: EntryChange) => Promise<boolean>
  move: (activity: CalendarActivity, day: Day) => Promise<boolean>
  copyTo: (activity: CalendarActivity, day: Day) => Promise<boolean>
  /** Hides the entry at once; it is deleted for real after a few seconds unless "Undo" is pressed. */
  remove: (activity: CalendarActivity) => void
  clipboard: Clipboard | null
  /** Remembers an entry so "Paste" on an empty day can copy it there. */
  copy: (activity: CalendarActivity) => void
  paste: (day: Day) => Promise<boolean>
  /** Shows a draft (or a draft's changes) to the client. */
  publish: (activity: CalendarActivity) => Promise<boolean>
  /** Drops the unpublished changes of a published entry. */
  discard: (activity: CalendarActivity) => Promise<boolean>

  /** Select mode: the cards show a checkbox and the actions work on all that are ticked. */
  selecting: boolean
  setSelecting: (on: boolean) => void
  selected: ReadonlySet<string>
  toggle: (id: string) => void
  selectMany: (ids: string[]) => void
  clearSelection: () => void
  bulkCopy: (activities: CalendarActivity[], day: Day) => Promise<boolean>
  bulkMove: (activities: CalendarActivity[], day: Day) => Promise<boolean>
  bulkRemove: (activities: CalendarActivity[]) => void
  bulkPublish: (activities: CalendarActivity[]) => Promise<boolean>
  /** Copy one day, or the seven days that start on `fromDay`, so that the first lands on `toDay`. */
  copyDays: (fromDay: Day, days: 1 | 7, toDay: Day) => Promise<boolean>
}

export const CalendarActionsContext = createContext<CalendarActions | null>(null)

export function useCalendarActions(): CalendarActions {
  const actions = useContext(CalendarActionsContext)
  if (!actions) throw new Error('useCalendarActions needs a CalendarActionsContext provider')
  return actions
}
