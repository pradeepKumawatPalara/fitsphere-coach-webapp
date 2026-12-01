import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// Calendar entries of a client: create (workout shell or rest day), edit, move, copy, delete (task D05.4, "ours"
// part). The exercises, sets and supersets inside a workout are Developer 3's workout API; copying a workout here
// copies whatever it holds. Rules:
//  - the head coach reaches any client of the gym, a coach only their own; anyone else gets the usual 404;
//  - an archived client's calendar is read only;
//  - an entry the client already finished (status done) is never changed, moved or deleted (ENTRY_LOCKED), so a
//    client's log is not lost; a missed one can be moved, which keeps the day it came from;
//  - a new workout is a draft (published_at null) until it is published through the calendar API of CW-ADR-037
//    (routes/calendar.ts, which owns drafts and Publish); a rest day has nothing to build, so it is published at once;
//    a copy keeps the draft or published state of its source;
//  - the audit row records the action and the day, never the note text.

const uuid = z.uuid()
const day = z.iso.date()
const title = z.string().trim().min(1).max(80)
const note = z.string().trim().min(1).max(1000)

const createSchema = z.strictObject({
  day,
  type: z.enum(['workout', 'rest']),
  title: title.optional(),
  coachNote: note.optional(),
})
// null clears a value, a missing key leaves it as it is
const patchSchema = z
  .strictObject({
    title: title.nullable().optional(),
    coachNote: note.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined))
const targetSchema = z.strictObject({ day })
const bulkSchema = z
  .strictObject({ action: z.enum(['move', 'copy', 'delete']), ids: z.array(uuid).min(1).max(100), day: day.optional() })
  .refine((v) => (v.action === 'delete') === (v.day === undefined))
// "Copy day" and "Copy week": the entries of one day, or of seven days from a start day, land from `toDay` on, keeping their spacing
const copyDaysSchema = z.strictObject({ fromDay: day, days: z.union([z.literal(1), z.literal(7)]), toDay: day })

type Entry = {
  id: string
  day: string
  type: string
  position: number
  title: string | null
  status: 'planned' | 'done' | 'missed'
  moved_from_day: string | null
  coach_note: string | null
  published_at: Date | null
}

const COLUMNS = `a.id::text as id, a.day::text as day, a.type, a.position, a.title, a.status, a.moved_from_day::text as moved_from_day,
                 a.coach_note, a.published_at`

const view = (e: Entry) => ({
  id: e.id,
  day: e.day,
  type: e.type,
  position: e.position,
  title: e.title,
  status: e.status,
  movedFromDay: e.moved_from_day,
  coachNote: e.coach_note,
  published: e.published_at !== null,
})

async function nextPosition(q: Queryable, clientId: string, onDay: string): Promise<number> {
  const row = (await q.query<{ n: number }>('select coalesce(max(position) + 1, 0)::int as n from coach.calendar_activities where client_user_id = $1 and day = $2::date', [clientId, onDay])).rows[0]
  return row?.n ?? 0
}

async function loadEntry(q: Queryable, clientId: string, entryId: string): Promise<Entry> {
  const row = (await q.query<Entry>(`select ${COLUMNS} from coach.calendar_activities a where a.id = $1 and a.client_user_id = $2 for update`, [entryId, clientId])).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return row
}

/** Moves one entry to the end of another day. The day it was first planned for is kept across several moves; moving it back clears the mark. */
async function moveRow(q: Queryable, clientId: string, entryId: string, toDay: string): Promise<void> {
  await q.query(
    `update coach.calendar_activities
        set day = $3::date, position = $4,
            moved_from_day = case when coalesce(moved_from_day, day) = $3::date then null else coalesce(moved_from_day, day) end
      where id = $1 and client_user_id = $2`,
    [entryId, clientId, toDay, await nextPosition(q, clientId, toDay)],
  )
}

