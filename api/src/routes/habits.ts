import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Account, Membership } from '../accounts.ts'
import type { Deps } from '../app.ts'
import { addDays, dayDiff, dayOfWeek, eachDay, toDay } from '../compliance/dates.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// A client's habits (D08.2, CW-D-42 / CW-ADR-042, still Proposed): extra daily targets such as water or mobility,
// stored in coach.lifestyle_targets, with the client's daily values in coach.habit_logs (migration 0005).
//   GET    /v1/coach/clients/:clientId/habits?from=&to=      the habits that overlap the range and, for every day
//                                                            each one is scheduled, the value and a status
//   POST   /v1/coach/clients/:clientId/habits                add one
//   PATCH  /v1/coach/clients/:clientId/habits/:habitId       edit one; a new startDate moves it (the end moves too)
//   POST   /v1/coach/clients/:clientId/habits/:habitId/copy  copy one to another start date
//   DELETE /v1/coach/clients/:clientId/habits/:habitId       delete one together with the values logged for it
// Access is the calendar's: the head coach reaches any client of the gym, a coach their own, anyone else gets 404;
// an archived client's habits are read-only. The client app (not this API) writes the daily values.
//
// Schedule: `repeatRule` says which days from startDate it applies ('none' is the start day only; 'daily'; 'every_other_day'
// counts from the start day; 'weekly' is the start day's weekday; 'weekdays' is Monday to Friday). The last day is
// `endDate`; asking for `repeatWeeks` instead stores endDate = start + weeks * 7 - 1, so the end has one source.
// Status of a scheduled day (the rule is PROPOSED, CW-D-42): with a value, 'met' when it is within target ± tolerance,
// else 'under' (a past day) or 'over'; a value still short on today stays 'due'; without a value, 'missed' for a
// past day, 'due' for today, 'planned' for a later day, where today is the client's own day (their time zone, else
// the gym's).

const uuid = z.uuid()
const day = z.iso.date()
const MAX_RANGE_DAYS = 62
const DEFAULT_ZONE = 'Asia/Kolkata'
const RULES = ['none', 'daily', 'every_other_day', 'weekly', 'weekdays'] as const
type Rule = (typeof RULES)[number]

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const fields = {
  name: z.string().trim().min(1).max(60),
  icon: z.string().trim().min(1).max(40).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
  targetValue: z.number().min(0).max(100_000),
  unit: z.string().trim().min(1).max(20),
  tolerance: z.number().min(0).max(100_000).optional(),
  startDate: day,
  endDate: day.nullable().optional(),
  reminderTime: timeOfDay.nullable().optional(),
  repeatRule: z.enum(RULES).optional(),
  repeatWeeks: z.number().int().min(1).max(52).nullable().optional(),
}
const createSchema = z.strictObject(fields)
const patchSchema = z.strictObject({
  name: fields.name.optional(),
  icon: fields.icon,
  note: fields.note,
  targetValue: fields.targetValue.optional(),
  unit: fields.unit.optional(),
  tolerance: fields.tolerance,
  startDate: fields.startDate.optional(),
  endDate: fields.endDate,
  reminderTime: fields.reminderTime,
  repeatRule: fields.repeatRule,
  repeatWeeks: fields.repeatWeeks,
})
const copySchema = z.strictObject({ startDate: day })
const rangeSchema = z.strictObject({ from: day, to: day })

type Row = {
  id: string
  name: string
  icon: string | null
  note: string | null
  target_value: number
  unit: string
  tolerance: number
  start_date: string
  end_date: string | null
  reminder_time: string | null
  repeat_rule: Rule
  repeat_weeks: number | null
}
const COLUMNS = `id, name, icon, note, target_value::float8 as target_value, unit, tolerance::float8 as tolerance,
  start_date::text as start_date, end_date::text as end_date, to_char(reminder_time, 'HH24:MI') as reminder_time,
  repeat_rule, repeat_weeks`

type Caller = { account: Account; membership: Membership }
function caller(request: { account?: Account | undefined; membership?: Membership | undefined }): Caller {
  const { account, membership } = request
  if (!account || !membership) throw new Error('context missing')
  return { account, membership }
}

const round2 = (n: number) => Math.round(n * 100) / 100

export type HabitView = {
  id: string
  name: string
  icon: string | null
  note: string | null
  targetValue: number
  unit: string
  tolerance: number
  /** The values that count as met: target ± tolerance. */
  metMin: number
  metMax: number
  startDate: string
  endDate: string | null
  reminderTime: string | null
  repeatRule: Rule
  repeatWeeks: number | null
}
export type HabitStatus = 'met' | 'under' | 'over' | 'missed' | 'due' | 'planned'

