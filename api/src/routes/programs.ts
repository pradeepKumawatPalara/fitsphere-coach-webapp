import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Account, Membership } from '../accounts.ts'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'

// Programs (task D08.3, CW-ADR-036, spec docs/specs/D08-programs.md section 4).
//
// Who sees a program: the head coach sees every program of the gym; a coach sees the ones they own and the
// ones owned by a current head coach of the gym. FitSphere templates (gym_id null) are seen by everyone.
// Who edits: the head coach any program of the gym, a coach their own; templates no one.
// A program the caller may not see answers 404, the same as one that does not exist or is another gym's
// (row level security already hides other gyms' rows).

const uuid = z.uuid()
const nameSchema = z.string().trim().min(1).max(80)
const descriptionSchema = z.string().trim().max(1000)
const levelSchema = z.enum(['beginner', 'intermediate', 'advanced', 'all'])
const typeSchema = z.enum(['standard', 'live'])
const days = z.number().int().min(0).max(365).nullable()

const createSchema = z.strictObject({
  name: nameSchema,
  description: descriptionSchema.optional(),
  type: typeSchema,
  level: levelSchema,
})

const updateSchema = z
  .strictObject({
    name: nameSchema,
    description: descriptionSchema.nullable(),
    level: levelSchema,
    type: typeSchema,
    clientsCanComment: z.boolean(),
    clientsCanMessageCoach: z.boolean(),
    clientsCanUploadVideos: z.boolean(),
    showPastDays: days,
    showUpcomingDays: days,
    syncToClients: z.boolean(),
  })
  .partial()

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  type: typeSchema.optional(),
  level: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  templates: z.enum(['true', 'false']).default('false'),
  limit: z.coerce.number().int().min(1).max(48).default(24),
  offset: z.coerce.number().int().min(0).default(0),
})

export type Caller = { account: Account; membership: Membership }

export function caller(request: { account?: Account | undefined; membership?: Membership | undefined }): Caller {
  const { account, membership } = request
  if (!account || !membership) throw new Error('context missing')
  return { account, membership }
}

// The visibility rule as SQL over programs aliased "p". $1 is the caller's user id, $2 whether they are the head coach.
const VISIBLE = `(
  p.gym_id is null
  or $2::boolean
  or p.owner_user_id = $1
  or exists (select 1 from coach.gym_members hm where hm.user_id = p.owner_user_id and hm.role = 'head_coach' and hm.status = 'active')
)`

const CARD_SELECT = `
  select p.id, p.name, p.description, p.type, p.level, p.is_template, p.gym_id, p.owner_user_id,
         p.clients_can_comment, p.clients_can_message_coach, p.clients_can_upload_videos,
         p.show_past_days, p.show_upcoming_days, p.archived_at, p.created_at, p.sync_to_clients,
         (select count(*)::int from coach.trainings t where t.program_id = p.id and t.status = 'active' and t.keep_in_sync
            and coalesce(t.program_version_synced, 0) < p.version) as pending_clients,
         o.display_name as owner_name, o.email as owner_email,
         (select count(*)::int from coach.program_weeks w where w.program_id = p.id) as weeks,
         wd.min_days, wd.max_days,
         (select count(*)::int from coach.trainings t where t.program_id = p.id and t.status = 'active') as active_clients,
         (select coalesce(array_agg(x.name order by x.created_at), '{}') from (
            select n.name, t.created_at from coach.trainings t
            left join coach_read.client_names n on n.client_user_id = t.client_user_id
            where t.program_id = p.id and t.status = 'active' order by t.created_at limit 3) x) as client_names
    from coach.programs p
    left join coach.team_members() o on o.user_id = p.owner_user_id
    left join lateral (
      select min(c)::int as min_days, max(c)::int as max_days from (
        select w.week_no, (select count(distinct d.day_no) from coach.program_days d
                            where d.program_id = p.id and d.week_no = w.week_no and d.workout_id is not null) as c
          from coach.program_weeks w where w.program_id = p.id) per_week
    ) wd on true`