/** Copies one entry, with its exercises and sets, to the end of a day. The copy is a fresh plan: not done, not moved, not tied to a program training. */
async function duplicateRow(q: Queryable, clientId: string, sourceId: string, toDay: string, byUserId: string): Promise<string> {
  const made = (
    await q.query<{ id: string }>(
      `insert into coach.calendar_activities
         (gym_id, client_user_id, day, type, position, title, coach_note, workout_template_id, created_by_user_id, published_at)
       select gym_id, client_user_id, $3::date, type, $4, title, coach_note, workout_template_id, $5, published_at
         from coach.calendar_activities where id = $1 and client_user_id = $2
       returning id::text as id`,
      [sourceId, clientId, toDay, await nextPosition(q, clientId, toDay), byUserId],
    )
  ).rows[0]
  if (!made) throw new ApiError('NOT_FOUND')
  const exercises = (await q.query<{ id: string }>('select id::text as id from coach.workout_exercises where activity_id = $1 order by position', [sourceId])).rows
  for (const e of exercises) {
    const copy = (
      await q.query<{ id: string }>(
        `insert into coach.workout_exercises
           (gym_id, activity_id, position, label, block, exercise_code, custom_exercise_id, exercise_name, superset_group, coach_note, demo_video_url)
         select gym_id, $2, position, label, block, exercise_code, custom_exercise_id, exercise_name, superset_group, coach_note, demo_video_url
           from coach.workout_exercises where id = $1
         returning id::text as id`,
        [e.id, made.id],
      )
    ).rows[0]
    if (!copy) throw new Error('exercise copy missing')
    await q.query(
      `insert into coach.exercise_sets
         (gym_id, workout_exercise_id, position, reps, weight_grams, tempo, rpe, rest_seconds, duration_seconds, distance_metres, per_side, note)
       select gym_id, $2, position, reps, weight_grams, tempo, rpe, rest_seconds, duration_seconds, distance_metres, per_side, note
         from coach.exercise_sets where workout_exercise_id = $1`,
      [e.id, copy.id],
    )
  }
  return made.id
}

const DAY_MS = 86_400_000
const addDaysTo = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)

