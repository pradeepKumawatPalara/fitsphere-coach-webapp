import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import {
  readTemplate,
  resolveWorkout,
  savePatterns,
  writeTemplate,
  type WorkoutContent,
} from '../workouts/content.ts'
import { caller, editableProgram, visibleProgram, type Caller } from './programs.ts'

// The program builder (Programs slice P3, task D08.4, spec docs/specs/D08-programs.md section 6). A Standard program
// is weeks 1..N of days 1..7; a Live program is calendar dates. Each workout on a day is its own workout template,
// so a copy never shares its exercises with the original. Seeing follows the program's visibility (404 otherwise);
// writing needs edit rights (the owner or the head coach; templates never), and an archived program is read-only.
// Every write raises programs.version, which assigning (P4) uses to find what changed. Building never touches a
// client's calendar.

const uuid = z.uuid()
const isoDay = z.iso.date()
const MAX_WEEKS = 104
const MAX_RANGE_DAYS = 62
const LIVE_YEARS_AHEAD = 2

const placeSchema = z.strictObject({
  weekNo: z.number().int().min(1).max(MAX_WEEKS).optional(),
  dayNo: z.number().int().min(1).max(7).optional(),
  date: isoDay.optional(),
  position: z.number().int().min(0).max(50).optional(),
})
const createSchema = placeSchema.extend({
  type: z.enum(['workout', 'rest']),
  content: z.unknown().optional(),
  restNote: z.string().trim().max(200).optional(),
})
const restSchema = z.strictObject({ restNote: z.string().trim().max(200) })
const copySchema = z.strictObject({ ids: z.array(uuid).min(1).max(50), to: placeSchema })
const weekNameSchema = z.strictObject({ name: z.string().trim().max(40).nullable() })
const copyWeekSchema = z.strictObject({ toWeek: z.number().int().min(1).max(MAX_WEEKS).optional() })

type DayRow = {
  id: string
  week_no: number | null
  day_no: number | null
  calendar_date: string | null
  position: number
  workout_id: string | null
  rest_note: string | null
}
const DAY_COLUMNS =
  'id, week_no, day_no, calendar_date::text as calendar_date, position, workout_id, rest_note'

type Place = { weekNo: number | null; dayNo: number | null; date: string | null }

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

async function view(q: Queryable, row: DayRow) {
  const workout: WorkoutContent | null = row.workout_id ? await readTemplate(q, row.workout_id) : null
  return {
    id: row.id,
    weekNo: row.week_no,
    dayNo: row.day_no,
    date: row.calendar_date,
    position: row.position,
    type: row.workout_id ? ('workout' as const) : ('rest' as const),
    restNote: row.workout_id ? null : (row.rest_note ?? ''),
    workout,
  }
}