function view(r: Row): HabitView {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon,
    note: r.note,
    targetValue: r.target_value,
    unit: r.unit,
    tolerance: r.tolerance,
    metMin: round2(Math.max(0, r.target_value - r.tolerance)),
    metMax: round2(r.target_value + r.tolerance),
    startDate: r.start_date,
    endDate: r.end_date,
    reminderTime: r.reminder_time,
    repeatRule: r.repeat_rule,
    repeatWeeks: r.repeat_weeks,
  }
}

/** Is the habit scheduled on this day? */
export function scheduledOn(h: Pick<Row, 'start_date' | 'end_date' | 'repeat_rule'>, d: string): boolean {
  if (d < h.start_date || (h.end_date !== null && d > h.end_date)) return false
  const n = dayDiff(d, h.start_date)
  switch (h.repeat_rule) {
    case 'none':
      return n === 0
    case 'daily':
      return true
    case 'every_other_day':
      return n % 2 === 0
    case 'weekly':
      return n % 7 === 0
    case 'weekdays': {
      const w = dayOfWeek(d)
      return w >= 1 && w <= 5
    }
  }
}

/** The status of one scheduled day. `value` is what the client logged, if anything. */
export function statusOf(
  h: Pick<Row, 'target_value' | 'tolerance'>,
  value: number | null,
  d: string,
  today: string,
): HabitStatus {
  if (value === null) return d < today ? 'missed' : d === today ? 'due' : 'planned'
  // a value that is still short on a day that is not over yet can still be reached: it stays due
  if (value < h.target_value - h.tolerance) return d >= today ? 'due' : 'under'
  if (value > h.target_value + h.tolerance) return 'over'
  return 'met'
}

type Merged = {
  name: string
  icon: string | null
  note: string | null
  targetValue: number
  unit: string
  tolerance: number
  startDate: string
  endDate: string | null
  reminderTime: string | null
  repeatRule: Rule
  repeatWeeks: number | null
}

/** The stored shape (checks the combination and turns repeatWeeks into endDate), or null when it is not valid. */
function settle(m: Merged): Merged | null {
  if (m.repeatRule === 'none') {
    if (m.endDate !== null || m.repeatWeeks !== null) return null
    return m
  }
  // weeks, when there are any, are the source of the end day (a stored habit keeps both, in step)
  const endDate = m.repeatWeeks !== null ? addDays(m.startDate, m.repeatWeeks * 7 - 1) : m.endDate
  if (endDate !== null && endDate < m.startDate) return null
  return { ...m, endDate }
}