export function registerClientCalendarEntryRoutes(app: FastifyInstance, deps: Deps) {
  const ctx = (request: { account?: { id: string } | undefined; membership?: { gymId: string; role: string } | undefined }) => {
    if (!request.account || !request.membership) throw new Error('context missing')
    return { account: request.account, membership: request.membership }
  }
  const base = '/v1/coach/clients/:id/calendar/entries'

  app.post<{ Params: { id: string } }>(base, { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const parsed = createSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const v = parsed.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const entry = await deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        const made = await tx.query<{ id: string }>(
          `insert into coach.calendar_activities
             (gym_id, client_user_id, day, type, position, title, coach_note, created_by_user_id, published_at)
           values ($1, $2, $3::date, $4, $5, $6, $7, $8, case when $4 = 'rest' then now() end)
           returning id::text as id`,
          [membership.gymId, id.data, v.day, v.type, await nextPosition(tx, id.data, v.day), v.title ?? null, v.coachNote ?? null, account.id],
        )
        await audit(tx, membership.gymId, account.id, 'calendar.entry.add', id.data, { day: v.day, type: v.type })
        return (await tx.query<Entry>(`select ${COLUMNS} from coach.calendar_activities a where a.id = $1`, [made.rows[0]?.id])).rows[0]
      },
      membership.gymId,
      account.id,
    )
    if (!entry) throw new Error('entry missing')
    void reply.status(201)
    return { entry: view(entry) }
  })

  app.patch<{ Params: { id: string; entryId: string } }>(`${base}/:entryId`, { config: { access: 'member' } }, async (request) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    const entryId = uuid.safeParse(request.params.entryId)
    if (!id.success || !entryId.success) throw new ApiError('NOT_FOUND')
    const parsed = patchSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const v = parsed.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const entry = await deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        const current = await loadEntry(tx, id.data, entryId.data)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        if (current.status === 'done') throw new ApiError('ENTRY_LOCKED')
        // a field that is not in the request keeps its value; one set to null is cleared
        await tx.query(
          `update coach.calendar_activities set
              title = case when $3::boolean then $4 else title end,
              coach_note = case when $5::boolean then $6 else coach_note end
            where id = $1 and client_user_id = $2`,
          [
            entryId.data, id.data,
            v.title !== undefined, v.title ?? null,
            v.coachNote !== undefined, v.coachNote ?? null,
          ],
        )
        await audit(tx, membership.gymId, account.id, 'calendar.entry.edit', id.data, { day: current.day, type: current.type })
        return (await tx.query<Entry>(`select ${COLUMNS} from coach.calendar_activities a where a.id = $1`, [entryId.data])).rows[0]
      },
      membership.gymId,
      account.id,
    )
    if (!entry) throw new ApiError('NOT_FOUND')
    return { entry: view(entry) }
  })

  app.post<{ Params: { id: string; entryId: string } }>(`${base}/:entryId/move`, { config: { access: 'member' } }, async (request) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    const entryId = uuid.safeParse(request.params.entryId)
    if (!id.success || !entryId.success) throw new ApiError('NOT_FOUND')
    const parsed = targetSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const entry = await deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        const current = await loadEntry(tx, id.data, entryId.data)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        if (current.status === 'done') throw new ApiError('ENTRY_LOCKED')
        if (current.day !== parsed.data.day) {
          await moveRow(tx, id.data, entryId.data, parsed.data.day)
          await audit(tx, membership.gymId, account.id, 'calendar.entry.move', id.data, { from: current.day, to: parsed.data.day })
        }
        return (await tx.query<Entry>(`select ${COLUMNS} from coach.calendar_activities a where a.id = $1`, [entryId.data])).rows[0]
      },
      membership.gymId,
      account.id,
    )
    if (!entry) throw new ApiError('NOT_FOUND')
    return { entry: view(entry) }
  })

  app.post<{ Params: { id: string; entryId: string } }>(`${base}/:entryId/copy`, { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    const entryId = uuid.safeParse(request.params.entryId)
    if (!id.success || !entryId.success) throw new ApiError('NOT_FOUND')
    const parsed = targetSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const entry = await deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        const source = await loadEntry(tx, id.data, entryId.data)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        const madeId = await duplicateRow(tx, id.data, entryId.data, parsed.data.day, account.id)
        await audit(tx, membership.gymId, account.id, 'calendar.entry.copy', id.data, { from: source.day, to: parsed.data.day })
        return (await tx.query<Entry>(`select ${COLUMNS} from coach.calendar_activities a where a.id = $1`, [madeId])).rows[0]
      },
      membership.gymId,
      account.id,
    )
    if (!entry) throw new Error('entry missing')
    void reply.status(201)
    return { entry: view(entry) }
  })

  app.delete<{ Params: { id: string; entryId: string } }>(`${base}/:entryId`, { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    const entryId = uuid.safeParse(request.params.entryId)
    if (!id.success || !entryId.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    await deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        const current = await loadEntry(tx, id.data, entryId.data)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        if (current.status === 'done') throw new ApiError('ENTRY_LOCKED')
        await tx.query('delete from coach.calendar_activities where id = $1 and client_user_id = $2', [entryId.data, id.data])
        await audit(tx, membership.gymId, account.id, 'calendar.entry.remove', id.data, { day: current.day, type: current.type })
      },
      membership.gymId,
      account.id,
    )
    return reply.status(204).send()
  })

  // Several entries at once (the selection on the calendar): move or copy them to one day, or delete them. All or nothing.
  app.post<{ Params: { id: string } }>(`${base}/bulk`, { config: { access: 'member' } }, async (request) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const parsed = bulkSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const { action, day: toDay } = parsed.data
    const ids = [...new Set(parsed.data.ids)]
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    return deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        const found = (
          await tx.query<Entry>(
            `select ${COLUMNS} from coach.calendar_activities a where a.id = any($1::uuid[]) and a.client_user_id = $2 order by a.day, a.position, a.created_at for update`,
            [ids, id.data],
          )
        ).rows
        if (found.length !== ids.length) throw new ApiError('NOT_FOUND')
        if (action !== 'copy' && found.some((e) => e.status === 'done')) throw new ApiError('ENTRY_LOCKED')
        const made: string[] = []
        if (action === 'delete') await tx.query('delete from coach.calendar_activities where id = any($1::uuid[]) and client_user_id = $2', [ids, id.data])
        else if (toDay) {
          for (const e of found) {
            if (action === 'move') {
              if (e.day !== toDay) await moveRow(tx, id.data, e.id, toDay)
            } else made.push(await duplicateRow(tx, id.data, e.id, toDay, account.id))
          }
        }
        await audit(tx, membership.gymId, account.id, `calendar.entries.${action}`, id.data, { count: found.length, ...(toDay ? { to: toDay } : {}) })
        // the new entries of a copy, so the screen can offer Undo
        return { count: found.length, ids: made }
      },
      membership.gymId,
      account.id,
    )
  })

  app.post<{ Params: { id: string } }>(`${base}/copy-days`, { config: { access: 'member' } }, async (request) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const parsed = copyDaysSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const { fromDay, days, toDay } = parsed.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    return deps.db.run(
      async (tx) => {
        const client = await accessibleClient(tx, id.data, onlyMine)
        if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        // every source entry is read before any copy is made, so copying onto overlapping days never copies a copy
        const source = (
          await tx.query<{ id: string; day: string }>(
            `select a.id::text as id, a.day::text as day from coach.calendar_activities a
              where a.client_user_id = $1 and a.day between $2::date and $3::date order by a.day, a.position, a.created_at`,
            [id.data, fromDay, addDaysTo(fromDay, days - 1)],
          )
        ).rows
        const offset = Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY_MS)
        const made: string[] = []
        for (const e of source) made.push(await duplicateRow(tx, id.data, e.id, addDaysTo(e.day, offset), account.id))
        await audit(tx, membership.gymId, account.id, days === 1 ? 'calendar.day.copy' : 'calendar.week.copy', id.data, { from: fromDay, to: toDay, count: source.length })
        return { count: source.length, ids: made }
      },
      membership.gymId,
      account.id,
    )
  })
}
