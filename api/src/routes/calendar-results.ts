import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { loadProgress } from '../workouts/progress.ts'
import { accessibleClient } from './client-access.ts'

// GET /v1/coach/clients/:clientId/calendar/:id/results (task D07.1, read only): what the client logged for one
// calendar workout, for the workout drawer of board "02c". The phone keeps its log in its own table
// (app.workouts), which we read only through the view coach_read.workouts (CW-ADR-028). Nothing is written.
//
// Matching: the phone does not yet send which plan item a logged workout came from (`plan_activity_id`, asked of
// the client repo; CW-ADR-029 "Who sets the status"). Until it does, a logged workout belongs to the calendar
// workout of the same client and day; when a day has several of each, the n-th logged (by time) goes with the n-th
// planned (by position). When the column arrives, this one query changes and nothing else does.
//
// The client's data is untrusted JSON written by the phone, so it is read defensively and only the fields the
// drawer shows are returned: name, note, sets (reps, weight, seconds) and the workout's counted time.

const uuid = z.uuid()

type Logged = {
  recordedAt: string
  durationSeconds: number | null
  exercises: Array<{
    name: string
    note: string | null
    sets: Array<{ reps: number | null; weightGrams: number | null; seconds: number | null }>
  }>
}

const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)
const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null
const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

/** Reads the phone's `exercises` JSON without trusting it. */
export function readLogged(raw: unknown): Logged['exercises'] {
  if (!Array.isArray(raw)) return []
  const out: Logged['exercises'] = []
  for (const item of raw.slice(0, 60)) {
    const e = record(item)
    const name = text(e?.name, 120)
    if (!e || !name) continue
    const sets = (Array.isArray(e.sets) ? e.sets : []).slice(0, 40).map((s) => {
      const set = record(s)
      return { reps: whole(set?.reps), weightGrams: whole(set?.weightGrams), seconds: whole(set?.seconds) }
    })
    out.push({ name, note: text(e.note, 1000), sets })
  }
  return out
}

export function registerCalendarResultsRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/results',
    { config: { access: 'member' } },
    async (request) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const client = uuid.safeParse(request.params.clientId)
      const item = uuid.safeParse(request.params.id)
      if (!client.success || !item.success) throw new ApiError('NOT_FOUND')

      return deps.db.run(
        async (q) => {
          await accessibleClient(q, client.data, membership.role === 'head_coach' ? null : account.id)
          const same = (
            await q.query<{ id: string; day: string }>(
              `select id::text as id, day::text as day from coach.calendar_activities
                where client_user_id = $1 and type = 'workout' and deleted_at is null
                  and day = (select day from coach.calendar_activities where id = $2 and client_user_id = $1 and type = 'workout' and deleted_at is null)
                order by position, created_at, id`,
              [client.data, item.data],
            )
          ).rows
          const index = same.findIndex((r) => r.id === item.data)
          if (index < 0) throw new ApiError('NOT_FOUND')

          const rows = (
            await q.query<{
              recorded_at: Date
              exercises: unknown
              timer_counted_seconds: number | null
            }>(
              `select recorded_at, exercises, timer_counted_seconds from coach_read.workouts
                where client_user_id = $1 and day = $2::date
                order by recorded_at, id`,
              [client.data, same[index]?.day],
            )
          ).rows
          // What the client did with this coach workout on the phone: marks, comments, timer. Matched on the workout's
          // own id and day (migration 0029), so it is exact; `logged` above still matches by day for a workout the
          // client logged on their own.
          const found = same[index]
          const progress = found ? await loadProgress(q, { ...found, type: 'workout' }) : null
          const row = rows[index]
          if (!row) return { logged: null, progress }
          const logged: Logged = {
            recordedAt: new Date(row.recorded_at).toISOString(),
            durationSeconds: whole(row.timer_counted_seconds),
            exercises: readLogged(row.exercises),
          }
          return { logged, progress }
        },
        membership.gymId,
        account.id,
      )
    },
  )
}
