import { http, HttpResponse } from 'msw'

import type {
  CalendarActivity,
  CalendarItem,
  ClientCalendar,
  Habit,
  HabitEntry,
  HabitsRange,
  Plan,
} from '@/lib/api'
import { CLIENT_ID } from '@/test/client-fixtures'
import { API } from '@/test/render-app'
import { server } from '@/test/server'

// The calendar screens read two endpoints (features/calendar/calendar-data.ts): the calendar API of CW-ADR-037 for
// workouts and rest days, and the overview for the rest. These helpers serve both from one merged sample.

export const ITEMS_URL = `${API}/v1/coach/clients/${CLIENT_ID}/calendar`
export const OVERVIEW_URL = `${ITEMS_URL}/overview`
export const HABITS_URL = `${API}/v1/coach/clients/${CLIENT_ID}/habits`
export const PLANS_URL = `${API}/v1/coach/clients/${CLIENT_ID}/plans`

/** A plan of the client (D08.1): 23 Nov to 20 Dec 2026, four weeks, current on the sample's today (27 Nov). */
export const plan = (over: Partial<Plan> & { id: string }): Plan => ({
  startDate: '2026-11-23',
  endDate: '2026-12-20',
  lengthValue: 4,
  lengthUnit: 'weeks',
  days: 28,
  priorities: ['Single-arm push', 'Slow tempo on squats'],
  dailyNotes: { mon: 'Tempo squats 3-1-1', fri: 'Walk 8,000 steps' },
  status: 'current',
  ...over,
})

/** Serves the plans API from a sample (all the client's plans, as the API does). */
export function servePlans(plans: Plan[] = [], today = '2026-11-27') {
  server.use(
    http.get(PLANS_URL, () => HttpResponse.json({ today, timeZone: 'Asia/Kolkata', plans })),
  )
}

export const habit = (over: Partial<Habit> & { id: string }): Habit => ({
  name: 'Water',
  icon: null,
  note: null,
  targetValue: 3,
  unit: 'litres',
  tolerance: 0.5,
  metMin: 2.5,
  metMax: 3.5,
  startDate: '2026-11-23',
  endDate: '2026-12-20',
  reminderTime: '20:00',
  repeatRule: 'daily',
  repeatWeeks: 4,
  ...over,
})

/** Serves the habits API from a sample: every habit and entry whose day falls in the range that is asked for. */
export function serveHabits(
  sample: { habits: Habit[]; entries: HabitEntry[] } = { habits: [], entries: [] },
) {
  const asked: string[] = []
  server.use(
    http.get(HABITS_URL, ({ request }) => {
      const url = new URL(request.url)
      const from = url.searchParams.get('from') ?? ''
      const to = url.searchParams.get('to') ?? ''
      asked.push(url.search)
      const entries = sample.entries.filter((e) => e.day >= from && e.day <= to)
      const ids = new Set(entries.map((e) => e.habitId))
      const body: HabitsRange = {
        from,
        to,
        today: '2026-11-27',
        timeZone: 'Asia/Kolkata',
        habits: sample.habits.filter((h) => ids.has(h.id)),
        entries,
      }
      return HttpResponse.json(body)
    }),
  )
  return asked
}

export const activity = (
  over: Partial<CalendarActivity> & { id: string; day: string },
): CalendarActivity => ({
  type: 'workout',
  position: 0,
  title: null,
  status: 'planned',
  state: 'published',
  movedFromDay: null,
  coachNote: null,
  trainingId: null,
  commentCount: 0,
  exercises: [],
  ...over,
})

/** The workouts and rest days of a sample, as the calendar API returns them. */
export function toItems(activities: CalendarActivity[]): CalendarItem[] {
  return activities.flatMap((a): CalendarItem[] => {
    if (a.type !== 'workout' && a.type !== 'rest') return []
    const common = {
      id: a.id,
      day: a.day,
      position: a.position,
      status: a.status,
      state: a.state,
      deleted: false,
      updatedAt: '2026-11-27T00:00:00.000Z',
    }
    if (a.type === 'rest')
      return [
        { ...common, type: 'rest', title: 'Rest day', content: { kind: 'rest', coachNote: a.coachNote } },
      ]
    return [
      {
        ...common,
        type: 'workout',
        title: a.title ?? 'Workout',
        content: {
          kind: 'workout',
          name: a.title ?? 'Workout',
          coachNote: a.coachNote,
          warmup: null,
          cooldown: null,
          exercises: a.exercises.map((e, position) => ({
            position,
            label: e.label ?? 'A',
            block: e.block,
            exercise: {
              code: 'x',
              customId: null,
              name: e.name,
              logType: null,
              equipment: null,
              videoUrl: null,
            },
            pattern: null,
            supersetGroup: e.supersetGroup,
            supersetWithNext: false,
            perSide: false,
            note: null,
            sets: Array.from({ length: e.setCount }, () => ({
              reps: e.reps,
              weightGrams: e.weightKg === null ? null : e.weightKg * 1000,
              rpe: null,
              tempo: null,
              restSeconds: null,
              durationSeconds: null,
              distanceMetres: null,
              note: null,
            })),
          })),
        },
      },
    ]
  })
}

/** Serves the calendar API and the overview from one sample. Returns the query strings asked of the overview. */
export function serveCalendarApi(calendar: ClientCalendar) {
  const asked: string[] = []
  server.use(
    http.get(OVERVIEW_URL, ({ request }) => {
      asked.push(new URL(request.url).search)
      return HttpResponse.json(calendar)
    }),
    http.get(ITEMS_URL, () => HttpResponse.json({ items: toItems(calendar.activities) })),
  )
  serveHabits() // no habits unless a test serves some after this
  servePlans() // no plans unless a test serves some after this
  return asked
}
