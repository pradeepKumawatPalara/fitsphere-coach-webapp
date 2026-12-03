import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Account, Membership } from '../accounts.ts'
import type { Deps } from '../app.ts'
import { addDays, dayDiff, toDay } from '../compliance/dates.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// A client's plans (task D08.1, CW-D-47 / CW-ADR-047, still Proposed; boards "02e · Plans" and "02f · Add plan"):
// what a coach wants the client to focus on for a stretch of days, kept in coach.client_plans (migration 0005).
//   GET    /v1/coach/clients/:clientId/plans            the client's plans, newest first, each with its status
//   POST   /v1/coach/clients/:clientId/plans            add one
//   PATCH  /v1/coach/clients/:clientId/plans/:planId    change one
//   DELETE /v1/coach/clients/:clientId/plans/:planId    delete one
// Plans are for coaches only: no client-app function returns them and a change never raises the plan version.
// Access is the calendar's: the head coach reaches any client of the gym, a coach their own, anyone else gets 404;
// an archived client's plans are read-only (409).
//
// A plan is a start date and a length in days or weeks (1 to 365 days); the last day is start + days - 1. Priorities are
// short texts. The daily plan is an optional note per weekday (mon to sun) that repeats every week of the plan. Two
// plans of one client cannot overlap: the table refuses it (exclusion constraint) and this answers 409 PLAN_OVERLAP.
// Status uses the client's own today (their time zone, else the gym's): current, upcoming or completed.

const uuid = z.uuid()
const DEFAULT_ZONE = 'Asia/Kolkata'
const MAX_DAYS = 365
const MAX_PLANS = 200
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
type Weekday = (typeof WEEKDAYS)[number]
type Unit = 'days' | 'weeks'

const priority = z.string().trim().min(1).max(120)
const note = z.string().trim().max(300)
const dailyNotes = z.strictObject({
  mon: note.optional(),
  tue: note.optional(),
  wed: note.optional(),
  thu: note.optional(),
  fri: note.optional(),
  sat: note.optional(),
  sun: note.optional(),
})
const fields = {
  startDate: z.iso.date(),
  lengthValue: z.number().int().min(1).max(MAX_DAYS),
  lengthUnit: z.enum(['days', 'weeks']),
  priorities: z.array(priority).max(20),
  dailyNotes,
}
const createSchema = z.strictObject({ ...fields, priorities: fields.priorities.optional(), dailyNotes: dailyNotes.optional() })
const patchSchema = z.strictObject({
  startDate: fields.startDate.optional(),
  lengthValue: fields.lengthValue.optional(),
  lengthUnit: fields.lengthUnit.optional(),
  priorities: fields.priorities.optional(),
  dailyNotes: dailyNotes.optional(),
})

type Row = {
  id: string
  start_date: string
  end_date: string
  length_value: number
  length_unit: Unit
  priorities: string[]
  daily_notes: Record<string, unknown> | null
}
const COLUMNS = `id, start_date::text as start_date, end_date::text as end_date, length_value, length_unit, priorities, daily_notes`

export type PlanStatus = 'current' | 'upcoming' | 'completed'
export type PlanView = {
  id: string
  startDate: string
  endDate: string
  lengthValue: number
  lengthUnit: Unit
  /** The whole length in days. */
  days: number
  priorities: string[]
  dailyNotes: Partial<Record<Weekday, string>>
  status: PlanStatus
}

const daysOf = (value: number, unit: Unit) => (unit === 'weeks' ? value * 7 : value)

/** Current when today is inside the plan, upcoming when it starts later, completed when it has ended. */
export function planStatus(p: { start_date: string; end_date: string }, today: string): PlanStatus {
  if (p.end_date < today) return 'completed'
  if (p.start_date > today) return 'upcoming'
  return 'current'
}

/** The notes the database holds, read defensively: known weekdays only, texts only, empty ones dropped. */
function readNotes(raw: unknown): Partial<Record<Weekday, string>> {
  const out: Partial<Record<Weekday, string>> = {}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out
  const o = raw as Record<string, unknown>
  for (const d of WEEKDAYS) {
    const v = o[d]
    if (typeof v === 'string' && v.trim() !== '') out[d] = v.trim()
  }
  return out
}

function view(r: Row, today: string): PlanView {
  return {
    id: r.id,
    startDate: r.start_date,
    endDate: r.end_date,
    lengthValue: r.length_value,
    lengthUnit: r.length_unit,
    days: dayDiff(r.end_date, r.start_date) + 1,
    priorities: r.priorities,
    dailyNotes: readNotes(r.daily_notes),
    status: planStatus(r, today),
  }
}

/** Empty notes are not kept. */
const cleanNotes = (n: Partial<Record<Weekday, string>> | undefined) => readNotes(n ?? {})

type Caller = { account: Account; membership: Membership }
function caller(request: { account?: Account | undefined; membership?: Membership | undefined }): Caller {
  const { account, membership } = request
  if (!account || !membership) throw new Error('context missing')
  return { account, membership }
}

/** The database's refusal of an overlapping plan (exclusion constraint) becomes the 409 the form explains. */
function overlap(error: unknown): never {
  if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23P01')
    throw new ApiError('PLAN_OVERLAP')
  throw error
}