export function registerHabitRoutes(app: FastifyInstance, deps: Deps) {
  const member = { config: { access: 'member' as const } }

  function onClient<T>(c: Caller, clientId: string, write: boolean, work: (q: Queryable) => Promise<T>): Promise<T> {
    const id = uuid.safeParse(clientId)
    if (!id.success) throw new ApiError('NOT_FOUND')
    return deps.db.run(
      async (q) => {
        const client = await accessibleClient(q, id.data, c.membership.role === 'head_coach' ? null : c.account.id)
        if (write && client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        return work(q)
      },
      c.membership.gymId,
      c.account.id,
    )
  }

  async function habit(q: Queryable, clientId: string, habitId: string): Promise<Row> {
    if (!uuid.safeParse(habitId).success) throw new ApiError('NOT_FOUND')
    const row = (
      await q.query<Row>(`select ${COLUMNS} from coach.lifestyle_targets where id = $1 and client_user_id = $2`, [
        habitId,
        clientId,
      ])
    ).rows[0]
    if (!row) throw new ApiError('NOT_FOUND')
    return row
  }

  const merged = (r: Row): Merged => ({
    name: r.name,
    icon: r.icon,
    note: r.note,
    targetValue: r.target_value,
    unit: r.unit,
    tolerance: r.tolerance,
    startDate: r.start_date,
    endDate: r.end_date,
    reminderTime: r.reminder_time,
    repeatRule: r.repeat_rule,
    repeatWeeks: r.repeat_weeks,
  })

  async function insert(q: Queryable, c: Caller, clientId: string, m: Merged): Promise<Row> {
    const row = (
      await q.query<Row>(
        `insert into coach.lifestyle_targets
           (gym_id, client_user_id, name, icon, note, target_value, unit, tolerance, start_date, end_date,
            reminder_time, repeat_rule, repeat_weeks, created_by_user_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning ${COLUMNS}`,
        [
          c.membership.gymId,
          clientId,
          m.name,
          m.icon,
          m.note,
          m.targetValue,
          m.unit,
          m.tolerance,
          m.startDate,
          m.endDate,
          m.reminderTime,
          m.repeatRule,
          m.repeatWeeks,
          c.account.id,
        ],
      )
    ).rows[0]
    if (!row) throw new Error('insert returned nothing')
    return row
  }

  app.get<{ Params: { clientId: string } }>('/v1/coach/clients/:clientId/habits', member, async (request, reply) => {
    const c = caller(request)
    const range = rangeSchema.safeParse(request.query)
    if (!range.success) throw new ApiError('VALIDATION_FAILED')
    const { from, to } = range.data
    const span = dayDiff(to, from)
    if (span < 0 || span >= MAX_RANGE_DAYS) throw new ApiError('VALIDATION_FAILED')
    const now = (deps.now ?? (() => new Date()))()
    const out = await onClient(c, request.params.clientId, false, async (q) => {
      const zone = (
        await q.query<{ zone: string | null }>(
          `select coalesce(c.time_zone, g.timezone) as zone
             from coach.gym_clients c join coach.gyms g on g.id = c.gym_id
            where c.client_user_id = $1`,
          [request.params.clientId],
        )
      ).rows[0]?.zone
      const rows = (
        await q.query<Row>(
          `select ${COLUMNS} from coach.lifestyle_targets
            where client_user_id = $1 and start_date <= $3::date and (end_date is null or end_date >= $2::date)
            order by created_at, id`,
          [request.params.clientId, from, to],
        )
      ).rows
      const logs = (
        await q.query<{ target_id: string; day: string; value: number }>(
          'select target_id, day::text as day, value::float8 as value from coach.habit_logs where client_user_id = $1 and day between $2 and $3',
          [request.params.clientId, from, to],
        )
      ).rows
      return { zone: zone ?? DEFAULT_ZONE, rows, logs }
    })
    const today = toDay(now, out.zone)
    const logged = new Map(out.logs.map((l) => [`${l.target_id}|${l.day}`, l.value]))
    const entries: { habitId: string; day: string; value: number | null; status: HabitStatus }[] = []
    for (const h of out.rows) {
      const first = h.start_date > from ? h.start_date : from
      const last = h.end_date !== null && h.end_date < to ? h.end_date : to
      for (const d of eachDay(first, last)) {
        if (!scheduledOn(h, d)) continue
        const value = logged.get(`${h.id}|${d}`) ?? null
        entries.push({ habitId: h.id, day: d, value, status: statusOf(h, value, d, today) })
      }
    }
    entries.sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? -1 : 1))
    // daily numbers about a person's lifestyle: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return { from, to, today, timeZone: out.zone, habits: out.rows.map(view), entries }
  })

  app.post<{ Params: { clientId: string } }>('/v1/coach/clients/:clientId/habits', member, async (request, reply) => {
    const c = caller(request)
    const body = createSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const b = body.data
    if (b.endDate != null && b.repeatWeeks != null) throw new ApiError('VALIDATION_FAILED')
    const settled = settle({
      name: b.name,
      icon: b.icon ?? null,
      note: b.note ?? null,
      targetValue: b.targetValue,
      unit: b.unit,
      tolerance: b.tolerance ?? 0,
      startDate: b.startDate,
      endDate: b.endDate ?? null,
      reminderTime: b.reminderTime ?? null,
      repeatRule: b.repeatRule ?? 'none',
      repeatWeeks: b.repeatWeeks ?? null,
    })
    if (!settled) throw new ApiError('VALIDATION_FAILED')
    const created = await onClient(c, request.params.clientId, true, async (q) => {
      const row = await insert(q, c, request.params.clientId, settled)
      await audit(q, c.membership.gymId, c.account.id, 'habit.create', request.params.clientId, { habitId: row.id, name: row.name })
      return view(row)
    })
    void reply.status(201)
    return { habit: created }
  })

  app.patch<{ Params: { clientId: string; habitId: string } }>(
    '/v1/coach/clients/:clientId/habits/:habitId',
    member,
    async (request) => {
      const c = caller(request)
      const body = patchSchema.safeParse(request.body)
      if (!body.success || Object.keys(body.data).length === 0) throw new ApiError('VALIDATION_FAILED')
      const b = body.data
      return onClient(c, request.params.clientId, true, async (q) => {
        const current = await habit(q, request.params.clientId, request.params.habitId)
        const base = merged(current)
        if (b.endDate != null && b.repeatWeeks != null) throw new ApiError('VALIDATION_FAILED')
        const startDate = b.startDate ?? base.startDate
        let endDate = base.endDate
        let repeatWeeks = base.repeatWeeks
        // An end day replaces the weeks it was given in, and weeks replace the end day (null clears either).
        if (b.endDate !== undefined) {
          endDate = b.endDate
          if (b.endDate !== null) repeatWeeks = null
        }
        if (b.repeatWeeks !== undefined) {
          repeatWeeks = b.repeatWeeks
          if (b.repeatWeeks !== null) endDate = null
        }
        // Moving (a new start day alone) keeps the length: with weeks the end is worked out again, else it shifts.
        if (b.startDate !== undefined && b.endDate === undefined && b.repeatWeeks === undefined) {
          endDate = base.repeatWeeks !== null || base.endDate === null ? null : addDays(base.endDate, dayDiff(b.startDate, base.startDate))
        }
        const repeatRule = b.repeatRule ?? base.repeatRule
        const next: Merged = {
          name: b.name ?? base.name,
          icon: b.icon === undefined ? base.icon : b.icon,
          note: b.note === undefined ? base.note : b.note,
          targetValue: b.targetValue ?? base.targetValue,
          unit: b.unit ?? base.unit,
          tolerance: b.tolerance ?? base.tolerance,
          startDate,
          endDate: repeatRule === 'none' ? null : endDate,
          reminderTime: b.reminderTime === undefined ? base.reminderTime : b.reminderTime,
          repeatRule,
          repeatWeeks: repeatRule === 'none' ? null : repeatWeeks,
        }
        const settled = settle(next)
        if (!settled) throw new ApiError('VALIDATION_FAILED')
        const row = (
          await q.query<Row>(
            `update coach.lifestyle_targets set name = $2, icon = $3, note = $4, target_value = $5, unit = $6, tolerance = $7,
               start_date = $8, end_date = $9, reminder_time = $10, repeat_rule = $11, repeat_weeks = $12
             where id = $1 returning ${COLUMNS}`,
            [
              current.id,
              settled.name,
              settled.icon,
              settled.note,
              settled.targetValue,
              settled.unit,
              settled.tolerance,
              settled.startDate,
              settled.endDate,
              settled.reminderTime,
              settled.repeatRule,
              settled.repeatWeeks,
            ],
          )
        ).rows[0]
        if (!row) throw new ApiError('NOT_FOUND')
        await audit(q, c.membership.gymId, c.account.id, 'habit.update', request.params.clientId, { habitId: row.id, fields: Object.keys(b) })
        return { habit: view(row) }
      })
    },
  )

  app.post<{ Params: { clientId: string; habitId: string } }>(
    '/v1/coach/clients/:clientId/habits/:habitId/copy',
    member,
    async (request, reply) => {
      const c = caller(request)
      const body = copySchema.safeParse(request.body)
      if (!body.success) throw new ApiError('VALIDATION_FAILED')
      const created = await onClient(c, request.params.clientId, true, async (q) => {
        const current = await habit(q, request.params.clientId, request.params.habitId)
        const base = merged(current)
        const shift = dayDiff(body.data.startDate, base.startDate)
        const settled = settle({
          ...base,
          startDate: body.data.startDate,
          // a copy with weeks works out its own end; one with an end day keeps its length
          endDate: base.repeatWeeks !== null || base.endDate === null ? null : addDays(base.endDate, shift),
        })
        if (!settled) throw new ApiError('VALIDATION_FAILED')
        const row = await insert(q, c, request.params.clientId, settled)
        await audit(q, c.membership.gymId, c.account.id, 'habit.copy', request.params.clientId, { habitId: row.id, from: current.id })
        return view(row)
      })
      void reply.status(201)
      return { habit: created }
    },
  )

  app.delete<{ Params: { clientId: string; habitId: string } }>(
    '/v1/coach/clients/:clientId/habits/:habitId',
    member,
    async (request, reply) => {
      const c = caller(request)
      await onClient(c, request.params.clientId, true, async (q) => {
        const current = await habit(q, request.params.clientId, request.params.habitId)
        // the values the client logged for it go with it (foreign key on delete cascade)
        await q.query('delete from coach.lifestyle_targets where id = $1', [current.id])
        await audit(q, c.membership.gymId, c.account.id, 'habit.delete', request.params.clientId, { habitId: current.id, name: current.name })
      })
      return reply.status(204).send()
    },
  )
}
