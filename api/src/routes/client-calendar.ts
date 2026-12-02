import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { addDays, dayDiff, toDay } from '../compliance/dates.ts'
import { ApiError } from '../errors.ts'
import { clientVisible } from './client-summary.ts'

// GET /v1/coach/clients/:id/calendar/overview?from=YYYY-MM-DD&to=YYYY-MM-DD (task D06.1, slice 1, read only).
// What the calendar screens need besides main's calendar API (routes/calendar.ts, CW-ADR-037): that API serves and
// writes the workouts and rest days (with their exercises, drafts and Publish), and this read adds what it does
// not: the meals and lifestyle targets, the comment count and "moved from" day of each item, the program running
// in the range (for the plan tag on a week) and the client's today. It never returns exercises. The calendar loads a few weeks at a time, so the range
// is capped. Access is the same as the summary: a coach reads their own clients, the head coach any client of
// the gym, everyone else gets the same 404. Days are plain dates in the client's own time zone.

const MAX_RANGE_DAYS = 120
const DEFAULT_ZONE = 'Asia/Kolkata'
const idSchema = z.uuid()
const querySchema = z.object({ from: z.iso.date(), to: z.iso.date() })

type ActivityRow = {
  id: string
  day: string
  type: 'workout' | 'meal' | 'rest' | 'lifestyle'
  position: number
  title: string | null
  status: 'planned' | 'done' | 'missed'
  moved_from_day: string | null
  coach_note: string | null
  training_id: string | null
  comment_count: number
}

type TrainingRow = { id: string; program_name: string; start_date: string; status: string }
// the most generous visibility settings of the client's active programs (CW-D-41); null is "all"
type LimitRow = { past: number | null; upcoming: number | null }

export function registerClientCalendarRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { id: string }; Querystring: Record<string, string> }>(
    '/v1/coach/clients/:id/calendar/overview',
    { config: { access: 'member' } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const id = idSchema.safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      const query = querySchema.safeParse(request.query)
      if (!query.success) throw new ApiError('VALIDATION_FAILED')
      const { from, to } = query.data
      const span = dayDiff(to, from)
      if (span < 0 || span >= MAX_RANGE_DAYS) throw new ApiError('VALIDATION_FAILED')
      const onlyMine = membership.role === 'head_coach' ? null : account.id
      const now = (deps.now ?? (() => new Date()))()

      const result = await deps.db.run(
        async (q) => {
          if (!(await clientVisible(q, id.data, onlyMine))) return null

          const zone = (
            await q.query<{ zone: string | null }>(
              `select coalesce(c.time_zone, g.timezone) as zone
                 from coach.gym_clients c join coach.gyms g on g.id = c.gym_id
                where c.client_user_id = $1`,
              [id.data],
            )
          ).rows[0]?.zone

          const activities = (
            await q.query<ActivityRow>(
              `select a.id::text as id, a.day::text as day, a.type, a.position, a.title, a.status, a.moved_from_day::text as moved_from_day,
                      a.coach_note, a.training_id::text as training_id,
                      (select count(*) from coach.activity_comments m where m.activity_id = a.id)::int as comment_count
                 from coach.calendar_activities a
                where a.client_user_id = $1 and a.day between $2::date and $3::date and a.deleted_at is null
                order by a.day, a.position, a.created_at`,
              [id.data, from, to],
            )
          ).rows

          const trainings = (
            await q.query<TrainingRow>(
              `select t.id::text as id, p.name as program_name, t.start_date::text as start_date, t.status
                 from coach.trainings t join coach.programs p on p.id = t.program_id
                where t.client_user_id = $1 and t.status = 'active' and t.start_date <= $2::date
                order by t.start_date`,
              [id.data, to],
            )
          ).rows

          // same rule as coach.client_workouts_v1 (migration 0021): "all" (null) beats any number, no program means all
          const limit = (
            await q.query<LimitRow>(
              `select case when coalesce(bool_or(p.show_past_days is null), true) then null else max(p.show_past_days) end as past,
                      case when coalesce(bool_or(p.show_upcoming_days is null), true) then null else max(p.show_upcoming_days) end as upcoming
                 from coach.trainings t join coach.programs p on p.id = t.program_id
                where t.client_user_id = $1 and t.status = 'active'`,
              [id.data],
            )
          ).rows[0]

          return { zone: zone ?? DEFAULT_ZONE, activities, trainings, limit: limit ?? { past: null, upcoming: null } }
        },
        membership.gymId,
        account.id,
      )
      if (!result) throw new ApiError('NOT_FOUND')

      // sessions and plan notes about a person's training: never kept by a browser or a proxy
      void reply.header('cache-control', 'private, no-store')
      return {
        from,
        to,
        today: toDay(now, result.zone),
        timeZone: result.zone,
        // the days the client app can see: null on a side means no limit on that side (CW-D-41)
        visibleFrom: result.limit.past === null ? null : addDays(toDay(now, result.zone), -result.limit.past),
        visibleTo: result.limit.upcoming === null ? null : addDays(toDay(now, result.zone), Math.max(result.limit.upcoming - 1, 0)),
        activities: result.activities.map((a) => ({
          id: a.id,
          day: a.day,
          type: a.type,
          position: a.position,
          title: a.title,
          status: a.status,
          movedFromDay: a.moved_from_day,
          coachNote: a.coach_note,
          trainingId: a.training_id,
          commentCount: a.comment_count,
        })),
        trainings: result.trainings.map((t) => ({ id: t.id, programName: t.program_name, startDate: t.start_date })),
      }
    },
  )
}
