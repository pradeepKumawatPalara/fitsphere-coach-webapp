import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { addDays, toDay, weekStart, type Day } from '../compliance/dates.ts'
import { needsFrom, urgencyFrom, type NeedFacts, type NeedKey, type TileFacts, type Urgency } from '../compliance/needs.ts'
import { nutritionPercent, type NutritionDay, type Target } from '../compliance/nutrition.ts'
import type { Activity } from '../compliance/status.ts'
import { buildSummary, type Summary, type SummaryInput } from '../compliance/summary.ts'
import { touchpoints, type TouchEvent } from '../compliance/touchpoints.ts'
import { trainingPercent } from '../compliance/training.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'

// GET /v1/coach/clients/:id/summary (task D04.1, spec section 6): the five numbers for one client, worked
// out on request by the pure module in src/compliance/. A coach reads only their own clients, the head coach
// any client of the gym; anyone else, another gym, an archived client or an unknown id gets the same 404.
// The date is the server's: the request cannot choose it.
//
// loadSummaries() does the same for many clients with one query per kind of data (not one per client), so
// the Clients list can show a page of 9, or work out a filter over a whole gym, without a query storm.

const DEFAULT_ZONE = 'Asia/Kolkata'
const idSchema = z.uuid()
const MAX_FUTURE_DAYS = 366

type ClientRow = {
  client: string
  started_at: Date
  time_zone: string | null
  training_enabled: boolean
  nutrition_enabled: boolean
  touchpoints_enabled: boolean
  gym_zone: string
  week_reset_day: number
  weekly_goal: number
}

export type Loaded = { input: SummaryInput; summary: Summary }

const minDay = (days: Day[]): Day => days.reduce((a, b) => (a < b ? a : b))
const maxDay = (days: Day[]): Day => days.reduce((a, b) => (a > b ? a : b))

function group<T extends { client: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const r of rows) out.set(r.client, [...(out.get(r.client) ?? []), r])
  return out
}

/**
 * The summary of every given client the caller's gym holds, keyed by client id. Ids that are not clients of
 * the gym (row level security) are missing from the result. Who may see which client is the caller's job.
 */
export async function loadSummaries(q: Queryable, clientIds: string[], now: Date): Promise<Map<string, Loaded>> {
  const out = new Map<string, Loaded>()
  if (clientIds.length === 0) return out

  const clients = (
    await q.query<ClientRow>(
      `select c.client_user_id::text as client, c.started_at, c.time_zone, c.training_enabled, c.nutrition_enabled, c.touchpoints_enabled,
              g.timezone as gym_zone, coalesce(s.week_reset_day, 1)::int as week_reset_day, coalesce(s.touchpoint_weekly_goal, 1)::int as weekly_goal
         from coach.gym_clients c
         join coach.gyms g on g.id = c.gym_id
         left join coach.gym_settings s on s.gym_id = c.gym_id
        where c.client_user_id = any($1::uuid[])`,
      [clientIds],
    )
  ).rows
  if (clients.length === 0) return out

  const info = new Map(
    clients.map((c) => {
      const timeZone = c.time_zone ?? c.gym_zone ?? DEFAULT_ZONE
      const asOf = toDay(now, timeZone)
      const joinedOn = toDay(c.started_at, timeZone)
      return [c.client, { row: c, timeZone, asOf, joinedOn, nutritionFrom: maxDay([addDays(asOf, -89), joinedOn]), week: weekStart(asOf, c.week_reset_day) }] as const
    }),
  )
  const all = [...info.values()]
  const ids = [...info.keys()]
  const joinFrom = minDay(all.map((i) => i.joinedOn))
  const planTo = addDays(maxDay(all.map((i) => i.asOf)), MAX_FUTURE_DAYS)
  const mealsFrom = minDay(all.map((i) => i.nutritionFrom))
  const asOfTo = maxDay(all.map((i) => i.asOf))
  // a generous margin before the earliest week starts: the module decides which day each event falls on in the time zone
  const eventsFrom = `${addDays(minDay(all.map((i) => i.week)), -1)}T00:00:00Z`

  const [activities, meals, targets, events] = await Promise.all([
    q.query<Activity & { client: string }>(
      `select client_user_id::text as client, day::text as day, type, status, position, title from coach.calendar_activities
        where gym_id = coach.current_gym_id() and client_user_id = any($1::uuid[]) and published_at is not null and deleted_at is null and type in ('workout', 'rest', 'meal') and day >= $2::date and day <= $3::date
        order by day, position`,
      [ids, joinFrom, planTo],
    ),
    q.query<{ client: string; day: Day; meals: number; kcal: number; proteinG: number }>(
      `select client_user_id::text as client, day::text as day, count(*)::int as meals,
              coalesce(sum(kcal), 0)::float8 as "kcal", coalesce(sum(protein_g), 0)::float8 as "proteinG"
         from coach_read.meals where client_user_id = any($1::uuid[]) and day >= $2::date and day <= $3::date group by client_user_id, day`,
      [ids, mealsFrom, asOfTo],
    ),
    q.query<{ client: string; kind: Target['kind']; setOn: Day; value: number }>(
      `select client_user_id::text as client, kind, day::text as "setOn", value from coach_read.effective_targets
        where client_user_id = any($1::uuid[]) and kind in ('calories', 'protein') and day <= $2::date order by day`,
      [ids, asOfTo],
    ),
    q.query<{ client: string; actor: string; at: Date }>(
      `select entity_id as client, actor_user_id::text as actor, at from coach.audit_log
        where entity = 'client' and entity_id = any($1::text[]) and actor_user_id is not null
          and action ~ '^(calendar|lifestyle|comment|reaction)[.]' and at >= $2::timestamptz`,
      [ids, eventsFrom],
    ),
  ])
  const byActivity = group(activities.rows)
  const byMeal = group(meals.rows)
  const byTarget = group(targets.rows)
  const byEvent = group(events.rows)

  for (const [client, i] of info) {
    const touchEvents: TouchEvent[] = (byEvent.get(client) ?? []).map((e) => ({ actorId: e.actor, clientId: client, at: e.at }))
    const input: SummaryInput = {
      asOf: i.asOf,
      joinedOn: i.joinedOn,
      timeZone: i.timeZone,
      flags: { training: i.row.training_enabled, nutrition: i.row.nutrition_enabled, touchpoints: i.row.touchpoints_enabled },
      // each client's own join day and look-ahead limit, inside the shared bounds of the query
      activities: (byActivity.get(client) ?? []).filter((a) => a.day >= i.joinedOn && a.day <= addDays(i.asOf, MAX_FUTURE_DAYS)),
      nutritionDays: (byMeal.get(client) ?? []).filter((m) => m.day >= i.nutritionFrom && m.day <= i.asOf),
      targets: (byTarget.get(client) ?? []).filter((t) => t.setOn <= i.asOf),
      touchEvents,
      weekResetDay: i.row.week_reset_day,
      weeklyGoal: i.row.weekly_goal,
    }
    out.set(client, { input, summary: buildSummary(input) })
  }
  return out
}

