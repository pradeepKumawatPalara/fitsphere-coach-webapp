import { http, HttpResponse } from 'msw'

import type { CalendarActivity, CalendarItem, ClientCalendar } from '@/lib/api'
import { CLIENT_ID } from '@/test/client-fixtures'
import { API } from '@/test/render-app'
import { server } from '@/test/server'

// The calendar screens read two endpoints (features/calendar/calendar-data.ts): the calendar API of CW-ADR-037 for
// workouts and rest days, and the overview for the rest. These helpers serve both from one merged sample.

export const ITEMS_URL = `${API}/v1/coach/clients/${CLIENT_ID}/calendar`
export const OVERVIEW_URL = `${ITEMS_URL}/overview`

export const activity = (over: Partial<CalendarActivity> & { id: string; day: string }): CalendarActivity => ({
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
    const common = { id: a.id, day: a.day, position: a.position, status: a.status, state: a.state, deleted: false, updatedAt: '2026-11-27T00:00:00.000Z' }
    if (a.type === 'rest') return [{ ...common, type: 'rest', title: 'Rest day', content: { kind: 'rest', coachNote: a.coachNote } }]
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
            exercise: { code: 'x', customId: null, name: e.name, logType: null, equipment: null, videoUrl: null },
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
  return asked
}
