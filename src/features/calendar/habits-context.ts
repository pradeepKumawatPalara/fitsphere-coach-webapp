import { createContext, useContext } from 'react'

import type { Habit, HabitInput } from '@/lib/api'
import type { HabitCell } from './habit-blocks'
import type { Day } from './calendar-weeks'

// What the day cells can do with a client's habits (D08.2, CW-D-42). The provider is in client-calendar.tsx and the
// logic in use-habits-state.ts, so a day cell only asks for an action and never knows about the API. This is a second
// context beside the calendar actions on purpose: habits have their own API and their own queries.

/** What the habit drawer is for: a new habit that starts on a day, or a habit already on the calendar. */
export type HabitTarget = { kind: 'new'; day: Day } | { kind: 'edit'; habit: Habit }

/** The habit whose results are open, and the day it was opened from. */
export type HabitResultsTarget = { habit: Habit; day: Day }

export type HabitActions = {
  clientId: string
  /** The client's own today, as the habits API reads it; null until the first read has finished. */
  today: Day | null
  /** The habits scheduled on a day, with how that day stands. */
  cellsFor: (day: Day) => HabitCell[]
  /** True once the first read has finished (so the screen is not told "no habits" while they are still coming). */
  loaded: boolean
  loadFailed: boolean
  retry: () => void

  /** The results drawer of one habit: null while it is closed. */
  results: HabitResultsTarget | null
  openResults: (target: HabitResultsTarget) => void
  closeResults: () => void

  /** The assign/edit drawer: null while it is closed. */
  drawer: HabitTarget | null
  openHabit: (target: HabitTarget) => void
  closeHabit: () => void
  /** Each action tells a failure in a toast and answers false, so a form or dialog can stay open. */
  save: (target: HabitTarget, input: HabitInput) => Promise<boolean>
  /** Moves the whole habit so that it starts on this day (its length stays). */
  moveHabit: (habit: Habit, day: Day) => Promise<boolean>
  copyHabit: (habit: Habit, day: Day) => Promise<boolean>
  /** Deletes the habit and the values logged for it. */
  removeHabit: (habit: Habit) => Promise<boolean>
}

export const HabitsContext = createContext<HabitActions | null>(null)

export function useHabits(): HabitActions {
  const habits = useContext(HabitsContext)
  if (!habits) throw new Error('useHabits needs a HabitsContext provider')
  return habits
}
