import type { FeedMeal, FeedWorkout } from '@/lib/api'
import { dayIn, shortDate } from './alerts'

// Words for the Live feed (D09.3 slice S3, spec 5.3). Times are shown in the gym's time zone.

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** "Just now", "5 minutes ago", "4 hours ago", "Yesterday", then "Mon 30 Nov". */
export function feedTime(at: string, now: Date, timeZone: string): string {
  const then = new Date(at)
  const ago = now.getTime() - then.getTime()
  const today = dayIn(now, timeZone)
  const day = dayIn(then, timeZone)
  if (ago < MINUTE) return 'Just now'
  if (day === today && ago < HOUR) {
    const m = Math.floor(ago / MINUTE)
    return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`
  }
  if (day === today) {
    const h = Math.floor(ago / HOUR)
    return `${h} ${h === 1 ? 'hour' : 'hours'} ago`
  }
  const yesterday = dayIn(new Date(now.getTime() - 24 * HOUR), timeZone)
  return day === yesterday ? 'Yesterday' : shortDate(day)
}

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const fmt = (n: number) => number.format(n)

/** "Meera Iyer logged lunch". */
export function mealHeadline(meal: FeedMeal): string {
  const name = meal.client.name ?? 'A client'
  const what = meal.mealType ? meal.mealType.replace(/_/g, ' ').toLowerCase() : 'a meal'
  return `${name} logged ${what}`
}

/** "Paneer tikka bowl (300 g), Roti · 640 kcal · 38 g protein", leaving out what is not known. */
export function mealSummary(meal: FeedMeal): string {
  const foods = meal.foods
    .map((f) => (f.grams === null ? f.name : `${f.name} (${fmt(f.grams)} g)`))
    .join(', ')
  const parts = [
    foods,
    meal.kcal === null ? '' : `${fmt(meal.kcal)} kcal`,
    meal.proteinG === null ? '' : `${fmt(meal.proteinG)} g protein`,
  ]
  return parts.filter(Boolean).join(' · ') || 'No details logged'
}

/** "Rohan Sharma finished Push day". */
export function workoutHeadline(workout: FeedWorkout): string {
  return `${workout.client.name ?? 'A client'} finished ${workout.title ?? 'a workout'}`
}

/** "48 min", "1 h 5 min", or null when the timer was not used. */
export function duration(seconds: number | null): string | null {
  if (seconds === null) return null
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const m = minutes % 60
  return `${Math.floor(minutes / 60)} h${m ? ` ${m} min` : ''}`
}