type Row = {
  id: string
  name: string
  description: string | null
  type: 'standard' | 'live'
  level: 'beginner' | 'intermediate' | 'advanced' | 'all'
  is_template: boolean
  gym_id: string | null
  owner_user_id: string | null
  clients_can_comment: boolean
  clients_can_message_coach: boolean
  clients_can_upload_videos: boolean
  show_past_days: number | null
  show_upcoming_days: number | null
  sync_to_clients: boolean
  pending_clients: number
  archived_at: Date | null
  created_at: Date
  owner_name: string | null
  owner_email: string | null
  weeks: number
  min_days: number | null
  max_days: number | null
  active_clients: number
  client_names: Array<string | null>
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0]?.[0] ?? ''
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : ''
  return (first + last).toUpperCase()
}

function canEdit(row: Pick<Row, 'gym_id' | 'owner_user_id'>, c: Caller): boolean {
  if (row.gym_id === null) return false
  return c.membership.role === 'head_coach' || row.owner_user_id === c.account.id
}

function toCard(row: Row, c: Caller) {
  const ownerName = row.owner_name ?? (row.owner_email ? row.owner_email.split('@')[0] : null)
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type,
    level: row.level,
    isTemplate: row.is_template && row.gym_id === null,
    // An owner who has left the team (not in team_members) is shown as no owner.
    owner:
      row.gym_id === null
        ? { userId: null, name: 'FitSphere', initials: 'FS' }
        : row.owner_user_id && row.owner_email
          ? { userId: row.owner_user_id, name: ownerName, initials: initials(ownerName) }
          : null,
    weeks: row.type === 'standard' ? row.weeks : null,
    daysPerWeek:
      row.type === 'standard' && row.max_days ? { min: row.min_days ?? 0, max: row.max_days } : null,
    activeClients: row.active_clients,
    clientInitials: row.client_names.map((n) => initials(n)),
    canEdit: canEdit(row, c),
    archived: row.archived_at !== null,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

function toDetail(row: Row, c: Caller, weekRows: Array<{ week_no: number; name: string | null }>) {
  return {
    ...toCard(row, c),
    settings: {
      clientsCanComment: row.clients_can_comment,
      clientsCanMessageCoach: row.clients_can_message_coach,
      clientsCanUploadVideos: row.clients_can_upload_videos,
      showPastDays: row.show_past_days,
      showUpcomingDays: row.show_upcoming_days,
    },
    syncToClients: row.sync_to_clients,
    /** Active clients following the program who have not been sent its latest changes. */
    pendingClients: row.sync_to_clients ? row.pending_clients : 0,
    weekList: weekRows.map((w) => ({ weekNo: w.week_no, name: w.name })),
  }
}

/** One program the caller may see (archived ones too), or 404. */
export async function visibleProgram(q: Queryable, id: string, c: Caller): Promise<Row> {
  const row = (
    await q.query<Row>(`${CARD_SELECT} where p.id = $3 and ${VISIBLE}`, [
      c.account.id,
      c.membership.role === 'head_coach',
      id,
    ])
  ).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return row
}

/** One program the caller may change, or the reason they may not. */
export async function editableProgram(q: Queryable, id: string, c: Caller): Promise<Row> {
  const row = await visibleProgram(q, id, c)
  if (row.gym_id === null) throw new ApiError('TEMPLATE_READ_ONLY')
  if (!canEdit(row, c)) throw new ApiError('FORBIDDEN')
  return row
}

async function auditProgram(q: Queryable, c: Caller, action: string, programId: string, after: object) {
  await q.query(
    "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, $3, 'program', $4, $5::jsonb)",
    [c.membership.gymId, c.account.id, action, programId, JSON.stringify(after)],
  )
}

/**
 * Copies a program with its weeks, days and workouts (exercises and sets) into the caller's gym, owned by the
 * caller. New ids are made here so each table is copied with one statement. Clients are never copied.
 */
async function copyProgram(q: Queryable, source: Row, c: Caller): Promise<string> {
  const gymId = c.membership.gymId
  const me = c.account.id
  const newId = randomUUID()
  const name = `Copy of ${source.name}`.slice(0, 80)

  await q.query(
    `insert into coach.programs (id, gym_id, owner_user_id, name, description, type, level, is_template,
       clients_can_comment, clients_can_message_coach, clients_can_upload_videos, show_past_days, show_upcoming_days)
     select $1, $2, $3, $4, description, type, level, false,
       clients_can_comment, clients_can_message_coach, clients_can_upload_videos, show_past_days, show_upcoming_days
       from coach.programs where id = $5`,
    [newId, gymId, me, name, source.id],
  )
  await q.query(
    'insert into coach.program_weeks (gym_id, program_id, week_no, name) select $1, $2, week_no, name from coach.program_weeks where program_id = $3',
    [gymId, newId, source.id],
  )

  const oldWorkouts = (
    await q.query<{ id: string }>(
      'select distinct workout_id as id from coach.program_days where program_id = $1 and workout_id is not null',
      [source.id],
    )
  ).rows.map((r) => r.id)
  const newWorkouts = oldWorkouts.map(() => randomUUID())
  if (oldWorkouts.length > 0) {
    await q.query(
      `insert into coach.workout_templates (id, gym_id, owner_user_id, name, workout_label, coach_note, warmup_text, cooldown_text)
       select m.new_id, $3, $4, w.name, w.workout_label, w.coach_note, w.warmup_text, w.cooldown_text
         from unnest($1::uuid[], $2::uuid[]) as m(old_id, new_id) join coach.workout_templates w on w.id = m.old_id`,
      [oldWorkouts, newWorkouts, gymId, me],
    )
    const oldExercises = (
      await q.query<{ id: string }>(
        'select id from coach.workout_exercises where workout_id = any($1::uuid[])',
        [oldWorkouts],
      )
    ).rows.map((r) => r.id)
    const newExercises = oldExercises.map(() => randomUUID())
    if (oldExercises.length > 0) {
      await q.query(
        `insert into coach.workout_exercises (id, gym_id, workout_id, position, label, block, exercise_code, custom_exercise_id,
           exercise_name, superset_group, coach_note, demo_video_url)
         select em.new_id, $5, wm.new_id, e.position, e.label, e.block, e.exercise_code, e.custom_exercise_id,
           e.exercise_name, e.superset_group, e.coach_note, e.demo_video_url
           from unnest($1::uuid[], $2::uuid[]) as em(old_id, new_id)
           join coach.workout_exercises e on e.id = em.old_id
           join unnest($3::uuid[], $4::uuid[]) as wm(old_id, new_id) on wm.old_id = e.workout_id`,
        [oldExercises, newExercises, oldWorkouts, newWorkouts, gymId],
      )
      await q.query(
        `insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, tempo, rpe, rest_seconds,
           duration_seconds, distance_metres, per_side, note)
         select $3, em.new_id, s.position, s.reps, s.weight_grams, s.tempo, s.rpe, s.rest_seconds,
           s.duration_seconds, s.distance_metres, s.per_side, s.note
           from unnest($1::uuid[], $2::uuid[]) as em(old_id, new_id)
           join coach.exercise_sets s on s.workout_exercise_id = em.old_id`,
        [oldExercises, newExercises, gymId],
      )
    }
  }
  await q.query(
    `insert into coach.program_days (gym_id, program_id, week_no, day_no, calendar_date, position, workout_id, rest_note)
     select $1, $2, d.week_no, d.day_no, d.calendar_date, d.position, wm.new_id, d.rest_note
       from coach.program_days d
       left join unnest($4::uuid[], $5::uuid[]) as wm(old_id, new_id) on wm.old_id = d.workout_id
      where d.program_id = $3`,
    [gymId, newId, source.id, oldWorkouts, newWorkouts],
  )
  return newId
}

export function registerProgramRoutes(app: FastifyInstance, deps: Deps) {
  const member = { config: { access: 'member' as const } }

  app.get('/v1/coach/programs', member, async (request) => {
    const c = caller(request)
    const query = listSchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { q, type, level, templates, limit, offset } = query.data
    const like = q ? `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null
    const withTemplates = templates === 'true'

    // $1 me, $2 head, $3 search, $4 level, $5 templates. Type is applied to the page, not to the counts.
    const base = `p.archived_at is null and ${VISIBLE}
      and ($5::boolean or p.gym_id is not null)
      and ($3::text is null or p.name ilike $3 escape '\\' or coalesce(p.description, '') ilike $3 escape '\\')
      and ($4::text is null or p.level = $4 or p.level = 'all')`
    const params = [c.account.id, c.membership.role === 'head_coach', like, level ?? null, withTemplates]

    return deps.db.run(
      async (tx) => {
        const counts = (
          await tx.query<{ all: number; standard: number; live: number; own: number; templates: number }>(
            `select count(*)::int as "all",
                  count(*) filter (where p.type = 'standard')::int as standard,
                  count(*) filter (where p.type = 'live')::int as live,
                  count(*) filter (where p.gym_id is not null)::int as own,
                  count(*) filter (where p.gym_id is null)::int as templates
             from coach.programs p where ${base}`,
            params,
          )
        ).rows[0]
        const total = type ? (counts?.[type] ?? 0) : (counts?.all ?? 0)
        const rows = await tx.query<Row>(
          `${CARD_SELECT} where ${base} and ($6::text is null or p.type = $6)
          order by (p.gym_id is null), p.created_at desc, p.id limit $7 offset $8`,
          [...params, type ?? null, limit, offset],
        )
        return {
          programs: rows.rows.map((r) => toCard(r, c)),
          total,
          counts: counts ?? { all: 0, standard: 0, live: 0, own: 0, templates: 0 },
        }
      },
      c.membership.gymId,
      c.account.id,
    )
  })

  app.post(
    '/v1/coach/programs',
    { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const c = caller(request)
      const body = createSchema.safeParse(request.body)
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      const { name, description, type, level } = body.data
      const program = await deps.db.run(
        async (tx) => {
          const id = (
            await tx.query<{ id: string }>(
              'insert into coach.programs (gym_id, owner_user_id, name, description, type, level) values ($1, $2, $3, $4, $5, $6) returning id',
              [c.membership.gymId, c.account.id, name, description ? description : null, type, level],
            )
          ).rows[0]?.id
          if (!id) throw new Error('insert returned nothing')
          if (type === 'standard') {
            await tx.query(
              'insert into coach.program_weeks (gym_id, program_id, week_no) values ($1, $2, 1)',
              [c.membership.gymId, id],
            )
          }
          const row = await visibleProgram(tx, id, c)
          return toDetail(row, c, type === 'standard' ? [{ week_no: 1, name: null }] : [])
        },
        c.membership.gymId,
        c.account.id,
      )
      void reply.status(201)
      return { program }
    },
  )

  app.get<{ Params: { id: string } }>('/v1/coach/programs/:id', member, async (request) => {
    const c = caller(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const program = await deps.db.run(
      async (tx) => {
        const row = await visibleProgram(tx, id.data, c)
        const weeks = await tx.query<{ week_no: number; name: string | null }>(
          'select week_no, name from coach.program_weeks where program_id = $1 order by week_no',
          [id.data],
        )
        return toDetail(row, c, weeks.rows)
      },
      c.membership.gymId,
      c.account.id,
    )
    return { program }
  })

  app.patch<{ Params: { id: string } }>('/v1/coach/programs/:id', member, async (request) => {
    const c = caller(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = updateSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const b = body.data
    const program = await deps.db.run(
      async (tx) => {
        const row = await editableProgram(tx, id.data, c)
        if (b.type !== undefined && b.type !== row.type) throw new ApiError('TYPE_LOCKED')
        if (row.archived_at) throw new ApiError('PROGRAM_ARCHIVED')
        const sets: string[] = []
        const values: unknown[] = []
        const set = (column: string, value: unknown) => {
          values.push(value)
          sets.push(`${column} = $${values.length + 1}`)
        }
        if (b.name !== undefined) set('name', b.name)
        if (b.description !== undefined) set('description', b.description ? b.description : null)
        if (b.level !== undefined) set('level', b.level)
        if (b.clientsCanComment !== undefined) set('clients_can_comment', b.clientsCanComment)
        if (b.clientsCanMessageCoach !== undefined) set('clients_can_message_coach', b.clientsCanMessageCoach)
        if (b.clientsCanUploadVideos !== undefined) set('clients_can_upload_videos', b.clientsCanUploadVideos)
        if (b.showPastDays !== undefined) set('show_past_days', b.showPastDays)
        if (b.showUpcomingDays !== undefined) set('show_upcoming_days', b.showUpcomingDays)
      if (b.syncToClients !== undefined) set('sync_to_clients', b.syncToClients)
        if (sets.length > 0)
          await tx.query(`update coach.programs set ${sets.join(', ')} where id = $1`, [id.data, ...values])
        const fresh = await visibleProgram(tx, id.data, c)
        const weeks = await tx.query<{ week_no: number; name: string | null }>(
          'select week_no, name from coach.program_weeks where program_id = $1 order by week_no',
          [id.data],
        )
        return toDetail(fresh, c, weeks.rows)
      },
      c.membership.gymId,
      c.account.id,
    )
    return { program }
  })

  app.post<{ Params: { id: string } }>(
    '/v1/coach/programs/:id/copy',
    { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const c = caller(request)
      const id = uuid.safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      const program = await deps.db.run(
        async (tx) => {
          const source = await visibleProgram(tx, id.data, c)
          const newId = await copyProgram(tx, source, c)
          await auditProgram(tx, c, 'program.copy', newId, {
            from: source.id,
            template: source.gym_id === null,
          })
          const row = await visibleProgram(tx, newId, c)
          const weeks = await tx.query<{ week_no: number; name: string | null }>(
            'select week_no, name from coach.program_weeks where program_id = $1 order by week_no',
            [newId],
          )
          return toDetail(row, c, weeks.rows)
        },
        c.membership.gymId,
        c.account.id,
      )
      void reply.status(201)
      return { program }
    },
  )

  app.post<{ Params: { id: string } }>('/v1/coach/programs/:id/archive', member, async (request, reply) => {
    const c = caller(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    await deps.db.run(
      async (tx) => {
        const row = await editableProgram(tx, id.data, c)
        if (row.archived_at) return
        await tx.query('update coach.programs set archived_at = now() where id = $1', [id.data])
        await auditProgram(tx, c, 'program.archive', id.data, { activeClients: row.active_clients })
      },
      c.membership.gymId,
      c.account.id,
    )
    return reply.status(204).send()
  })

  app.post<{ Params: { id: string } }>('/v1/coach/programs/:id/restore', member, async (request, reply) => {
    const c = caller(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    await deps.db.run(
      async (tx) => {
        const row = await editableProgram(tx, id.data, c)
        if (!row.archived_at) return
        await tx.query('update coach.programs set archived_at = null where id = $1', [id.data])
        await auditProgram(tx, c, 'program.restore', id.data, {})
      },
      c.membership.gymId,
      c.account.id,
    )
    return reply.status(204).send()
  })
}
