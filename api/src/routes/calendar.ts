import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Account, Membership } from '../accounts.ts'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import {
  readExercises,
  resolveWorkout,
  savePatterns,
  writeExercises,
  type WorkoutContent,
} from '../workouts/content.ts'
import { loadProgress } from '../workouts/progress.ts'
import { accessibleClient } from './client-access.ts'

// A client's calendar workouts and rest days (Programs slice P2, CW-ADR-037, spec section 5.8), for the calendar
// screens. Publish rule: a new item is a draft the client cannot see; editing a published item saves to a working
// copy (the `draft` column) that the client does not see until Publish; Discard drops it. Moving and deleting apply
// at once (deleting keeps a tombstone so phones learn it is gone). The database raises the client's plan version on
// every change a client could see (migration 0018). The head coach reaches any client, a coach their own; anyone
// else gets 404. An archived client's calendar is read-only; a workout the client marked done cannot be changed.

const uuid = z.uuid()
const day = z.iso.date()
const MAX_RANGE_DAYS = 62

type RestContent = { coachNote: string | null }
type Draft = ({ kind: 'workout' } & WorkoutContent) | ({ kind: 'rest' } & RestContent)

const restSchema = z.strictObject({ coachNote: z.string().trim().max(1000).nullable().optional() })
const createSchema = z.strictObject({
  day,
  type: z.enum(['workout', 'rest']),
  position: z.number().int().min(0).max(50).optional(),
  content: z.unknown().optional(),
})
const moveSchema = z.strictObject({ day, position: z.number().int().min(0).max(50).optional() })
const copySchema = z
  .strictObject({
    ids: z.array(uuid).min(1).max(50),
    toDay: day.optional(),
    offsetDays: z.number().int().min(-366).max(366).optional(),
  })
  .refine((b) => (b.toDay === undefined) !== (b.offsetDays === undefined))
const rangeSchema = z.strictObject({ from: day, to: day })

type Row = {
  id: string
  day: string
  type: 'workout' | 'rest' | 'meal' | 'lifestyle'
  position: number
  title: string | null
  status: 'planned' | 'done' | 'missed'
  coach_note: string | null
  warmup_text: string | null
  cooldown_text: string | null
  published_at: Date | null
  draft: Draft | null
  deleted_at: Date | null
  updated_at: Date
}
const COLUMNS =
  'id, day::text as day, type, position, title, status, coach_note, warmup_text, cooldown_text, published_at, draft, deleted_at, updated_at'

