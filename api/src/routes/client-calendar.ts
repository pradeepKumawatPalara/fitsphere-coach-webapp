import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { dayDiff, toDay } from '../compliance/dates.ts'
import { ApiError } from '../errors.ts'
import { clientVisible } from './client-summary.ts'

// GET /v1/coach/clients/:id/calendar/overview?from=YYYY-MM-DD&to=YYYY-MM-DD (task D06.1, slice 1, read only).
// One range of a client's calendar: the items on each day, the exercises of each workout, and the programs
// running in the range (for the plan tag on a week). The calendar loads a few weeks at a time, so the range
// is capped. Access is the same as the summary: a coach reads their own clients, the head coach any client of
// the gym, everyone else gets the same 404. Days are plain dates in the client's own time zone.
// The calendar writes (add, move, copy, delete) are later tasks (D06.2 to D06.4).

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

type ExerciseRow = {
  id: string
  activity_id: string
  label: string | null
  block: 'main' | 'conditioning'
  exercise_name: string
  superset_group: number | null
  sets: number
  reps_min: number | null
  reps_max: number | null
  weight_min: number | null
  weight_max: number | null
}

type TrainingRow = { id: string; program_name: string; start_date: string; status: string }

// A value that is the same on every set is shown as that value; sets that differ give null (the screen shows "varies").
const same = (min: number | null, max: number | null): number | null => (min !== null && min === max ? min : null)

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
                where a.client_user_id = $1 and a.day between $2::date and $3::date
                order by a.day, a.position, a.created_at`,
              [id.data, from, to],
            )
          ).rows

          const workoutIds = activities.filter((a) => a.type === 'workout').map((a) => a.id)
          const exercises = workoutIds.length
            ? (
                await q.query<ExerciseRow>(
                  `select e.id::text as id, e.activity_id::text as activity_id, e.label, e.block, e.exercise_name, e.superset_group,
                          count(s.id)::int as sets, min(s.reps) as reps_min, max(s.reps) as reps_max,
                          min(s.weight_grams) as weight_min, max(s.weight_grams) as weight_max
                     from coach.workout_exercises e
                     left join coach.exercise_sets s on s.workout_exercise_id = e.id
                    where e.activity_id = any($1::uuid[])
                    group by e.id
                    order by e.position`,
                  [workoutIds],
                )
              ).rows
            : []

          const trainings = (
            await q.query<TrainingRow>(
              `select t.id::text as id, p.name as program_name, t.start_date::text as start_date, t.status
                 from coach.trainings t join coach.programs p on p.id = t.program_id
                where t.client_user_id = $1 and t.status = 'active' and t.start_date <= $2::date
                order by t.start_date`,
              [id.data, to],
            )
          ).rows

          return { zone: zone ?? DEFAULT_ZONE, activities, exercises, trainings }
        },
        membership.gymId,
        account.id,
      )
      if (!result) throw new ApiError('NOT_FOUND')

      const byActivity = new Map<string, ExerciseRow[]>()
      for (const e of result.exercises) byActivity.set(e.activity_id, [...(byActivity.get(e.activity_id) ?? []), e])

      // sessions and plan notes about a person's training: never kept by a browser or a proxy
      void reply.header('cache-control', 'private, no-store')
      return {
        from,
        to,
        today: toDay(now, result.zone),
        timeZone: result.zone,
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
          exercises: (byActivity.get(a.id) ?? []).map((e) => ({
            id: e.id,
            label: e.label,
            block: e.block,
            name: e.exercise_name,
            supersetGroup: e.superset_group,
            setCount: e.sets,
            reps: same(e.reps_min, e.reps_max),
            weightKg: e.weight_min !== null && e.weight_min === e.weight_max ? e.weight_min / 1000 : null,
          })),
        })),
        trainings: result.trainings.map((t) => ({ id: t.id, programName: t.program_name, startDate: t.start_date })),
      }
    },
  )
}