export type Light = { facts: NeedFacts; needs: NeedKey[]; urgency: Urgency; tile: TileFacts }

/**
 * What the Clients list needs to rank and filter a whole gym, and to fill the tiles: the needs, the urgency
 * and the 30-day figures. It reads only what those need (the unmarked workouts, the last 30 days of workouts
 * and meals, this week's coach actions), not two years of history, and gives exactly the answers the full
 * summary gives (tested). One query per kind of data, however many clients.
 */
export async function loadLight(q: Queryable, clientIds: string[], now: Date): Promise<Map<string, Light>> {
  const out = new Map<string, Light>()
  if (clientIds.length === 0) return out

  const clients = (
    await q.query<ClientRow>(
      `select c.client_user_id::text as client, c.started_at, c.time_zone, c.training_enabled, c.nutrition_enabled, c.touchpoints_enabled,
              g.timezone as gym_zone, coalesce(s.week_reset_day, 1)::int as week_reset_day, coalesce(s.touchpoint_weekly_goal, 1)::int as weekly_goal
         from coach.gym_clients c
         join coach.gyms g on g.id = c.gym_id
         left join coach.gym_settings s on s.gym_id = c.gym_id
        where c.client_user_id = any($1::uuid[])`,
      [clientIds],
    )
  ).rows
  if (clients.length === 0) return out

  const info = clients.map((c) => {
    const timeZone = c.time_zone ?? c.gym_zone ?? DEFAULT_ZONE
    const asOf = toDay(now, timeZone)
    const joinedOn = toDay(c.started_at, timeZone)
    return { row: c, timeZone, asOf, joinedOn, from30: maxDay([addDays(asOf, -29), joinedOn]), week: weekStart(asOf, c.week_reset_day) }
  })
  const ids = info.map((i) => i.row.client)
  const asOfs = info.map((i) => i.asOf)
  const joined = info.map((i) => i.joinedOn)
  const meals30From = minDay(info.map((i) => i.from30))
  const asOfTo = maxDay(asOfs)
  const eventsFrom = `${addDays(minDay(info.map((i) => i.week)), -1)}T00:00:00Z`
  const t = 'unnest($1::uuid[], $2::date[], $3::date[]) as t(client, as_of, joined_on)'

  const [plan, recent, meals, targets, events] = await Promise.all([
    // per client: the first workout, and the unmarked ones split into past (due) and from today on (the plan)
    q.query<{ client: string; first_plan: Day; due_count: number; oldest_due: Day | null; next_workout: Day | null }>(
      `select a.client_user_id::text as client, min(a.day)::text as first_plan,
              (count(*) filter (where a.status = 'planned' and a.day < t.as_of))::int as due_count,
              (min(a.day) filter (where a.status = 'planned' and a.day < t.as_of))::text as oldest_due,
              (min(a.day) filter (where a.status = 'planned' and a.day >= t.as_of))::text as next_workout
         from ${t}
         join coach.calendar_activities a on a.gym_id = coach.current_gym_id() and a.client_user_id = t.client and a.type = 'workout' and a.published_at is not null and a.deleted_at is null and a.day >= t.joined_on and a.day <= t.as_of + ${MAX_FUTURE_DAYS}
        group by a.client_user_id`,
      [ids, asOfs, joined],
    ),
    q.query<Activity & { client: string }>(
      `select a.client_user_id::text as client, a.day::text as day, a.type, a.status
         from ${t}
         join coach.calendar_activities a on a.gym_id = coach.current_gym_id() and a.client_user_id = t.client and a.type = 'workout' and a.published_at is not null and a.deleted_at is null
          and a.day >= greatest(t.joined_on, t.as_of - 29) and a.day <= t.as_of`,
      [ids, asOfs, joined],
    ),
    q.query<{ client: string; day: Day; meals: number; kcal: number; proteinG: number }>(
      `select client_user_id::text as client, day::text as day, count(*)::int as meals,
              coalesce(sum(kcal), 0)::float8 as "kcal", coalesce(sum(protein_g), 0)::float8 as "proteinG"
         from coach_read.meals where client_user_id = any($1::uuid[]) and day >= $2::date and day <= $3::date group by client_user_id, day`,
      [ids, meals30From, asOfTo],
    ),
    q.query<{ client: string; kind: Target['kind']; setOn: Day; value: number }>(
      `select client_user_id::text as client, kind, day::text as "setOn", value from coach_read.effective_targets
        where client_user_id = any($1::uuid[]) and kind in ('calories', 'protein') and day <= $2::date order by day`,
      [ids, asOfTo],
    ),
    q.query<{ client: string; actor: string; at: Date }>(
      `select entity_id as client, actor_user_id::text as actor, at from coach.audit_log
        where entity = 'client' and entity_id = any($1::text[]) and actor_user_id is not null
          and action ~ '^(calendar|lifestyle|comment|reaction)[.]' and at >= $2::timestamptz`,
      [ids, eventsFrom],
    ),
  ])
  const byPlan = new Map(plan.rows.map((r) => [r.client, r]))
  const byRecent = group(recent.rows)
  const byMeal = group(meals.rows)
  const byTarget = group(targets.rows)
  const byEvent = group(events.rows)

  for (const i of info) {
    const client = i.row.client
    const p = byPlan.get(client)
    const touch = i.row.touchpoints_enabled
      ? touchpoints((byEvent.get(client) ?? []).map((e) => ({ actorId: e.actor, clientId: client, at: e.at })), i.asOf, i.row.week_reset_day, i.row.weekly_goal, i.timeZone)
      : null
    const facts: NeedFacts = {
      asOf: i.asOf,
      trainingOn: i.row.training_enabled,
      touchpointsOn: i.row.touchpoints_enabled,
      dueCount: i.row.training_enabled ? (p?.due_count ?? 0) : 0,
      oldestDue: i.row.training_enabled ? (p?.oldest_due ?? null) : null,
      nextWorkout: i.row.training_enabled ? (p?.next_workout ?? null) : null,
      touchpointsThisWeek: touch?.thisWeek ?? 0,
    }
    const needs = needsFrom(facts)
    const logs: NutritionDay[] = (byMeal.get(client) ?? []).filter((m) => m.day >= i.from30 && m.day <= i.asOf)
    out.set(client, {
      facts,
      needs,
      urgency: urgencyFrom(facts, needs),
      tile: {
        training30: i.row.training_enabled ? trainingPercent(byRecent.get(client) ?? [], i.asOf, 30, i.joinedOn, p?.first_plan ?? null) : null,
        nutrition30: i.row.nutrition_enabled ? nutritionPercent(logs, (byTarget.get(client) ?? []).filter((x) => x.setOn <= i.asOf), i.asOf, 30, i.joinedOn) : null,
        touchpoints: touch ? { goal: touch.goal, met: touch.met } : null,
        needs,
      },
    })
  }
  return out
}

