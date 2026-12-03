import { createContext, useContext } from 'react'

import type {
  CalendarActivity,
  CalendarItem,
  WorkoutContent,
  WorkoutInput,
  WorkoutPhotoLinks,
  WorkoutResults,
} from '@/lib/api'
import type { Day } from './calendar-weeks'

// What the day cells can do to a client's calendar (task D06.3). The provider is in client-calendar.tsx and the
// logic in use-calendar-actions.ts, so a day cell only asks for an action and never knows about the API.

export type EntryInput = { day: Day; type: 'workout' | 'rest'; title?: string; coachNote?: string }
export type EntryChange = { title?: string | null; coachNote?: string | null }
export type Clipboard = { id: string; title: string }
/** What the workout drawer is for: a new workout on a day, or a workout already on the calendar. */
export type WorkoutTarget = { kind: 'new'; day: Day } | { kind: 'edit'; activity: CalendarActivity }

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

  /** The add/edit workout drawer: null while it is closed. */
  workoutDrawer: WorkoutTarget | null
  openWorkout: (target: WorkoutTarget) => void
  closeWorkout: () => void
  /** Reads a workout's exercises for the editor. Throws when it cannot be read. */
  readWorkout: (id: string) => Promise<WorkoutContent>
  /** Saves the whole workout as a draft (or as unpublished changes) and closes the drawer. Answers false after a toast. */
  saveWorkout: (target: WorkoutTarget, content: WorkoutInput) => Promise<boolean>

  /** The read-only results drawer (board 02c): the id of the workout it shows, null while it is closed. It follows the address (`?workout=`) so a link opens it. */
  resultsId: string | null
  openResults: (id: string) => void
  closeResults: () => void
  /** Reads one calendar item as the coach sees it. Throws when it cannot be read. */
  readItem: (id: string) => Promise<CalendarItem>
  /** Reads what the client logged for a workout. Throws when it cannot be read. */
  readResults: (id: string) => Promise<WorkoutResults>
  /** Asks for a short signed link to a photo the client attached to this workout. Throws when it cannot be given. */
  readPhoto: (id: string, mediaId: string) => Promise<WorkoutPhotoLinks>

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
