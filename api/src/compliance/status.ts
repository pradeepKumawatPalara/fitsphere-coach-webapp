import type { Day } from './dates.ts'

// What the module needs to know about one calendar item. `status` is what is stored: only the client
// writes done or missed (CW-ADR-029, "Who sets the status"); the system never marks a workout missed.
export type Activity = {
  day: Day
  type: 'workout' | 'meal' | 'rest' | 'lifestyle'
  status: 'planned' | 'done' | 'missed'
  position?: number
  title?: string | null
}

/** planned = today or later, not marked yet; due = its day has ended and the client has not marked it. */
export type Effective = 'planned' | 'done' | 'missed' | 'due'

export function effectiveStatus(activity: Pick<Activity, 'day' | 'status'>, today: Day): Effective {
  if (activity.status === 'done') return 'done'
  if (activity.status === 'missed') return 'missed'
  return activity.day >= today ? 'planned' : 'due'
}
