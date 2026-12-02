import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient } from './client-access.ts'

// The Dashboard's "Today's to-do", manual tasks (task D09.3, spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md
// sections 5.1 and 7.1). A task belongs to the person who added it: nobody else sees or changes it, the head coach
// included, and any other person's task answers the same 404 as an unknown id. Tasks are the coach's own notes, so
// they write no audit row and are not touchpoints. Automatic tasks ("Program ending soon") join this with slice S6.
//
//   GET    /v1/coach/dashboard/tasks?status=todo|done   the caller's tasks of that status, and both counts
//   POST   /v1/coach/dashboard/tasks                    add one (also how Undo puts a deleted task back)
//   PATCH  /v1/coach/dashboard/tasks/:id                edit text, due date or client
//   DELETE /v1/coach/dashboard/tasks/:id                delete one; answers the task so Undo can add it back
//   POST   /v1/coach/dashboard/tasks/status             Mark as done / Move back to To do, many at once

export const MAX_OPEN_TASKS = 500
export const DONE_WINDOW_DAYS = 7
const MAX_IDS = 100

const idSchema = z.uuid()
const text = z.string().trim().min(1).max(300)
const dueDate = z.iso.date().nullable()
const clientId = z.uuid().nullable()

const listSchema = z.object({
  status: z.enum(['todo', 'done']).default('todo'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
})
const addSchema = z.strictObject({ text, dueDate: dueDate.optional(), clientId: clientId.optional(), done: z.boolean().optional() })
const editSchema = z
  .strictObject({ text: text.optional(), dueDate: dueDate.optional(), clientId: clientId.optional() })
  .refine((v) => v.text !== undefined || v.dueDate !== undefined || v.clientId !== undefined)
const statusSchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(MAX_IDS).refine((ids) => new Set(ids).size === ids.length),
  done: z.boolean(),
})

type TaskRow = {
  id: string
  text: string
  due_date: string | null
  status: 'todo' | 'done'
  done_at: Date | null
  created_at: Date
  client_user_id: string | null
  client_name: string | null
  client_visible: boolean
}

/**
 * The caller's tasks with what the row may show about its client: the name only while the caller can still see
 * that client (active, and theirs unless they are the head coach). A client moved away or archived shows as a
 * former client, with no id or name.
 */
const TASK_SELECT = `select t.id, t.text, t.due_date::text as due_date, t.status, t.done_at, t.created_at,
       t.client_user_id::text as client_user_id, n.name as client_name,
       (c.status = 'active' and ($2::uuid is null or lk.coach_user_id = $2)) as client_visible
  from coach.coach_tasks t
  left join coach.gym_clients c on c.gym_id = t.gym_id and c.client_user_id = t.client_user_id
  left join lateral (
    select l.coach_user_id from coach.client_links l
    where l.client_user_id = t.client_user_id and l.status = 'active'
    order by l.started_at desc limit 1
  ) lk on true
  left join coach_read.client_names n on n.client_user_id = t.client_user_id`

