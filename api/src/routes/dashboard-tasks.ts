import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { programEnding, programEndingText } from '../compliance/program-ending.ts'
import { addDays, toDay } from '../compliance/dates.ts'
import { dayStartInstant, periodRange, type PeriodRange } from '../compliance/period.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import type { AlertKey } from '../compliance/alerts.ts'
import { accessibleClient } from './client-access.ts'
import { rangeAlertClients } from './dashboard.ts'
import { rangeFields, rangeOf } from './date-range.ts'

// The Dashboard's "This week's to-do" (task D09.3, spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md sections
// 5.1, 5.2 and 7.1; decision CW-ADR-044).
//
// Manual tasks belong to the person who added them: nobody else sees or changes them, the head coach included, and
// any other person's task answers the same 404 as an unknown id. They write no audit row and are not touchpoints.
//
// Automatic tasks are worked out each time the list loads, so they leave the list by themselves once fixed. The MVP
// has one, "Program ending soon" (compliance/program-ending.ts), keyed `program_ending:<training id>`. Marking one
// done stores, for that person only, a hidden row in coach.coach_tasks with `automatic = true`, the key as its text
// and status 'done' (no new column: decided 2 Dec 2026). Manual-task queries always skip those rows.
//
// The To do list holds this week's work (Dashboard owner, 4 Dec 2026): tasks due by the last day of the gym's
// current week, overdue ones included so nothing open is lost, and tasks with no due date. A task due after this
// week appears when its week comes. Done keeps its own last-7-days window.
//
//   GET    /v1/coach/dashboard/tasks?status=todo|done&coaches=   the caller's tasks of that status, and both counts
//   POST   /v1/coach/dashboard/tasks                             add a manual task (also how Undo puts one back)
//   PATCH  /v1/coach/dashboard/tasks/:id                         edit a manual task's text, due date or client
//   DELETE /v1/coach/dashboard/tasks/:id                         delete a manual task; answers it for Undo
//   POST   /v1/coach/dashboard/tasks/status                      Mark as done / Move back to To do, many at once

export const MAX_OPEN_TASKS = 500
export const DONE_WINDOW_DAYS = 7
const MAX_IDS = 100
const DEFAULT_ZONE = 'Asia/Kolkata'

const idSchema = z.uuid()
const text = z.string().trim().min(1).max(300)
const dueDate = z.iso.date().nullable()
const clientId = z.uuid().nullable()
const autoKey = z.string().regex(/^(program_ending:[0-9a-f-]{36}|follow_up:[a-z_]+:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2})$/)

const commaList = z
  .string()
  .max(2000)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))

const listSchema = z.object({
  status: z.enum(['todo', 'done']).default('todo'),
  /** The "Showing" switcher: narrows the automatic tasks (never the person's manual ones). */
  coaches: commaList.pipe(z.array(z.uuid()).max(50)).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  /** The Dashboard's date range (CW-ADR-054), both days or neither (then: this week). */
  ...rangeFields,
})
const addSchema = z.strictObject({ text, dueDate: dueDate.optional(), clientId: clientId.optional(), done: z.boolean().optional() })
const editSchema = z
  .strictObject({ text: text.optional(), dueDate: dueDate.optional(), clientId: clientId.optional() })
  .refine((v) => v.text !== undefined || v.dueDate !== undefined || v.clientId !== undefined)