export function registerClientPlanRoutes(app: FastifyInstance, deps: Deps) {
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

  const todayFor = async (q: Queryable, clientId: string) => {
    const zone = (
      await q.query<{ zone: string | null }>(
        `select coalesce(c.time_zone, g.timezone) as zone
           from coach.gym_clients c join coach.gyms g on g.id = c.gym_id
          where c.client_user_id = $1`,
        [clientId],
      )
    ).rows[0]?.zone
    const timeZone = zone ?? DEFAULT_ZONE
    return { timeZone, today: toDay((deps.now ?? (() => new Date()))(), timeZone) }
  }

  async function plan(q: Queryable, clientId: string, planId: string): Promise<Row> {
    if (!uuid.safeParse(planId).success) throw new ApiError('NOT_FOUND')
    const row = (
      await q.query<Row>(`select ${COLUMNS} from coach.client_plans where id = $1 and client_user_id = $2`, [planId, clientId])
    ).rows[0]
    if (!row) throw new ApiError('NOT_FOUND')
    return row
  }

  app.get<{ Params: { clientId: string } }>('/v1/coach/clients/:clientId/plans', member, async (request, reply) => {
    const c = caller(request)
    const out = await onClient(c, request.params.clientId, false, async (q) => {
      const when = await todayFor(q, request.params.clientId)
      const rows = (
        await q.query<Row>(
          `select ${COLUMNS} from coach.client_plans where client_user_id = $1 order by start_date desc limit ${MAX_PLANS}`,
          [request.params.clientId],
        )
      ).rows
      return { ...when, rows }
    })
    void reply.header('cache-control', 'private, no-store')
    return { today: out.today, timeZone: out.timeZone, plans: out.rows.map((r) => view(r, out.today)) }
  })

  app.post<{ Params: { clientId: string } }>('/v1/coach/clients/:clientId/plans', member, async (request, reply) => {
    const c = caller(request)
    const body = createSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const b = body.data
    const days = daysOf(b.lengthValue, b.lengthUnit)
    if (days > MAX_DAYS) throw new ApiError('VALIDATION_FAILED')
    const created = await onClient(c, request.params.clientId, true, async (q) => {
      const when = await todayFor(q, request.params.clientId)
      let row: Row | undefined
      try {
        row = (
          await q.query<Row>(
            `insert into coach.client_plans
               (gym_id, client_user_id, start_date, end_date, length_value, length_unit, priorities, daily_notes, created_by_user_id)
             values ($1, $2, $3::date, $4::date, $5, $6, $7::text[], $8::jsonb, $9) returning ${COLUMNS}`,
            [
              c.membership.gymId,
              request.params.clientId,
              b.startDate,
              addDays(b.startDate, days - 1),
              b.lengthValue,
              b.lengthUnit,
              b.priorities ?? [],
              JSON.stringify(cleanNotes(b.dailyNotes)),
              c.account.id,
            ],
          )
        ).rows[0]
      } catch (error) {
        overlap(error)
      }
      if (!row) throw new Error('insert returned nothing')
      await audit(q, c.membership.gymId, c.account.id, 'plan.create', request.params.clientId, { planId: row.id })
      return view(row, when.today)
    })
    void reply.status(201)
    return { plan: created }
  })

  app.patch<{ Params: { clientId: string; planId: string } }>(
    '/v1/coach/clients/:clientId/plans/:planId',
    member,
    async (request) => {
      const c = caller(request)
      const body = patchSchema.safeParse(request.body)
      if (!body.success || Object.keys(body.data).length === 0) throw new ApiError('VALIDATION_FAILED')
      const b = body.data
      return onClient(c, request.params.clientId, true, async (q) => {
        const current = await plan(q, request.params.clientId, request.params.planId)
        const startDate = b.startDate ?? current.start_date
        const lengthValue = b.lengthValue ?? current.length_value
        const lengthUnit = b.lengthUnit ?? current.length_unit
        const days = daysOf(lengthValue, lengthUnit)
        if (days > MAX_DAYS) throw new ApiError('VALIDATION_FAILED')
        const when = await todayFor(q, request.params.clientId)
        let row: Row | undefined
        try {
          row = (
            await q.query<Row>(
              `update coach.client_plans set start_date = $2::date, end_date = $3::date, length_value = $4, length_unit = $5,
                 priorities = $6::text[], daily_notes = $7::jsonb, updated_at = now()
               where id = $1 returning ${COLUMNS}`,
              [
                current.id,
                startDate,
                addDays(startDate, days - 1),
                lengthValue,
                lengthUnit,
                b.priorities ?? current.priorities,
                JSON.stringify(b.dailyNotes === undefined ? readNotes(current.daily_notes) : cleanNotes(b.dailyNotes)),
              ],
            )
          ).rows[0]
        } catch (error) {
          overlap(error)
        }
        if (!row) throw new ApiError('NOT_FOUND')
        await audit(q, c.membership.gymId, c.account.id, 'plan.update', request.params.clientId, {
          planId: row.id,
          fields: Object.keys(b),
        })
        return { plan: view(row, when.today) }
      })
    },
  )

  app.delete<{ Params: { clientId: string; planId: string } }>(
    '/v1/coach/clients/:clientId/plans/:planId',
    member,
    async (request, reply) => {
      const c = caller(request)
      await onClient(c, request.params.clientId, true, async (q) => {
        const current = await plan(q, request.params.clientId, request.params.planId)
        await q.query('delete from coach.client_plans where id = $1', [current.id])
        await audit(q, c.membership.gymId, c.account.id, 'plan.delete', request.params.clientId, { planId: current.id })
      })
      void reply.status(204)
    },
  )
}