function toTask(r: TaskRow) {
  const visible = r.client_user_id !== null && r.client_visible === true
  return {
    id: r.id,
    kind: 'manual' as const,
    text: r.text,
    dueDate: r.due_date,
    client: visible && r.client_user_id ? { userId: r.client_user_id, name: r.client_name } : null,
    formerClient: r.client_user_id !== null && !visible,
    status: r.status,
    doneAt: r.done_at ? new Date(r.done_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }
}

async function loadTask(q: Queryable, id: string, ownerId: string, onlyMine: string | null) {
  const row = (await q.query<TaskRow>(`${TASK_SELECT} where t.id = $1 and t.coach_user_id = $3`, [id, onlyMine, ownerId])).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return toTask(row)
}

/** A client named on a task must be an active client the caller can see; anything else is the same 404. */
async function checkClient(q: Queryable, id: string, onlyMine: string | null) {
  const client = await accessibleClient(q, id, onlyMine)
  if (client.status !== 'active') throw new ApiError('NOT_FOUND')
}

export function registerDashboardTaskRoutes(app: FastifyInstance, deps: Deps) {
  const clock = () => (deps.now ?? (() => new Date()))()

  app.get('/v1/coach/dashboard/tasks', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = listSchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { status, limit, offset } = query.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const since = new Date(clock().getTime() - DONE_WINDOW_DAYS * 86_400_000)

    const result = await deps.db.run(async (tx) => {
      // To do: overdue first, then by due date, then those with no due date; ties newest first (spec 5.1).
      // Done: done in the last 7 days, newest first.
      // TASK_SELECT reads $2 (onlyMine). Postgres needs every parameter used, so only Done passes the window.
      const rows =
        status === 'todo'
          ? await tx.query<TaskRow>(
              `${TASK_SELECT} where t.coach_user_id = $1 and t.status = 'todo'
               order by t.due_date asc nulls last, t.created_at desc, t.id limit $3 offset $4`,
              [account.id, onlyMine, limit, offset],
            )
          : await tx.query<TaskRow>(
              `${TASK_SELECT} where t.coach_user_id = $1 and t.status = 'done' and t.done_at >= $3
               order by t.done_at desc, t.id limit $4 offset $5`,
              [account.id, onlyMine, since, limit, offset],
            )
      const counts = (
        await tx.query<{ todo: number; done: number }>(
          `select (count(*) filter (where status = 'todo'))::int as todo,
                  (count(*) filter (where status = 'done' and done_at >= $2))::int as done
             from coach.coach_tasks where coach_user_id = $1`,
          [account.id, since],
        )
      ).rows[0] ?? { todo: 0, done: 0 }
      return { tasks: rows.rows.map(toTask), counts, total: status === 'todo' ? counts.todo : counts.done }
    }, membership.gymId, account.id)
    // tasks may name clients: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return result
  })

  app.post('/v1/coach/dashboard/tasks', { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const body = addSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const { text: t, dueDate: due, clientId: client, done } = body.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id

    return deps.db.run(async (tx) => {
      if (client) await checkClient(tx, client, onlyMine)
      if (!done) {
        const open = (await tx.query<{ n: number }>("select count(*)::int as n from coach.coach_tasks where coach_user_id = $1 and status = 'todo'", [account.id])).rows[0]?.n ?? 0
        if (open >= MAX_OPEN_TASKS) throw new ApiError('VALIDATION_FAILED')
      }
      const id = (
        await tx.query<{ id: string }>(
          `insert into coach.coach_tasks (gym_id, coach_user_id, client_user_id, text, due_date, status, done_at)
           values ($1, $2, $3, $4, $5, $6, case when $6 = 'done' then now() end) returning id`,
          [membership.gymId, account.id, client ?? null, t, due ?? null, done ? 'done' : 'todo'],
        )
      ).rows[0]?.id
      if (!id) throw new Error('task not saved')
      return loadTask(tx, id, account.id, onlyMine)
    }, membership.gymId, account.id)
  })

  app.patch<{ Params: { id: string } }>('/v1/coach/dashboard/tasks/:id', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = editSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const patch = body.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id

    return deps.db.run(async (tx) => {
      await loadTask(tx, id.data, account.id, onlyMine) // the caller's own task, or 404
      if (patch.clientId) await checkClient(tx, patch.clientId, onlyMine)
      const sets: string[] = []
      const values: unknown[] = [id.data, account.id]
      const set = (column: string, value: unknown) => {
        values.push(value)
        sets.push(`${column} = $${values.length}`)
      }
      if (patch.text !== undefined) set('text', patch.text)
      if (patch.dueDate !== undefined) set('due_date', patch.dueDate)
      if (patch.clientId !== undefined) set('client_user_id', patch.clientId)
      await tx.query(`update coach.coach_tasks set ${sets.join(', ')} where id = $1 and coach_user_id = $2`, values)
      return loadTask(tx, id.data, account.id, onlyMine)
    }, membership.gymId, account.id)
  })

  app.delete<{ Params: { id: string } }>('/v1/coach/dashboard/tasks/:id', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id

    return deps.db.run(async (tx) => {
      const task = await loadTask(tx, id.data, account.id, onlyMine)
      await tx.query('delete from coach.coach_tasks where id = $1 and coach_user_id = $2', [id.data, account.id])
      return task
    }, membership.gymId, account.id)
  })

  app.post('/v1/coach/dashboard/tasks/status', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const body = statusSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const { ids, done } = body.data

    return deps.db.run(async (tx) => {
      const changed = await tx.query<{ id: string }>(
        `update coach.coach_tasks
            set status = $3, done_at = case when $3 = 'done' then coalesce(done_at, now()) end
          where id = any($1::uuid[]) and coach_user_id = $2 returning id`,
        [ids, account.id, done ? 'done' : 'todo'],
      )
      // one id that is not the caller's: nothing changes (the transaction rolls back) and the answer is 404
      if (changed.rows.length !== ids.length) throw new ApiError('NOT_FOUND')
      return { updated: changed.rows.length }
    }, membership.gymId, account.id)
  })
}