/** One client's summary, or null when the caller may not see them (head coach: any active client of the gym; coach: their own). */
/** True when the caller may read this active client: the head coach any, a coach only their own (null = head coach). */
export async function clientVisible(q: Queryable, clientId: string, onlyMine: string | null): Promise<boolean> {
  const visible = await q.query(
    `select 1 from coach.gym_clients c
      where c.client_user_id = $1 and c.status = 'active'
        and ($2::uuid is null or exists (select 1 from coach.client_links l
                                         where l.client_user_id = c.client_user_id and l.status = 'active' and l.coach_user_id = $2))`,
    [clientId, onlyMine],
  )
  return visible.rows[0] !== undefined
}

export async function summaryFor(q: Queryable, clientId: string, onlyMine: string | null, now: Date): Promise<Summary | null> {
  if (!(await clientVisible(q, clientId, onlyMine))) return null
  return (await loadSummaries(q, [clientId], now)).get(clientId)?.summary ?? null
}

export function registerClientSummaryRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { id: string } }>('/v1/coach/clients/:id/summary', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const now = (deps.now ?? (() => new Date()))()

    const summary = await deps.db.run((q) => summaryFor(q, id.data, onlyMine, now), membership.gymId, account.id)
    if (!summary) throw new ApiError('NOT_FOUND')
    // health related numbers about a person: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return summary
  })
}
