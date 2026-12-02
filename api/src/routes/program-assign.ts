import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { readTemplate, writeExercises, type WorkoutContent } from '../workouts/content.ts'
import { accessibleClient } from './client-access.ts'
import { caller, editableProgram, visibleProgram, type Caller } from './programs.ts'

// Assigning programs and sending program changes to clients (Programs slice P4, task D09.1, CW-ADR-038, spec section 7).
//
// - Every program of the gym can be assigned (there are no templates; owner, 2 Dec 2026).
// - Assign: one training per client and their calendar items, published at once (assigning is the coach's decision
//   to show them). Standard: Day 1 lands on the start date, from a chosen start day. Live: every program date from
//   the start date on. Replace removes planned, not done items in the period first; Keep both adds beside them.
// - Each item records its program day; a coach change on the client's calendar marks it (calendar.ts), and from then
//   on sync leaves it alone.
// - Publish changes (Option A, only while the program's switch is on): future, planned, not hand-changed items
//   follow the program; new days are added; deleted days go; moved days move.
// - Remove: ends the training, keeps the past, removes future items not changed by hand.
// - Each client's plan version goes up once per assign, remove or publish (the row trigger is paused meanwhile).

const uuid = z.uuid()
const isoDay = z.iso.date()
const MAX_CLIENTS = 50
const TIME_ZONE = 'Asia/Kolkata' // until the client's own time zone is readable (CW-ADR-038 open point 1)

const assignSchema = z.strictObject({
  clientIds: z.array(uuid).min(1).max(MAX_CLIENTS),
  startDate: isoDay,
  startFromDay: z
    .number()
    .int()
    .min(1)
    .max(104 * 7)
    .default(1),
  onConflict: z.enum(['replace', 'keep']).default('replace'),
})
const assignableSchema = z.object({
  q: z.string().trim().max(80).optional(),
  coach: uuid.optional(),
  from: isoDay.optional(),
})

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

type ProgramDay = {
  id: string
  week_no: number | null
  day_no: number | null
  calendar_date: string | null
  position: number
  workout_id: string | null
  rest_note: string | null
}
type Training = { id: string; client_user_id: string; start_date: string; start_from_day: number }
type Wanted = {
  programDayId: string
  date: string
  position: number
  workoutId: string | null
  restNote: string | null
}

/** Which program days land on which dates for one training. */
function wanted(
  type: 'standard' | 'live',
  days: ProgramDay[],
  t: Pick<Training, 'start_date' | 'start_from_day'>,
): Wanted[] {
  const out: Wanted[] = []
  for (const d of days) {
    let date: string | null = null
    if (type === 'standard' && d.week_no !== null && d.day_no !== null) {
      const index = (d.week_no - 1) * 7 + d.day_no
      if (index >= t.start_from_day) date = addDays(t.start_date, index - t.start_from_day)
    } else if (type === 'live' && d.calendar_date !== null && d.calendar_date >= t.start_date) {
      date = d.calendar_date
    }
    if (date)
      out.push({
        programDayId: d.id,
        date,
        position: d.position,
        workoutId: d.workout_id,
        restNote: d.rest_note,
      })
  }
  return out
}

/** The last date a training can reach (for Replace and progress). Null for a Live program with no dates yet. */
export function lastDate(
  type: 'standard' | 'live',
  weeks: number,
  days: ProgramDay[],
  t: Pick<Training, 'start_date' | 'start_from_day'>,
): string | null {
  if (type === 'standard') return addDays(t.start_date, Math.max(0, weeks * 7 - t.start_from_day))
  const dates = days.map((d) => d.calendar_date).filter((d): d is string => d !== null)
  return dates.length ? (dates.sort().at(-1) ?? null) : null
}