export function registerProgramBuilderRoutes(app: FastifyInstance, deps: Deps) {
  const member = { config: { access: 'member' as const } }
  const today = () => (deps.now ? deps.now() : new Date()).toISOString().slice(0, 10)

  /** Work on a program the caller may see (read) or change (write). */
  function onProgram<T>(
    c: Caller,
    programId: string,
    write: boolean,
    work: (q: Queryable, type: 'standard' | 'live') => Promise<T>,
  ) {
    if (!uuid.safeParse(programId).success) throw new ApiError('NOT_FOUND')
    return deps.db.run(
      async (q) => {
        const row = write ? await editableProgram(q, programId, c) : await visibleProgram(q, programId, c)
        if (write && row.archived_at) throw new ApiError('PROGRAM_ARCHIVED')
        const result = await work(q, row.type)
        if (write) await q.query('update coach.programs set version = version + 1 where id = $1', [programId])
        return result
      },
      c.membership.gymId,
      c.account.id,
    )
  }

  /** Checks a day fits the program's type, and that a Standard week exists. */
  async function place(
    q: Queryable,
    programId: string,
    type: 'standard' | 'live',
    p: z.infer<typeof placeSchema>,
  ): Promise<Place> {
    if (type === 'standard') {
      if (p.weekNo === undefined || p.dayNo === undefined || p.date !== undefined)
        throw new ApiError('VALIDATION_FAILED')
      const week = await q.query('select 1 from coach.program_weeks where program_id = $1 and week_no = $2', [
        programId,
        p.weekNo,
      ])
      if (week.rows.length === 0) throw new ApiError('VALIDATION_FAILED')
      return { weekNo: p.weekNo, dayNo: p.dayNo, date: null }
    }
    if (p.date === undefined || p.weekNo !== undefined || p.dayNo !== undefined)
      throw new ApiError('VALIDATION_FAILED')
    if (daysBetween(today(), p.date) > LIVE_YEARS_AHEAD * 366) throw new ApiError('VALIDATION_FAILED')
    return { weekNo: null, dayNo: null, date: p.date }
  }

  async function nextPosition(q: Queryable, programId: string, at: Place) {
    const r = await q.query<{ n: number }>(
      `select coalesce(max(position) + 1, 0)::int as n from coach.program_days
        where program_id = $1 and week_no is not distinct from $2 and day_no is not distinct from $3 and calendar_date is not distinct from $4::date`,
      [programId, at.weekNo, at.dayNo, at.date],
    )
    return r.rows[0]?.n ?? 0
  }

  async function dayRow(q: Queryable, programId: string, dayId: string): Promise<DayRow> {
    if (!uuid.safeParse(dayId).success) throw new ApiError('NOT_FOUND')
    const row = (
      await q.query<DayRow>(
        `select ${DAY_COLUMNS} from coach.program_days where id = $1 and program_id = $2`,
        [dayId, programId],
      )
    ).rows[0]
    if (!row) throw new ApiError('NOT_FOUND')
    return row
  }

  /** A new workout template in the gym holding this content. */
  async function newWorkout(q: Queryable, c: Caller, content: WorkoutContent) {
    const id = (
      await q.query<{ id: string }>(
        'insert into coach.workout_templates (gym_id, owner_user_id, name) values ($1, $2, $3) returning id',
        [c.membership.gymId, c.account.id, content.name],
      )
    ).rows[0]?.id
    if (!id) throw new Error('insert returned nothing')
    await writeTemplate(q, c.membership.gymId, id, content)
    return id
  }

  /** Copies one day item to a place, with its own copy of the workout. */
  async function copyItem(q: Queryable, c: Caller, programId: string, row: DayRow, at: Place) {
    let workoutId: string | null = null
    if (row.workout_id) {
      const content = await readTemplate(q, row.workout_id)
      if (content) workoutId = await newWorkout(q, c, content)
    }
    const copy = (
      await q.query<DayRow>(
        `insert into coach.program_days (gym_id, program_id, week_no, day_no, calendar_date, position, workout_id, rest_note)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${DAY_COLUMNS}`,
        [
          c.membership.gymId,
          programId,
          at.weekNo,
          at.dayNo,
          at.date,
          await nextPosition(q, programId, at),
          workoutId,
          workoutId ? null : (row.rest_note ?? ''),
        ],
      )
    ).rows[0]
    if (!copy) throw new Error('insert returned nothing')
    return copy
  }

  app.get<{ Params: { id: string } }>('/v1/coach/programs/:id/days', member, async (request) => {
    const c = caller(request)
    const query = z
      .object({
        week: z.coerce.number().int().min(1).max(MAX_WEEKS).optional(),
        from: isoDay.optional(),
        to: isoDay.optional(),
      })
      .safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    return onProgram(c, request.params.id, false, async (q, type) => {
      let rows: DayRow[]
      if (type === 'standard') {
        if (query.data.week === undefined) throw new ApiError('VALIDATION_FAILED')
        rows = (
          await q.query<DayRow>(
            `select ${DAY_COLUMNS} from coach.program_days where program_id = $1 and week_no = $2 order by day_no, position, id`,
            [request.params.id, query.data.week],
          )
        ).rows
      } else {
        const { from, to } = query.data
        if (!from || !to || daysBetween(from, to) < 0 || daysBetween(from, to) > MAX_RANGE_DAYS)
          throw new ApiError('VALIDATION_FAILED')
        rows = (
          await q.query<DayRow>(
            `select ${DAY_COLUMNS} from coach.program_days where program_id = $1 and calendar_date between $2 and $3 order by calendar_date, position, id`,
            [request.params.id, from, to],
          )
        ).rows
      }
      const items = []
      for (const row of rows) items.push(await view(q, row))
      return { items }
    })
  })

  app.post<{ Params: { id: string } }>('/v1/coach/programs/:id/days', member, async (request, reply) => {
    const c = caller(request)
    const body = createSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const item = await onProgram(c, request.params.id, true, async (q, type) => {
      const { type: kind, content, restNote, position, ...where } = body.data
      const at = await place(q, request.params.id, type, where)
      let workoutId: string | null = null
      if (kind === 'workout') {
        const resolved = await resolveWorkout(q, content)
        await savePatterns(q, c.membership.gymId, resolved, content)
        workoutId = await newWorkout(q, c, resolved)
      }
      const row = (
        await q.query<DayRow>(
          `insert into coach.program_days (gym_id, program_id, week_no, day_no, calendar_date, position, workout_id, rest_note)
           values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${DAY_COLUMNS}`,
          [
            c.membership.gymId,
            request.params.id,
            at.weekNo,
            at.dayNo,
            at.date,
            position ?? (await nextPosition(q, request.params.id, at)),
            workoutId,
            workoutId ? null : (restNote ?? ''),
          ],
        )
      ).rows[0]
      if (!row) throw new Error('insert returned nothing')
      return view(q, row)
    })
    void reply.status(201)
    return { item }
  })

  app.put<{ Params: { id: string; dayId: string } }>(
    '/v1/coach/programs/:id/days/:dayId',
    member,
    async (request) => {
      const c = caller(request)
      return onProgram(c, request.params.id, true, async (q) => {
        const row = await dayRow(q, request.params.id, request.params.dayId)
        if (row.workout_id) {
          const resolved = await resolveWorkout(q, request.body)
          await savePatterns(q, c.membership.gymId, resolved, request.body)
          await writeTemplate(q, c.membership.gymId, row.workout_id, resolved)
        } else {
          const body = restSchema.safeParse(request.body)
          if (!body.success) throw new ApiError('VALIDATION_FAILED')
          await q.query('update coach.program_days set rest_note = $2 where id = $1', [
            row.id,
            body.data.restNote,
          ])
        }
        return { item: await view(q, await dayRow(q, request.params.id, row.id)) }
      })
    },
  )

  app.post<{ Params: { id: string; dayId: string } }>(
    '/v1/coach/programs/:id/days/:dayId/move',
    member,
    async (request) => {
      const c = caller(request)
      const body = placeSchema.safeParse(request.body)
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      return onProgram(c, request.params.id, true, async (q, type) => {
        const row = await dayRow(q, request.params.id, request.params.dayId)
        const { position, ...where } = body.data
        const at = await place(q, request.params.id, type, where)
        const target = position ?? (await nextPosition(q, request.params.id, at))
        await q.query(
          `update coach.program_days set position = position + 1
          where program_id = $1 and week_no is not distinct from $2 and day_no is not distinct from $3
            and calendar_date is not distinct from $4::date and position >= $5 and id <> $6`,
          [request.params.id, at.weekNo, at.dayNo, at.date, target, row.id],
        )
        await q.query(
          'update coach.program_days set week_no = $2, day_no = $3, calendar_date = $4, position = $5 where id = $1',
          [row.id, at.weekNo, at.dayNo, at.date, target],
        )
        return { item: await view(q, await dayRow(q, request.params.id, row.id)) }
      })
    },
  )

  app.post<{ Params: { id: string } }>('/v1/coach/programs/:id/days/copy', member, async (request, reply) => {
    const c = caller(request)
    const body = copySchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const items = await onProgram(c, request.params.id, true, async (q, type) => {
      const { weekNo, dayNo, date } = body.data.to
      const at = await place(q, request.params.id, type, { weekNo, dayNo, date })
      const out = []
      for (const id of body.data.ids)
        out.push(
          await view(q, await copyItem(q, c, request.params.id, await dayRow(q, request.params.id, id), at)),
        )
      return out
    })
    void reply.status(201)
    return { items }
  })

  app.delete<{ Params: { id: string; dayId: string } }>(
    '/v1/coach/programs/:id/days/:dayId',
    member,
    async (request, reply) => {
      const c = caller(request)
      await onProgram(c, request.params.id, true, async (q) => {
        const row = await dayRow(q, request.params.id, request.params.dayId)
        await q.query('delete from coach.program_days where id = $1', [row.id])
        if (row.workout_id)
          await q.query('delete from coach.workout_templates where id = $1', [row.workout_id])
      })
      return reply.status(204).send()
    },
  )

  // ---- weeks (Standard programs) ----

  const weeksOf = async (q: Queryable, programId: string) =>
    (
      await q.query<{ week_no: number; name: string | null }>(
        'select week_no, name from coach.program_weeks where program_id = $1 order by week_no',
        [programId],
      )
    ).rows.map((w) => ({
      weekNo: w.week_no,
      name: w.name,
    }))
  const standardOnly = (type: 'standard' | 'live') => {
    if (type !== 'standard') throw new ApiError('VALIDATION_FAILED')
  }

  app.post<{ Params: { id: string } }>('/v1/coach/programs/:id/weeks', member, async (request, reply) => {
    const c = caller(request)
    const weeks = await onProgram(c, request.params.id, true, async (q, type) => {
      standardOnly(type)
      const max =
        (
          await q.query<{ n: number }>(
            'select coalesce(max(week_no), 0)::int as n from coach.program_weeks where program_id = $1',
            [request.params.id],
          )
        ).rows[0]?.n ?? 0
      if (max >= MAX_WEEKS) throw new ApiError('VALIDATION_FAILED')
      await q.query('insert into coach.program_weeks (gym_id, program_id, week_no) values ($1, $2, $3)', [
        c.membership.gymId,
        request.params.id,
        max + 1,
      ])
      return weeksOf(q, request.params.id)
    })
    void reply.status(201)
    return { weeks }
  })

  app.patch<{ Params: { id: string; n: string } }>(
    '/v1/coach/programs/:id/weeks/:n',
    member,
    async (request) => {
      const c = caller(request)
      const n = z.coerce.number().int().min(1).max(MAX_WEEKS).safeParse(request.params.n)
      const body = weekNameSchema.safeParse(request.body)
      if (!n.success) throw new ApiError('NOT_FOUND')
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      return onProgram(c, request.params.id, true, async (q, type) => {
        standardOnly(type)
        const done = await q.query(
          'update coach.program_weeks set name = $3 where program_id = $1 and week_no = $2 returning week_no',
          [request.params.id, n.data, body.data.name ? body.data.name : null],
        )
        if (done.rows.length === 0) throw new ApiError('NOT_FOUND')
        return { weeks: await weeksOf(q, request.params.id) }
      })
    },
  )

  app.delete<{ Params: { id: string; n: string } }>(
    '/v1/coach/programs/:id/weeks/:n',
    member,
    async (request) => {
      const c = caller(request)
      const n = z.coerce.number().int().min(1).max(MAX_WEEKS).safeParse(request.params.n)
      if (!n.success) throw new ApiError('NOT_FOUND')
      return onProgram(c, request.params.id, true, async (q, type) => {
        standardOnly(type)
        const weeks = await weeksOf(q, request.params.id)
        if (!weeks.some((w) => w.weekNo === n.data)) throw new ApiError('NOT_FOUND')
        if (weeks.length <= 1) throw new ApiError('LAST_WEEK')
        const workouts = (
          await q.query<{ workout_id: string }>(
            'select workout_id from coach.program_days where program_id = $1 and week_no = $2 and workout_id is not null',
            [request.params.id, n.data],
          )
        ).rows.map((r) => r.workout_id)
        // the week first (its days go with it), then their workouts
        await q.query('delete from coach.program_weeks where program_id = $1 and week_no = $2', [
          request.params.id,
          n.data,
        ])
        if (workouts.length > 0)
          await q.query('delete from coach.workout_templates where id = any($1::uuid[])', [workouts])
        // later weeks move up one, one at a time (days point at their week, so each moves with it)
        for (const w of weeks.filter((x) => x.weekNo > n.data)) {
          await q.query(
            'insert into coach.program_weeks (gym_id, program_id, week_no, name) values ($1, $2, $3, $4)',
            [c.membership.gymId, request.params.id, w.weekNo - 1, w.name],
          )
          await q.query('update coach.program_days set week_no = $3 where program_id = $1 and week_no = $2', [
            request.params.id,
            w.weekNo,
            w.weekNo - 1,
          ])
          await q.query('delete from coach.program_weeks where program_id = $1 and week_no = $2', [
            request.params.id,
            w.weekNo,
          ])
        }
        return { weeks: await weeksOf(q, request.params.id) }
      })
    },
  )

  app.post<{ Params: { id: string; n: string } }>(
    '/v1/coach/programs/:id/weeks/:n/copy',
    member,
    async (request, reply) => {
      const c = caller(request)
      const n = z.coerce.number().int().min(1).max(MAX_WEEKS).safeParse(request.params.n)
      const body = copyWeekSchema.safeParse(request.body ?? {})
      if (!n.success) throw new ApiError('NOT_FOUND')
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      const result = await onProgram(c, request.params.id, true, async (q, type) => {
        standardOnly(type)
        const weeks = await weeksOf(q, request.params.id)
        const source = weeks.find((w) => w.weekNo === n.data)
        if (!source) throw new ApiError('NOT_FOUND')
        let target = body.data.toWeek
        if (target === undefined) {
          const max = weeks.at(-1)?.weekNo ?? 0
          if (max >= MAX_WEEKS) throw new ApiError('VALIDATION_FAILED')
          target = max + 1
          await q.query(
            'insert into coach.program_weeks (gym_id, program_id, week_no, name) values ($1, $2, $3, $4)',
            [c.membership.gymId, request.params.id, target, source.name],
          )
        } else if (!weeks.some((w) => w.weekNo === target) || target === n.data) {
          throw new ApiError('VALIDATION_FAILED')
        }
        // added after what the target week already has (owner, 1 Dec 2026)
        const rows = (
          await q.query<DayRow>(
            `select ${DAY_COLUMNS} from coach.program_days where program_id = $1 and week_no = $2 order by day_no, position, id`,
            [request.params.id, n.data],
          )
        ).rows
        for (const row of rows)
          await copyItem(q, c, request.params.id, row, { weekNo: target, dayNo: row.day_no, date: null })
        return { weeks: await weeksOf(q, request.params.id), toWeek: target, copied: rows.length }
      })
      void reply.status(201)
      return result
    },
  )
}