type Caller = { account: Account; membership: Membership }
function caller(request: { account?: Account | undefined; membership?: Membership | undefined }): Caller {
  const { account, membership } = request
  if (!account || !membership) throw new Error('context missing')
  return { account, membership }
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

function state(row: Row): 'draft' | 'published' | 'changed' {
  if (row.published_at === null) return 'draft'
  return row.draft ? 'changed' : 'published'
}

/** The published content of an item, from its columns and the published exercises. */
async function publishedContent(q: Queryable, row: Row): Promise<Draft> {
  if (row.type === 'rest') return { kind: 'rest', coachNote: row.coach_note }
  return {
    kind: 'workout',
    name: row.title ?? 'Workout',
    coachNote: row.coach_note,
    warmup: row.warmup_text,
    cooldown: row.cooldown_text,
    exercises: await readExercises(q, { kind: 'activity', id: row.id }),
  }
}

/** What the coach sees: the working copy if there is one, else the published content. */
async function coachContent(q: Queryable, row: Row): Promise<Draft> {
  return row.draft ?? (await publishedContent(q, row))
}

async function view(q: Queryable, row: Row) {
  const content = await coachContent(q, row)
  // A workout the client finished on the phone shows as done, by the client app's own rule (workouts/progress.ts).
  // A published workout only: progress exists only for what the client could see.
  const finished = row.published_at !== null && (await loadProgress(q, row))?.done === true
  return {
    id: row.id,
    day: row.day,
    type: row.type,
    position: row.position,
    title: content.kind === 'workout' ? content.name : (row.title ?? 'Rest day'),
    status: finished ? ('done' as const) : row.status,
    state: state(row),
    deleted: row.deleted_at !== null,
    updatedAt: new Date(row.updated_at).toISOString(),
    content,
  }
}

async function resolveContent(q: Queryable, type: 'workout' | 'rest', raw: unknown): Promise<Draft> {
  if (type === 'rest') {
    const r = restSchema.safeParse(raw ?? {})
    if (!r.success) throw new ApiError('VALIDATION_FAILED')
    return { kind: 'rest', coachNote: r.data.coachNote ? r.data.coachNote : null }
  }
  return { kind: 'workout', ...(await resolveWorkout(q, raw)) }
}

export function registerCalendarRoutes(app: FastifyInstance, deps: Deps) {
  const member = { config: { access: 'member' as const } }

  /** Runs work on one client's calendar the caller may reach. `write` refuses an archived client. */
  function onClient<T>(
    c: Caller,
    clientId: string,
    write: boolean,
    work: (q: Queryable) => Promise<T>,
  ): Promise<T> {
    const id = uuid.safeParse(clientId)
    if (!id.success) throw new ApiError('NOT_FOUND')
    return deps.db.run(
      async (q) => {
        const client = await accessibleClient(
          q,
          id.data,
          c.membership.role === 'head_coach' ? null : c.account.id,
        )
        if (write && client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        return work(q)
      },
      c.membership.gymId,
      c.account.id,
    )
  }

  async function item(
    q: Queryable,
    clientId: string,
    itemId: string,
    options: { deleted?: boolean } = {},
  ): Promise<Row> {
    if (!uuid.safeParse(itemId).success) throw new ApiError('NOT_FOUND')
    const row = (
      await q.query<Row>(
        `select ${COLUMNS} from coach.calendar_activities where id = $1 and client_user_id = $2 and type in ('workout', 'rest')
           and (deleted_at is null) = $3`,
        [itemId, clientId, !options.deleted],
      )
    ).rows[0]
    if (!row) throw new ApiError('NOT_FOUND')
    return row
  }

  const notDone = (row: Row) => {
    if (row.status === 'done') throw new ApiError('WORKOUT_DONE')
  }

  async function nextPosition(q: Queryable, clientId: string, onDay: string) {
    const r = (
      await q.query<{ n: number }>(
        'select coalesce(max(position) + 1, 0)::int as n from coach.calendar_activities where client_user_id = $1 and day = $2 and deleted_at is null',
        [clientId, onDay],
      )
    ).rows[0]
    return r?.n ?? 0
  }

  /** Makes the working copy the published content. */
  async function publish(q: Queryable, c: Caller, row: Row) {
    if (row.published_at !== null && !row.draft) return
    const content = await coachContent(q, row)
    if (content.kind === 'workout') {
      // The activity first, then its exercises: the activity's own version trigger raises the client's plan version,
      // and the exercise triggers (migration 0020) then see it was already raised in this transaction.
      await q.query(
        'update coach.calendar_activities set title = $2, coach_note = $3, warmup_text = $4, cooldown_text = $5, draft = null, published_at = now() where id = $1',
        [row.id, content.name, content.coachNote, content.warmup, content.cooldown],
      )
      await writeExercises(q, c.membership.gymId, { kind: 'activity', id: row.id }, content)
    } else {
      await q.query(
        "update coach.calendar_activities set title = 'Rest day', coach_note = $2, draft = null, published_at = now() where id = $1",
        [row.id, content.coachNote],
      )
    }
  }

  app.get<{ Params: { clientId: string } }>(
    '/v1/coach/clients/:clientId/calendar',
    member,
    async (request) => {
      const c = caller(request)
      const range = rangeSchema.safeParse(request.query)
      if (!range.success) throw new ApiError('VALIDATION_FAILED')
      const span = daysBetween(range.data.from, range.data.to)
      if (span < 0 || span > MAX_RANGE_DAYS) throw new ApiError('VALIDATION_FAILED')
      return onClient(c, request.params.clientId, false, async (q) => {
        const rows = await q.query<Row>(
          `select ${COLUMNS} from coach.calendar_activities
          where client_user_id = $1 and day between $2 and $3 and deleted_at is null and type in ('workout', 'rest')
          order by day, position, created_at`,
          [request.params.clientId, range.data.from, range.data.to],
        )
        const items = []
        for (const row of rows.rows) items.push(await view(q, row))
        return { items }
      })
    },
  )

  app.post<{ Params: { clientId: string } }>(
    '/v1/coach/clients/:clientId/calendar',
    member,
    async (request, reply) => {
      const c = caller(request)
      const body = createSchema.safeParse(request.body)
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      const created = await onClient(c, request.params.clientId, true, async (q) => {
        const content = await resolveContent(
          q,
          body.data.type,
          body.data.content ?? (body.data.type === 'rest' ? {} : undefined),
        )
        if (content.kind === 'workout') await savePatterns(q, c.membership.gymId, content, body.data.content)
        const position = body.data.position ?? (await nextPosition(q, request.params.clientId, body.data.day))
        const row = (
          await q.query<Row>(
            `insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, published_at, draft, created_by_user_id)
           values ($1, $2, $3, $4, $5, $6, null, $7::jsonb, $8) returning ${COLUMNS}`,
            [
              c.membership.gymId,
              request.params.clientId,
              body.data.day,
              body.data.type,
              position,
              content.kind === 'workout' ? content.name : 'Rest day',
              JSON.stringify(content),
              c.account.id,
            ],
          )
        ).rows[0]
        if (!row) throw new Error('insert returned nothing')
        return view(q, row)
      })
      void reply.status(201)
      return { item: created }
    },
  )

  app.get<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id',
    member,
    async (request) => {
      const c = caller(request)
      return onClient(c, request.params.clientId, false, async (q) => ({
        item: await view(q, await item(q, request.params.clientId, request.params.id)),
      }))
    },
  )

  app.put<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id',
    member,
    async (request) => {
      const c = caller(request)
      return onClient(c, request.params.clientId, true, async (q) => {
        // A workout the client has done can still be edited (CW-ADR-037, point 8): the client's results are in the
        // phone's own tables, so changing the plan never changes what they logged.
        const row = await item(q, request.params.clientId, request.params.id)
        const content = await resolveContent(q, row.type === 'rest' ? 'rest' : 'workout', request.body)
        if (content.kind === 'workout') await savePatterns(q, c.membership.gymId, content, request.body)
        // A never-published item may also change its title column (the client cannot see it); a published one keeps
        // its published title until Publish.
        const fresh = (
          await q.query<Row>(
            `update coach.calendar_activities set draft = $2::jsonb, coach_edited_at = case when program_day_id is not null then now() else coach_edited_at end${row.published_at === null ? ', title = $3' : ''} where id = $1 returning ${COLUMNS}`,
            row.published_at === null
              ? [row.id, JSON.stringify(content), content.kind === 'workout' ? content.name : 'Rest day']
              : [row.id, JSON.stringify(content)],
          )
        ).rows[0]
        if (!fresh) throw new ApiError('NOT_FOUND')
        return { item: await view(q, fresh) }
      })
    },
  )

  app.post<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/publish',
    member,
    async (request) => {
      const c = caller(request)
      return onClient(c, request.params.clientId, true, async (q) => {
        await publish(q, c, await item(q, request.params.clientId, request.params.id))
        return { item: await view(q, await item(q, request.params.clientId, request.params.id)) }
      })
    },
  )

  app.post<{ Params: { clientId: string } }>(
    '/v1/coach/clients/:clientId/calendar/publish',
    member,
    async (request) => {
      const c = caller(request)
      const range = rangeSchema.safeParse(request.body)
      if (!range.success) throw new ApiError('VALIDATION_FAILED')
      const span = daysBetween(range.data.from, range.data.to)
      if (span < 0 || span > MAX_RANGE_DAYS) throw new ApiError('VALIDATION_FAILED')
      return onClient(c, request.params.clientId, true, async (q) => {
        const rows = await q.query<Row>(
          `select ${COLUMNS} from coach.calendar_activities
          where client_user_id = $1 and day between $2 and $3 and deleted_at is null and type in ('workout', 'rest')
            and (published_at is null or draft is not null)
          order by day, position`,
          [request.params.clientId, range.data.from, range.data.to],
        )
        for (const row of rows.rows) await publish(q, c, row)
        return { published: rows.rows.length }
      })
    },
  )

  app.post<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/discard',
    member,
    async (request) => {
      const c = caller(request)
      return onClient(c, request.params.clientId, true, async (q) => {
        const row = await item(q, request.params.clientId, request.params.id)
        if (row.published_at === null) throw new ApiError('NEVER_PUBLISHED')
        const fresh = (
          await q.query<Row>(
            `update coach.calendar_activities set draft = null where id = $1 returning ${COLUMNS}`,
            [row.id],
          )
        ).rows[0]
        if (!fresh) throw new ApiError('NOT_FOUND')
        return { item: await view(q, fresh) }
      })
    },
  )

  app.post<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/move',
    member,
    async (request) => {
      const c = caller(request)
      const body = moveSchema.safeParse(request.body)
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      return onClient(c, request.params.clientId, true, async (q) => {
        const row = await item(q, request.params.clientId, request.params.id)
        notDone(row)
        const position =
          body.data.position ??
          (body.data.day === row.day
            ? row.position
            : await nextPosition(q, request.params.clientId, body.data.day))
        // make room at the target place
        await q.query(
          'update coach.calendar_activities set position = position + 1 where client_user_id = $1 and day = $2 and position >= $3 and id <> $4 and deleted_at is null',
          [request.params.clientId, body.data.day, position, row.id],
        )
        const fresh = (
          await q.query<Row>(
            `update coach.calendar_activities set day = $2, position = $3, coach_edited_at = case when program_day_id is not null then now() else coach_edited_at end, moved_from_day = case when day <> $2::date then day else moved_from_day end
            where id = $1 returning ${COLUMNS}`,
            [row.id, body.data.day, position],
          )
        ).rows[0]
        if (!fresh) throw new ApiError('NOT_FOUND')
        return { item: await view(q, fresh) }
      })
    },
  )

  app.post<{ Params: { clientId: string } }>(
    '/v1/coach/clients/:clientId/calendar/copy',
    member,
    async (request, reply) => {
      const c = caller(request)
      const body = copySchema.safeParse(request.body)
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      const items = await onClient(c, request.params.clientId, true, async (q) => {
        const out = []
        for (const id of body.data.ids) {
          const row = await item(q, request.params.clientId, id)
          const target = body.data.toDay ?? addDays(row.day, body.data.offsetDays ?? 0)
          const content = await coachContent(q, row)
          const copy = (
            await q.query<Row>(
              `insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, published_at, draft, created_by_user_id)
             values ($1, $2, $3, $4, $5, $6, null, $7::jsonb, $8) returning ${COLUMNS}`,
              [
                c.membership.gymId,
                request.params.clientId,
                target,
                row.type,
                await nextPosition(q, request.params.clientId, target),
                content.kind === 'workout' ? content.name : 'Rest day',
                JSON.stringify(content),
                c.account.id,
              ],
            )
          ).rows[0]
          if (copy) out.push(await view(q, copy))
        }
        return out
      })
      void reply.status(201)
      return { items }
    },
  )

  app.delete<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id',
    member,
    async (request, reply) => {
      const c = caller(request)
      await onClient(c, request.params.clientId, true, async (q) => {
        const row = await item(q, request.params.clientId, request.params.id)
        notDone(row)
        await q.query('update coach.calendar_activities set deleted_at = now(), coach_edited_at = case when program_day_id is not null then now() else coach_edited_at end where id = $1', [row.id])
      })
      return reply.status(204).send()
    },
  )

  app.post<{ Params: { clientId: string; id: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/restore',
    member,
    async (request) => {
      const c = caller(request)
      return onClient(c, request.params.clientId, true, async (q) => {
        const row = await item(q, request.params.clientId, request.params.id, { deleted: true })
        const fresh = (
          await q.query<Row>(
            `update coach.calendar_activities set deleted_at = null where id = $1 returning ${COLUMNS}`,
            [row.id],
          )
        ).rows[0]
        if (!fresh) throw new ApiError('NOT_FOUND')
        return { item: await view(q, fresh) }
      })
    },
  )
}