const statusSchema = z.strictObject({
  ids: z
    .array(z.union([z.uuid(), autoKey]))
    .min(1)
    .max(MAX_IDS)
    .refine((ids) => new Set(ids).size === ids.length),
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
 * The caller's manual tasks with what the row may show about its client: the name only while the caller can still
 * see that client (active, and theirs unless they are the head coach). A client moved away or archived shows as a
 * former client, with no id or name. `t.automatic = false` keeps the hidden "marked done" rows of automatic tasks out.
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
  const row = (await q.query<TaskRow>(`${TASK_SELECT} where t.id = $1 and t.coach_user_id = $3 and t.automatic = false`, [id, onlyMine, ownerId])).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return toTask(row)
}

/** A client named on a task must be an active client the caller can see; anything else is the same 404. */
async function checkClient(q: Queryable, id: string, onlyMine: string | null) {
  const client = await accessibleClient(q, id, onlyMine)
  if (client.status !== 'active') throw new ApiError('NOT_FOUND')
}

type AutoTask = {
  id: string
  kind: 'program_ending' | 'follow_up'
  text: string
  dueDate: string
  /** The client of a program-ending task; null for a follow-up task, which covers a group of clients. */
  client: { userId: string; name: string | null } | null
  formerClient: false
  status: 'todo' | 'done'
  doneAt: string | null
  createdAt: string
}

type TrainingRow = {
  training: string
  client: string
  client_name: string | null
  program: string
  type: 'standard' | 'live'
  weeks: number
  start_date: string
  start_from_day: number
  zone: string | null
}

/**
 * The "Program ending soon" tasks for the clients the caller can see now (the head coach: the gym, narrowed by
 * "Showing"; a coach: their own): active trainings of active clients with training switched on. The rule itself is
 * compliance/program-ending.ts; the end day is the Programs tab's lastDate().
 */
async function programEndingTasks(q: Queryable, onlyMine: string | null, coaches: string[] | null, now: Date): Promise<Array<Omit<AutoTask, 'status' | 'doneAt'>>> {
  const rows = (
    await q.query<TrainingRow>(
      `select t.id::text as training, t.client_user_id::text as client, n.name as client_name, p.name as program, p.type,
              (select count(*)::int from coach.program_weeks w where w.program_id = p.id) as weeks,
              t.start_date::text as start_date, t.start_from_day, coalesce(c.time_zone, g.timezone) as zone
         from coach.trainings t
         join coach.programs p on p.id = t.program_id
         join coach.gym_clients c on c.gym_id = t.gym_id and c.client_user_id = t.client_user_id
         join coach.gyms g on g.id = c.gym_id
         left join lateral (
           select l.coach_user_id from coach.client_links l
           where l.client_user_id = t.client_user_id and l.status = 'active'
           order by l.started_at desc limit 1
         ) lk on true
         left join coach_read.client_names n on n.client_user_id = t.client_user_id
        where t.gym_id = coach.current_gym_id() and t.status = 'active'
          and c.status = 'active' and c.training_enabled
          and ($1::uuid is null or lk.coach_user_id = $1)
          and ($2::uuid[] is null or lk.coach_user_id = any($2::uuid[]))`,
      [onlyMine, coaches],
    )
  ).rows
  const startsByClient = new Map<string, Array<{ training: string; start: string }>>()
  for (const r of rows) startsByClient.set(r.client, [...(startsByClient.get(r.client) ?? []), { training: r.training, start: r.start_date }])

  const createdAt = now.toISOString()
  return rows.flatMap((r) => {
    const hit = programEnding({
      type: r.type,
      weeks: r.weeks,
      startDate: r.start_date,
      startFromDay: r.start_from_day,
      otherStarts: (startsByClient.get(r.client) ?? []).filter((s) => s.training !== r.training).map((s) => s.start),
      today: toDay(now, r.zone ?? DEFAULT_ZONE),
    })
    if (!hit) return []
    return [
      {
        id: `program_ending:${r.training}`,
        kind: 'program_ending' as const,
        text: programEndingText(r.client_name, r.program, hit.left),
        dueDate: hit.end,
        client: { userId: r.client, name: r.client_name },
        formerClient: false as const,
        createdAt,
      },
    ]
  })
}

/**
 * The follow-up tasks (Dashboard owner, 4 Dec 2026, CW-ADR-054): one per card with clients in it over the chosen
 * dates, "Follow up: 7 clients missed workouts in a row", due on the range's last day, keyed
 * `follow_up:<rule>:<first day>:<last day>`.
 * They are worked out from the same counts as the cards, so they leave the list when nobody is left. "Plans
 * ending" has no follow-up task: "Program ending soon" already gives one task per client.
 */
const FOLLOW_UP: ReadonlyArray<{ key: AlertKey; text: (n: number) => string }> = [
  { key: 'missed_workouts_in_row', text: (n) => `${n} ${n === 1 ? 'client' : 'clients'} missed workouts in a row` },
  { key: 'training_due', text: (n) => `${n} ${n === 1 ? 'client has' : 'clients have'} workouts not logged` },
  { key: 'no_weigh_in', text: (n) => `${n} ${n === 1 ? 'client has' : 'clients have'} not weighed in` },
]

async function followUpTasks(
  q: Queryable,
  o: { onlyMine: string | null; coaches: string[] | null; accountId: string; now: Date; range: PeriodRange },
): Promise<Array<Omit<AutoTask, 'status' | 'doneAt'>>> {
  const clients = await rangeAlertClients(q, o)
  return FOLLOW_UP.flatMap((w) => {
    const n = clients.get(w.key)?.length ?? 0
    if (n === 0) return []
    return [
      {
        id: `follow_up:${w.key}:${o.range.start}:${o.range.end}`,
        kind: 'follow_up' as const,
        text: `Follow up: ${w.text(n)}`,
        dueDate: o.range.end,
        client: null,
        formerClient: false as const,
        createdAt: o.now.toISOString(),
      },
    ]
  })
}

/** The caller's hidden "marked done" rows of automatic tasks: key to the time it was marked. */
async function autoDone(q: Queryable, ownerId: string): Promise<Map<string, Date>> {
  const rows = (
    await q.query<{ key: string; done_at: Date }>(
      "select text as key, done_at from coach.coach_tasks where coach_user_id = $1 and automatic = true and status = 'done'",
      [ownerId],
    )
  ).rows
  return new Map(rows.map((r) => [r.key, r.done_at]))
}

export function registerDashboardTaskRoutes(app: FastifyInstance, deps: Deps) {
  const clock = () => (deps.now ?? (() => new Date()))()

  app.get('/v1/coach/dashboard/tasks', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = listSchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { status, coaches, limit, offset } = query.data
    const asked = rangeOf(query.data)
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const now = clock()

    const result = await deps.db.run(async (tx) => {
      const gym = (
        await tx.query<{ zone: string | null; week_reset_day: number }>(
          `select g.timezone as zone, coalesce(s.week_reset_day, 1)::int as week_reset_day
             from coach.gyms g left join coach.gym_settings s on s.gym_id = g.id where g.id = coach.current_gym_id()`,
        )
      ).rows[0]
      const zone = gym?.zone ?? DEFAULT_ZONE
      // the chosen dates, or this week when none are given
      const range = asked ?? periodRange('week', toDay(now, zone), gym?.week_reset_day ?? 1)
      const weekEnd = range.end
      // Done: what was done inside the range; with no range asked, in the last 7 days
      const doneFrom = asked ? dayStartInstant(asked.start, zone) : new Date(now.getTime() - DONE_WINDOW_DAYS * 86_400_000)
      const doneTo = asked ? dayStartInstant(addDays(asked.end, 1), zone) : new Date('2200-01-01T00:00:00Z')
      // automatic tasks: those that apply now, split by whether this person marked them done in that window
      const scope = coaches && coaches.length > 0 ? coaches : null
      const autos = [
        ...(await programEndingTasks(tx, onlyMine, scope, now)),
        ...(await followUpTasks(tx, { onlyMine, coaches: scope, accountId: account.id, now, range })),
      ]
      const marked = await autoDone(tx, account.id)
      const autoTodo: AutoTask[] = autos
        .filter((a) => !marked.has(a.id) && a.dueDate <= weekEnd)
        .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
        .map((a) => ({ ...a, status: 'todo', doneAt: null }))
      const autoDoneList: AutoTask[] = autos
        .flatMap((a) => {
          const at = marked.get(a.id)
          return at && at >= doneFrom && at < doneTo ? [{ ...a, status: 'done' as const, doneAt: new Date(at).toISOString() }] : []
        })
        .sort((a, b) => ((a.doneAt ?? '') < (b.doneAt ?? '') ? 1 : -1))
      const autoList = status === 'todo' ? autoTodo : autoDoneList

      // Automatic tasks come first, on the first page; manual tasks follow in their own order. The client counts
      // every row it has loaded, so the manual offset is the asked offset less the automatic ones.
      const manualOffset = Math.max(0, offset - autoList.length)
      // To do: overdue first, then by due date, then those with no due date; ties newest first (spec 5.1).
      // Done: done in the window, newest first. TASK_SELECT reads $2 (onlyMine).
      const rows =
        status === 'todo'
          ? await tx.query<TaskRow>(
              `${TASK_SELECT} where t.coach_user_id = $1 and t.automatic = false and t.status = 'todo'
                 and (t.due_date is null or t.due_date <= $5::date)
               order by t.due_date asc nulls last, t.created_at desc, t.id limit $3 offset $4`,
              [account.id, onlyMine, limit, manualOffset, weekEnd],
            )
          : await tx.query<TaskRow>(
              `${TASK_SELECT} where t.coach_user_id = $1 and t.automatic = false and t.status = 'done' and t.done_at >= $3 and t.done_at < $6
               order by t.done_at desc, t.id limit $4 offset $5`,
              [account.id, onlyMine, doneFrom, limit, manualOffset, doneTo],
            )
      const manual = (
        await tx.query<{ todo: number; done: number }>(
          `select (count(*) filter (where status = 'todo' and (due_date is null or due_date <= $3::date)))::int as todo,
                  (count(*) filter (where status = 'done' and done_at >= $2 and done_at < $4))::int as done
             from coach.coach_tasks where coach_user_id = $1 and automatic = false`,
          [account.id, doneFrom, weekEnd, doneTo],
        )
      ).rows[0] ?? { todo: 0, done: 0 }
      const counts = { todo: manual.todo + autoTodo.length, done: manual.done + autoDoneList.length }
      const tasks = [...(offset === 0 ? autoList : []), ...rows.rows.map(toTask)]
      return { tasks, counts, total: status === 'todo' ? counts.todo : counts.done }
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
        const open =
          (await tx.query<{ n: number }>("select count(*)::int as n from coach.coach_tasks where coach_user_id = $1 and automatic = false and status = 'todo'", [account.id])).rows[0]?.n ?? 0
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
      await loadTask(tx, id.data, account.id, onlyMine) // the caller's own manual task, or 404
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
      await tx.query(`update coach.coach_tasks set ${sets.join(', ')} where id = $1 and coach_user_id = $2 and automatic = false`, values)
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
      await tx.query('delete from coach.coach_tasks where id = $1 and coach_user_id = $2 and automatic = false', [id.data, account.id])
      return task
    }, membership.gymId, account.id)
  })

  app.post('/v1/coach/dashboard/tasks/status', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const body = statusSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const { ids, done } = body.data
    const manualIds = ids.filter((i) => idSchema.safeParse(i).success)
    const keys = ids.filter((i) => !idSchema.safeParse(i).success)
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const now = clock()

    return deps.db.run(async (tx) => {
      if (manualIds.length > 0) {
        const changed = await tx.query<{ id: string }>(
          `update coach.coach_tasks
              set status = $3, done_at = case when $3 = 'done' then coalesce(done_at, now()) end
            where id = any($1::uuid[]) and coach_user_id = $2 and automatic = false returning id`,
          [manualIds, account.id, done ? 'done' : 'todo'],
        )
        // one id that is not the caller's: nothing changes (the transaction rolls back) and the answer is 404
        if (changed.rows.length !== manualIds.length) throw new ApiError('NOT_FOUND')
      }
      if (keys.length > 0) {
        // an automatic task can be marked done only while it applies to a client the caller can see now
        // a follow-up key carries its own dates; each distinct range is worked out once
        const ranges = new Map<string, PeriodRange>()
        for (const key of keys) {
          const m = /^follow_up:[a-z_]+:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(key)
          if (m) ranges.set(`${m[1]}:${m[2]}`, rangeOf({ from: m[1], to: m[2] }) ?? { start: String(m[1]), end: String(m[2]) })
        }
        const followUps = await Promise.all([...ranges.values()].map((range) => followUpTasks(tx, { onlyMine, coaches: null, accountId: account.id, now, range })))
        const applies = new Map([...(await programEndingTasks(tx, onlyMine, null, now)), ...followUps.flat()].map((a) => [a.id, a]))
        const marked = await autoDone(tx, account.id)
        for (const key of keys) {
          if (done) {
            const task = applies.get(key)
            if (!task) throw new ApiError('NOT_FOUND')
            if (marked.has(key)) continue
            await tx.query(
              `insert into coach.coach_tasks (gym_id, coach_user_id, client_user_id, text, status, done_at, automatic)
               values ($1, $2, $3, $4, 'done', now(), true)`,
              [membership.gymId, account.id, task.client?.userId ?? null, key],
            )
          } else {
            const removed = await tx.query("delete from coach.coach_tasks where coach_user_id = $1 and automatic = true and text = $2 returning id", [account.id, key])
            if (removed.rows.length === 0) throw new ApiError('NOT_FOUND')
          }
        }
      }
      return { updated: ids.length }
    }, membership.gymId, account.id)
  })
}
