import type { ProgramCard, ProgramLevel } from '@/lib/api'

// Words shown for a program on the cards and the program page (board "04 · Programs").

export const LEVEL_LABEL: Record<ProgramLevel, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  all: 'All levels',
}

/** The big line on a card: "8 WK" for a Standard program, "DAILY" for a Live one. */
export function lengthLabel(p: Pick<ProgramCard, 'type' | 'weeks'>): string {
  if (p.type === 'live') return 'DAILY'
  return `${p.weeks ?? 1} WK`
}

/** The small line under it: "4 days a week", "3–4 days a week", "Calendar dates" or "No workouts yet". */
export function rhythmLabel(p: Pick<ProgramCard, 'type' | 'daysPerWeek'>): string {
  if (p.type === 'live') return 'Calendar dates'
  if (!p.daysPerWeek) return 'No workouts yet'
  const { min, max } = p.daysPerWeek
  if (max === 7 && min === 7) return 'Every day'
  return min === max ? `${max} days a week` : `${min}–${max} days a week`
}

/** "8 weeks · 4 days a week", for the program page header. */
export function summaryLabel(p: Pick<ProgramCard, 'type' | 'weeks' | 'daysPerWeek'>): string {
  if (p.type === 'live') return 'Daily · calendar dates'
  const weeks = p.weeks ?? 1
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} · ${rhythmLabel(p)}`
}

export function activeLabel(n: number): string {
  return n === 0 ? 'No one yet' : `${n} active`
}

// The card tops take one of the board's pale tints (orange, blue, green, pink, cyan), picked from the id so a card
// keeps its colour. A Live program is always purple, as on board "04 · Programs".
const TINTS = ['bg-accent', 'bg-tile-blue', 'bg-tile-green', 'bg-av-pink', 'bg-av-cyan'] as const
export function tintFor(p: Pick<ProgramCard, 'id' | 'type'>): (typeof TINTS)[number] | 'bg-tile-purple' {
  if (p.type === 'live') return 'bg-tile-purple'
  let sum = 0
  for (const ch of p.id) sum = (sum + ch.charCodeAt(0)) % 997
  return TINTS[sum % TINTS.length] ?? 'bg-accent'
}

/** What the past and upcoming selects in Program settings offer. null = all. */
export const PAST_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: 'All' },
  { value: 30, label: 'Last 30 days' },
  { value: 14, label: 'Last 14 days' },
  { value: 7, label: 'Last 7 days' },
  { value: 0, label: 'None' },
]
export const UPCOMING_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: 'All' },
  { value: 7, label: 'This week only' },
  { value: 14, label: 'Next 14 days' },
  { value: 30, label: 'Next 30 days' },
]