export function registerProgramAssignRoutes(app: FastifyInstance, deps: Deps) {
  const member = { config: { access: 'member' as const } }
  const today = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(deps.now ? deps.now() : new Date())

  async function programDays(q: Queryable, programId: string) {
    return (
      await q.query<ProgramDay>(
        'select id, week_no, day_no, calendar_date::text as calendar_date, position, workout_id, rest_note from coach.program_days where program_id = $1 order by week_no, day_no, calendar_date, position',
        [programId],
      )
    ).rows
  }

  /** Content of each workout used, read once. */
  function contentCache(q: Queryable) {
    const cache = new Map<string, Promise<WorkoutContent | null>>()
    return (id: string) => {
      const hit = cache.get(id)
      if (hit) return hit
      const p = readTemplate(q, id)
      cache.set(id, p)
      return p
    }
  }

  async function nextPosition(q: Queryable, clientId: string, day: string) {
    const r = await q.query<{ n: number }>(
      'select coalesce(max(position) + 1, 0)::int as n from coach.calendar_activities where client_user_id = $1 and day = $2 and deleted_at is null',
      [clientId, day],
    )
    return r.rows[0]?.n ?? 0
  }

  /** Writes one published calendar item from a program day. */
  async function writeItem(
    q: Queryable,
    c: Caller,
    t: Training,
    w: Wanted,
    content: (id: string) => Promise<WorkoutContent | null>,
    existingId: string | null,
  ) {
    const workout = w.workoutId ? await content(w.workoutId) : null
    const type = workout ? 'workout' : 'rest'
    const title = workout ? workout.name : 'Rest day'
    const note = workout ? workout.coachNote : w.restNote || null
    let id = existingId
    if (id) {
      await q.query(
        `update coach.calendar_activities set day = $2, type = $3, title = $4, coach_note = $5, warmup_text = $6, cooldown_text = $7,
           draft = null, published_at = now() where id = $1`,
        [id, w.date, type, title, note, workout?.warmup ?? null, workout?.cooldown ?? null],
      )
    } else {
      id = randomUUID()
      await q.query(
        `insert into coach.calendar_activities (id, gym_id, client_user_id, day, type, position, title, coach_note, warmup_text, cooldown_text,
           training_id, program_day_id, workout_template_id, created_by_user_id, published_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())`,
        [
          id,
          c.membership.gymId,
          t.client_user_id,
          w.date,
          type,
          await nextPosition(q, t.client_user_id, w.date),
          title,
          note,
          workout?.warmup ?? null,
          workout?.cooldown ?? null,
          t.id,
          w.programDayId,
          w.workoutId,
          c.account.id,
        ],
      )
    }
    await writeExercises(
      q,
      c.membership.gymId,
      { kind: 'activity', id },
      workout ?? { name: title, coachNote: null, warmup: null, cooldown: null, exercises: [] },
    )
  }

  /** Pause the per-row version trigger for this transaction; the caller raises each client once at the end. */
  const deferBumps = (q: Queryable) => q.query("select set_config('coach.defer_plan_bump', 'on', true)")
  const bump = (q: Queryable, clientId: string) =>
    q.query('select coach.bump_plan_version_for($1)', [clientId])

  /** Brings one training's future items in line with the program. Returns whether anything changed. */
  async function syncTraining(
    q: Queryable,
    c: Caller,
    type: 'standard' | 'live',
    days: ProgramDay[],
    t: Training,
    content: (id: string) => Promise<WorkoutContent | null>,
  ) {
    const from = today()
    const want = wanted(type, days, t).filter((w) => w.date >= from)
    const existing = (
      await q.query<{
        id: string
        program_day_id: string | null
        status: string
        coach_edited_at: Date | null
        deleted_at: Date | null
      }>(
        'select id, program_day_id, status, coach_edited_at, deleted_at from coach.calendar_activities where training_id = $1 and day >= $2',
        [t.id, from],
      )
    ).rows
    const byDay = new Map(
      existing.filter((e) => e.program_day_id).map((e) => [e.program_day_id as string, e]),
    )
    const untouched = (e: (typeof existing)[number]) =>
      e.status === 'planned' && e.coach_edited_at === null && e.deleted_at === null
    let changed = false
    for (const w of want) {
      const e = byDay.get(w.programDayId)
      if (!e) {
        await writeItem(q, c, t, w, content, null)
        changed = true
      } else if (untouched(e)) {
        await writeItem(q, c, t, w, content, e.id)
        changed = true
      }
    }
    const wantedIds = new Set(want.map((w) => w.programDayId))
    const gone = existing.filter(
      (e) => untouched(e) && (e.program_day_id === null || !wantedIds.has(e.program_day_id)),
    )
    if (gone.length > 0) {
      await q.query('update coach.calendar_activities set deleted_at = now() where id = any($1::uuid[])', [
        gone.map((e) => e.id),
      ])
      changed = true
    }
    return changed
  }

  app.get<{ Params: { id: string } }>('/v1/coach/programs/:id/assignable', member, async (request) => {
    const c = caller(request)
    const id = uuid.safeParse(request.params.id)
    const query = assignableSchema.safeParse(request.query)
    if (!id.success) throw new ApiError('NOT_FOUND')
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const head = c.membership.role === 'head_coach'
    return deps.db.run(
      async (q) => {
        await visibleProgram(q, id.data, c)
        const like = query.data.q ? `%${query.data.q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null
        const coachFilter = head ? (query.data.coach ?? null) : c.account.id
        const rows = await q.query<{
          client_user_id: string
          name: string | null
          coach_user_id: string | null
          program_name: string | null
          planned_after: number
        }>(
          `select g.client_user_id, n.name, lk.coach_user_id,
                (select p.name from coach.trainings t join coach.programs p on p.id = t.program_id
                  where t.client_user_id = g.client_user_id and t.status = 'active' order by t.created_at desc limit 1) as program_name,
                (select count(*)::int from coach.calendar_activities a where a.client_user_id = g.client_user_id and a.deleted_at is null
                  and a.status = 'planned' and a.type in ('workout', 'rest') and a.day >= coalesce($4::date, current_date)) as planned_after
           from coach.gym_clients g
           left join coach_read.client_names n on n.client_user_id = g.client_user_id
           left join lateral (select l.coach_user_id from coach.client_links l where l.client_user_id = g.client_user_id and l.status = 'active' limit 1) lk on true
          where g.status = 'active'
            and ($1::uuid is null or lk.coach_user_id = $1)
            and ($2::text is null or n.name ilike $2 escape '\\'
                 or exists (select 1 from coach.client_tag_links tl join coach.client_tags tg on tg.id = tl.tag_id
                             where tl.client_user_id = g.client_user_id and tg.name ilike $2 escape '\\'))
          order by lower(coalesce(n.name, '')), g.client_user_id
          limit $3`,
          [coachFilter, like, 200, query.data.from ?? null],
        )
        return {
          clients: rows.rows.map((r) => ({
            userId: r.client_user_id,
            name: r.name,
            coachUserId: r.coach_user_id,
            currentProgram: r.program_name,
            plannedAfter: r.planned_after,
          })),
        }
      },
      c.membership.gymId,
      c.account.id,
    )
  })

  app.post<{ Params: { id: string } }>(
    '/v1/coach/programs/:id/assign',
    { config: { access: 'member', rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const c = caller(request)
      const id = uuid.safeParse(request.params.id)
      const body = assignSchema.safeParse(request.body)
      if (!id.success) throw new ApiError('NOT_FOUND')
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      const { clientIds, startDate, startFromDay, onConflict } = body.data
      const result = await deps.db.run(
        async (q) => {
          const program = await visibleProgram(q, id.data, c)
          if (program.archived_at) throw new ApiError('PROGRAM_ARCHIVED')
          const onlyMine = c.membership.role === 'head_coach' ? null : c.account.id
          const unique = [...new Set(clientIds)]
          for (const clientId of unique) {
            const client = await accessibleClient(q, clientId, onlyMine)
            if (client.status !== 'active') throw new ApiError('CLIENT_ARCHIVED')
          }
          const days = await programDays(q, id.data)
          const version =
            (
              await q.query<{ version: number }>('select version from coach.programs where id = $1', [
                id.data,
              ])
            ).rows[0]?.version ?? 1
          const content = contentCache(q)
          const batch = randomUUID()
          await deferBumps(q)
          for (const clientId of unique) {
            const training: Training = {
              id: randomUUID(),
              client_user_id: clientId,
              start_date: startDate,
              start_from_day: program.type === 'standard' ? startFromDay : 1,
            }
            if (onConflict === 'replace') {
              const end = lastDate(program.type, program.weeks, days, training) ?? startDate
              await q.query(
                `update coach.calendar_activities set deleted_at = now()
              where client_user_id = $1 and deleted_at is null and status = 'planned' and type in ('workout', 'rest') and day between $2 and $3`,
                [clientId, startDate, end],
              )
            }
            await q.query(
              `insert into coach.trainings (id, gym_id, client_user_id, program_id, assignment_batch_id, assigned_by_user_id, start_date, start_from_day, keep_in_sync, program_version_synced)
           values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9)`,
              [
                training.id,
                c.membership.gymId,
                clientId,
                id.data,
                batch,
                c.account.id,
                startDate,
                training.start_from_day,
                version,
              ],
            )
            for (const w of wanted(program.type, days, training))
              await writeItem(q, c, training, w, content, null)
            await bump(q, clientId)
          }
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, 'program.assign', 'program', $3, $4::jsonb)",
            [
              c.membership.gymId,
              c.account.id,
              id.data,
              JSON.stringify({
                batch,
                clients: unique.length,
                startDate,
                startFromDay: program.type === 'standard' ? startFromDay : null,
                onConflict,
              }),
            ],
          )
          return { batch, assigned: unique.length }
        },
        c.membership.gymId,
        c.account.id,
      )
      void reply.status(201)
      return result
    },
  )

  app.get<{ Params: { id: string } }>('/v1/coach/programs/:id/clients', member, async (request) => {
    const c = caller(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const head = c.membership.role === 'head_coach'
    return deps.db.run(
      async (q) => {
        const program = await visibleProgram(q, id.data, c)
        const days = await programDays(q, id.data)
        const rows = await q.query<{
          id: string
          client_user_id: string
          name: string | null
          start_date: string
          start_from_day: number
        }>(
          `select t.id, t.client_user_id, n.name, t.start_date::text as start_date, t.start_from_day
           from coach.trainings t
           left join coach_read.client_names n on n.client_user_id = t.client_user_id
          where t.program_id = $1 and t.status = 'active'
            and ($2::uuid is null or exists (select 1 from coach.client_links l where l.client_user_id = t.client_user_id and l.status = 'active' and l.coach_user_id = $2))
          order by t.start_date, lower(coalesce(n.name, ''))`,
          [id.data, head ? null : c.account.id],
        )
        const now = today()
        return {
          clients: rows.rows.map((r) => {
            const end = lastDate(program.type, program.weeks, days, r)
            const total = end ? daysBetween(r.start_date, end) + 1 : null
            const passed = Math.max(
              0,
              Math.min(total ?? Number.MAX_SAFE_INTEGER, daysBetween(r.start_date, now) + 1),
            )
            const offset = r.start_from_day - 1
            return {
              trainingId: r.id,
              userId: r.client_user_id,
              name: r.name,
              startDate: r.start_date,
              week:
                program.type === 'standard'
                  ? Math.min(program.weeks, Math.floor((offset + Math.max(passed, 1) - 1) / 7) + 1)
                  : null,
              ofWeeks: program.type === 'standard' ? program.weeks : null,
              progress: total ? Math.round((passed / total) * 100) : null,
            }
          }),
        }
      },
      c.membership.gymId,
      c.account.id,
    )
  })

  app.post<{ Params: { id: string; trainingId: string } }>(
    '/v1/coach/programs/:id/clients/:trainingId/remove',
    member,
    async (request, reply) => {
      const c = caller(request)
      const id = uuid.safeParse(request.params.id)
      const tid = uuid.safeParse(request.params.trainingId)
      if (!id.success || !tid.success) throw new ApiError('NOT_FOUND')
      await deps.db.run(
        async (q) => {
          await visibleProgram(q, id.data, c)
          const t = (
            await q.query<{ client_user_id: string }>(
              "select client_user_id from coach.trainings where id = $1 and program_id = $2 and status = 'active'",
              [tid.data, id.data],
            )
          ).rows[0]
          if (!t) throw new ApiError('NOT_FOUND')
          await accessibleClient(
            q,
            t.client_user_id,
            c.membership.role === 'head_coach' ? null : c.account.id,
          )
          await deferBumps(q)
          await q.query(
            "update coach.trainings set status = 'removed', removed_at = now(), keep_in_sync = false where id = $1",
            [tid.data],
          )
          await q.query(
            `update coach.calendar_activities set deleted_at = now()
          where training_id = $1 and day >= $2 and status = 'planned' and coach_edited_at is null and deleted_at is null`,
            [tid.data, today()],
          )
          await bump(q, t.client_user_id)
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, 'program.remove_client', 'program', $3, $4::jsonb)",
            [c.membership.gymId, c.account.id, id.data, JSON.stringify({ training: tid.data })],
          )
        },
        c.membership.gymId,
        c.account.id,
      )
      return reply.status(204).send()
    },
  )

  app.post<{ Params: { id: string } }>(
    '/v1/coach/programs/:id/publish-changes',
    { config: { access: 'member', rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const c = caller(request)
      const id = uuid.safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      return deps.db.run(
        async (q) => {
          const program = await editableProgram(q, id.data, c)
          if (program.archived_at) throw new ApiError('PROGRAM_ARCHIVED')
          if (!program.sync_to_clients) throw new ApiError('SYNC_OFF')
          const version =
            (
              await q.query<{ version: number }>('select version from coach.programs where id = $1', [
                id.data,
              ])
            ).rows[0]?.version ?? 1
          const trainings = (
            await q.query<Training>(
              "select id, client_user_id, start_date::text as start_date, start_from_day from coach.trainings where program_id = $1 and status = 'active' and keep_in_sync",
              [id.data],
            )
          ).rows
          const days = await programDays(q, id.data)
          const content = contentCache(q)
          await deferBumps(q)
          let updated = 0
          for (const t of trainings) {
            if (await syncTraining(q, c, program.type, days, t, content)) {
              await bump(q, t.client_user_id)
              updated += 1
            }
            await q.query('update coach.trainings set program_version_synced = $2 where id = $1', [
              t.id,
              version,
            ])
          }
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, 'program.publish_changes', 'program', $3, $4::jsonb)",
            [
              c.membership.gymId,
              c.account.id,
              id.data,
              JSON.stringify({ trainings: trainings.length, updated, version }),
            ],
          )
          return { clients: trainings.length, updated }
        },
        c.membership.gymId,
        c.account.id,
      )
    },
  )
}
