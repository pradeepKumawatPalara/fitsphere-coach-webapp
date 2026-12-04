import { addDays, shortDate } from './alerts'

// Words for "This week's to-do" (D09.3, spec section 5.1). Days are "YYYY-MM-DD" in the gym's time zone.

/** "Overdue · Wed 25 Nov", "Due today", "Due tomorrow", "Due Fri 27 Nov", or null when there is no due date. */
export function dueLine(dueDate: string | null, today: string): string | null {
  if (!dueDate) return null
  if (dueDate < today) return `Overdue · ${shortDate(dueDate)}`
  if (dueDate === today) return 'Due today'
  if (dueDate === addDays(today, 1)) return 'Due tomorrow'
  return `Due ${shortDate(dueDate)}`
}
