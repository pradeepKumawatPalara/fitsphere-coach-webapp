import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ALERT_KEYS, LOOKBACK_DAYS, alertRank, alertSettings, alertsOf, type Alert, type AlertFacts, type AlertKey, type AlertSettings } from '../compliance/alerts.ts'
import { addDays, dayDiff, toDay, type Day } from '../compliance/dates.ts'
import type { NutritionDay, Target } from '../compliance/nutrition.ts'
import { RECENT_WEEKS, recentWeeks, recentWeeksStart, type RecentWeeks } from '../compliance/recent-weeks.ts'
import type { Activity } from '../compliance/status.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'
import { loadSummaries } from './client-summary.ts'
import { CLIENT_FROM, DETAIL_SELECT, toItem, type Row } from './clients.ts'

// The Dashboard's Needs attention (task D09.2, decision CW-ADR-039, design board "01 · Dashboard | 2" and
// "01b" A and B). A coach sees only their own clients, the head coach the whole gym or one coach of it (the
// "Showing" switcher); a coach who names another coach gets nobody, as on the Clients list.
//
//   GET    /v1/coach/dashboard/alerts      clients with alerts, the count per rule, the snoozed count
//   POST   /v1/coach/clients/:id/snooze    hide one client's alerts from the caller until a day
//   DELETE /v1/coach/clients/:id/snooze    show them again now
//
// A snooze belongs to the person who set it: it hides all of that client's alerts from them alone, until
// 00:00 of the chosen day in the gym's time zone, at most 30 days ahead (CW-ADR-039, section 3).

const DEFAULT_ZONE = 'Asia/Kolkata'
const MAX_SNOOZE_DAYS = 30
const CHUNK = 100
const idSchema = z.uuid()

/** "a,b,c" into a trimmed list without empty parts. */
const commaList = z
  .string()
  .max(2000)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))

const querySchema = z.object({
  q: z.string().trim().max(80).optional(),
  coaches: commaList.pipe(z.array(z.uuid()).max(50)).optional(),
  /** Keep clients with any of these alerts. */
  alerts: commaList.pipe(z.array(z.enum(ALERT_KEYS)).max(ALERT_KEYS.length)).optional(),
  sort: z.enum(['urgent', 'name', 'newest']).default('urgent'),
  /** true: list the clients the caller has snoozed (that still have alerts) instead. */
  snoozed: z.enum(['true', 'false']).default('false'),
  limit: z.coerce.number().int().min(1).max(50).default(6),
  offset: z.coerce.number().int().min(0).default(0),
})

const snoozeSchema = z.strictObject({ until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })

const ORDER_BY = {
  urgent: `order by lower(coalesce(n.name, '')), c.client_user_id`,
  name: `order by lower(coalesce(n.name, '')), c.client_user_id`,
  newest: `order by c.started_at desc, c.client_user_id`,
} as const

type ClientRow = { client: string; started_at: Date; time_zone: string | null; training_enabled: boolean; nutrition_enabled: boolean; gym_zone: string | null }

function group<T extends { client: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const r of rows) out.set(r.client, [...(out.get(r.client) ?? []), r])
  return out
}
const minDay = (days: Day[]): Day => days.reduce((a, b) => (a < b ? a : b))
const maxDay = (days: Day[]): Day => days.reduce((a, b) => (a > b ? a : b))

/**
 * The facts the alert rules need, for many clients of the caller's gym, with one query per kind of data:
 * the last LOOKBACK_DAYS days of workouts and meals, the unmarked workouts of all time, the targets, the
 * latest weigh-in and the plan that covers today. Ids that are not clients of the gym are left out.
 */
export async function loadAlertFacts(q: Queryable, clientIds: string[], now: Date): Promise<Map<string, AlertFacts>> {
  const out = new Map<string, AlertFacts>()
  if (clientIds.length === 0) return out

  const clients = (
    await q.query<ClientRow>(
      `select c.client_user_id::text as client, c.started_at, c.time_zone, c.training_enabled, c.nutrition_enabled, g.timezone as gym_zone
         from coach.gym_clients c join coach.gyms g on g.id = c.gym_id
        where c.client_user_id = any($1::uuid[])`,
      [clientIds],
    )
  ).rows
  if (clients.length === 0) return out

  const info = clients.map((c) => {
    const timeZone = c.time_zone ?? c.gym_zone ?? DEFAULT_ZONE
    const asOf = toDay(now, timeZone)
    return { row: c, asOf, joinedOn: toDay(c.started_at, timeZone), from: addDays(asOf, -LOOKBACK_DAYS) }
  })
  const ids = info.map((i) => i.row.client)
  const asOfs = info.map((i) => i.asOf)
  const joined = info.map((i) => i.joinedOn)
  const from = minDay(info.map((i) => i.from))
  const to = maxDay(asOfs)
  const t = 'unnest($1::uuid[], $2::date[], $3::date[]) as t(client, as_of, joined_on)'

  const [plan, recent, meals, targets, weighIns, plans] = await Promise.all([
    q.query<{ client: string; first_plan: Day; due_count: number }>(
      `select a.client_user_id::text as client, min(a.day)::text as first_plan,
              (count(*) filter (where a.status = 'planned' and a.day < t.as_of))::int as due_count
         from ${t}
         join coach.calendar_activities a on a.gym_id = coach.current_gym_id() and a.client_user_id = t.client and a.type = 'workout' and a.day >= t.joined_on
        group by a.client_user_id`,
      [ids, asOfs, joined],
    ),
    q.query<Activity & { client: string }>(
      `select a.client_user_id::text as client, a.day::text as day, a.type, a.status, a.position
         from ${t}
         join coach.calendar_activities a on a.gym_id = coach.current_gym_id() and a.client_user_id = t.client and a.type = 'workout'
          and a.day >= greatest(t.joined_on, t.as_of - ${LOOKBACK_DAYS}) and a.day <= t.as_of`,
      [ids, asOfs, joined],
    ),
    q.query<NutritionDay & { client: string }>(
      `select client_user_id::text as client, day::text as day, count(*)::int as meals,
              coalesce(sum(kcal), 0)::float8 as "kcal", coalesce(sum(protein_g), 0)::float8 as "proteinG"
         from coach_read.meals where client_user_id = any($1::uuid[]) and day >= $2::date and day <= $3::date group by client_user_id, day`,
      [ids, from, to],
    ),
    q.query<Target & { client: string }>(
      `select client_user_id::text as client, kind, day::text as "setOn", value from coach_read.effective_targets
        where client_user_id = any($1::uuid[]) and kind in ('calories', 'protein') and day <= $2::date order by day`,
      [ids, to],
    ),
    q.query<{ client: string; last: Day }>(
      `select w.client_user_id::text as client, max(w.day)::text as last
         from ${t} join coach_read.weigh_ins w on w.client_user_id = t.client and w.day <= t.as_of
        group by w.client_user_id`,
      [ids, asOfs, joined],
    ),
    q.query<{ client: string; plan_end: Day; next_plan: boolean }>(
      `select t.client::text as client, cur.end_date::text as plan_end,
              exists (select 1 from coach.client_plans nx
                       where nx.gym_id = coach.current_gym_id() and nx.client_user_id = t.client and nx.start_date > cur.end_date) as next_plan
         from ${t}
         join lateral (
           select p.end_date from coach.client_plans p
            where p.gym_id = coach.current_gym_id() and p.client_user_id = t.client and p.start_date <= t.as_of and p.end_date >= t.as_of
            order by p.end_date desc limit 1
         ) cur on true`,
      [ids, asOfs, joined],
    ),
  ])
  const byPlan = new Map(plan.rows.map((r) => [r.client, r]))
  const byRecent = group(recent.rows)
  const byMeal = group(meals.rows)
  const byTarget = group(targets.rows)
  const byWeigh = new Map(weighIns.rows.map((r) => [r.client, r.last]))
  const byPlanEnd = new Map(plans.rows.map((r) => [r.client, r]))

  for (const i of info) {
    const client = i.row.client
    const p = byPlan.get(client)
    const end = byPlanEnd.get(client)
    out.set(client, {
      asOf: i.asOf,
      joinedOn: i.joinedOn,
      trainingOn: i.row.training_enabled,
      nutritionOn: i.row.nutrition_enabled,
      workouts: byRecent.get(client) ?? [],
      firstWorkout: p?.first_plan ?? null,
      dueCount: p?.due_count ?? 0,
      nutritionDays: (byMeal.get(client) ?? []).filter((m) => m.day <= i.asOf),
      targets: (byTarget.get(client) ?? []).filter((x) => x.setOn <= i.asOf),
      lastWeighIn: byWeigh.get(client) ?? null,
      planEnd: end?.plan_end ?? null,
      nextPlan: end?.next_plan ?? false,
    })
  }
  return out
}

/**
 * The last 4 weeks and this week's workouts of the clients on one page of Needs attention (the expanded row,
 * spec D09.3 section 5.7). Null for a client whose training is switched off, as their training numbers are.
 */
async function loadRecentWeeks(q: Queryable, clientIds: string[], now: Date): Promise<Map<string, RecentWeeks | null>> {
  const out = new Map<string, RecentWeeks | null>()
  if (clientIds.length === 0) return out
  const clients = (
    await q.query<{ client: string; time_zone: string | null; gym_zone: string | null; training_enabled: boolean; week_reset_day: number }>(
      `select c.client_user_id::text as client, c.time_zone, g.timezone as gym_zone, c.training_enabled, coalesce(s.week_reset_day, 1)::int as week_reset_day
         from coach.gym_clients c join coach.gyms g on g.id = c.gym_id left join coach.gym_settings s on s.gym_id = c.gym_id
        where c.client_user_id = any($1::uuid[])`,
      [clientIds],
    )
  ).rows
  const info = clients.map((c) => {
    const asOf = toDay(now, c.time_zone ?? c.gym_zone ?? DEFAULT_ZONE)
    const from = recentWeeksStart(asOf, c.week_reset_day)
    return { row: c, asOf, from, to: addDays(from, 7 * RECENT_WEEKS - 1) }
  })
  const on = info.filter((i) => i.row.training_enabled)
  const workouts =
    on.length === 0
      ? []
      : (
          await q.query<Activity & { client: string }>(
            `select a.client_user_id::text as client, a.day::text as day, a.type, a.status, a.position
               from unnest($1::uuid[], $2::date[], $3::date[]) as t(client, from_day, to_day)
               join coach.calendar_activities a on a.gym_id = coach.current_gym_id() and a.client_user_id = t.client and a.type = 'workout'
                and a.day >= t.from_day and a.day <= t.to_day`,
            [on.map((i) => i.row.client), on.map((i) => i.from), on.map((i) => i.to)],
          )
        ).rows
  const byClient = group(workouts)
  for (const i of info) out.set(i.row.client, i.row.training_enabled ? recentWeeks(byClient.get(i.row.client) ?? [], i.asOf, i.row.week_reset_day) : null)
  return out
}

/** The alerts of many clients, worked out in chunks so one query never carries a whole gym. */
async function alertsInChunks(q: Queryable, ids: string[], settings: AlertSettings, now: Date): Promise<Map<string, Alert[]>> {
  const out = new Map<string, Alert[]>()
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (const [id, facts] of await loadAlertFacts(q, ids.slice(i, i + CHUNK), now)) out.set(id, alertsOf(facts, settings))
  }
  return out
}

export function registerDashboardRoutes(app: FastifyInstance, deps: Deps) {
  const clock = () => (deps.now ?? (() => new Date()))()

  app.get('/v1/coach/dashboard/alerts', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = querySchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { q, coaches, alerts: wanted, sort, snoozed, limit, offset } = query.data
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    const now = clock()

    const result = await deps.db.run(async (tx) => {
      const where = `c.status = 'active'
        and ($1::uuid is null or lk.coach_user_id = $1)
        and ($2::text is null
             or n.name ilike $2 escape '\\'
             or exists (select 1 from coach.client_tag_links tl join coach.client_tags g on g.id = tl.tag_id
                        where tl.client_user_id = c.client_user_id and g.name ilike $2 escape '\\'))
        and ($3::uuid[] is null or lk.coach_user_id = any($3::uuid[]))`
      const ids = (
        await tx.query<{ client_user_id: string }>(`select c.client_user_id from ${CLIENT_FROM} where ${where} ${ORDER_BY[sort]}`, [
          onlyMine,
          like,
          coaches && coaches.length > 0 ? coaches : null,
        ])
      ).rows.map((r) => r.client_user_id)

      const settings = alertSettings(
        (await tx.query<{ rule: string; threshold: number | null; enabled: boolean }>(
          'select rule, threshold::float8 as threshold, enabled from coach.alert_settings where gym_id = coach.current_gym_id()',
        )).rows,
      )
      const snoozes = new Map(
        (
          await tx.query<{ client: string; until: Date }>(
            'select client_user_id::text as client, snoozed_until as until from coach.alert_snoozes where coach_user_id = $1 and snoozed_until > $2',
            [account.id, now],
          )
        ).rows.map((r) => [r.client, r.until]),
      )
      const alerts = await alertsInChunks(tx, ids, settings, now)

      const withAlerts = ids.filter((id) => (alerts.get(id)?.length ?? 0) > 0)
      const showing = withAlerts.filter((id) => !snoozes.has(id))
      const hidden = withAlerts.filter((id) => snoozes.has(id))
      // Several filters ticked: a client must have EVERY one of them (Dashboard owner, 2 Dec 2026; spec D09.3 5.6).
      // The count on each filter is how many (not snoozed) clients the list would show with that filter ticked
      // as well as those already ticked, so a count always equals the rows it leads to (FUNC-021).
      const picked = wanted ?? []
      const keysOf = (id: string) => new Set((alerts.get(id) ?? []).map((a) => a.key))
      const hasAll = (id: string, keys: readonly AlertKey[]) => {
        const has = keysOf(id)
        return keys.every((k) => has.has(k))
      }
      const counts = Object.fromEntries(ALERT_KEYS.map((k) => [k, 0])) as Record<AlertKey, number>
      for (const id of showing) for (const k of keysOf(id)) if (hasAll(id, picked)) counts[k] += 1

      let kept = (snoozed === 'true' ? hidden : showing).filter((id) => picked.length === 0 || hasAll(id, picked))
      // Array.sort is stable: clients that tie stay in name order
      if (sort === 'urgent') kept = [...kept].sort((a, b) => alertRank(alerts.get(a) ?? []) - alertRank(alerts.get(b) ?? []))
      const pageIds = kept.slice(offset, offset + limit)

      const rows = await tx.query<Row>(
        `${DETAIL_SELECT} from ${CLIENT_FROM} where c.client_user_id = any($1::uuid[]) order by array_position($1::uuid[], c.client_user_id)`,
        [pageIds],
      )
      const loaded = await loadSummaries(tx, pageIds, now)
      const recent = await loadRecentWeeks(tx, pageIds, now)
      return {
        total: kept.length,
        all: showing.length,
        snoozed: hidden.length,
        counts,
        clients: rows.rows.map((r) => ({
          ...toItem(r, loaded.get(r.client_user_id)),
          alerts: alerts.get(r.client_user_id) ?? [],
          snoozedUntil: snoozes.get(r.client_user_id)?.toISOString() ?? null,
          recent: recent.get(r.client_user_id) ?? null,
        })),
      }
    }, membership.gymId, account.id)
    // health related facts about people: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return result
  })

  app.post<{ Params: { id: string } }>('/v1/coach/clients/:id/snooze', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = snoozeSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const until = body.data.until
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const now = clock()

    return deps.db.run(async (tx) => {
      const client = await accessibleClient(tx, id.data, onlyMine)
      if (client.status !== 'active') throw new ApiError('NOT_FOUND')
      const zone = (await tx.query<{ zone: string | null }>('select timezone as zone from coach.gyms where id = coach.current_gym_id()')).rows[0]?.zone ?? DEFAULT_ZONE
      const today = toDay(now, zone)
      let ahead: number
      try {
        ahead = dayDiff(until, today)
      } catch {
        throw new ApiError('VALIDATION_FAILED') // 2026-02-30 and the like
      }
      if (ahead < 1 || ahead > MAX_SNOOZE_DAYS) throw new ApiError('VALIDATION_FAILED')
      const saved = await tx.query<{ snoozed_until: Date }>(
        `insert into coach.alert_snoozes (gym_id, coach_user_id, client_user_id, snoozed_until)
         values ($1, $2, $3, ($4::date)::timestamp at time zone $5)
         on conflict (coach_user_id, client_user_id) do update set snoozed_until = excluded.snoozed_until, created_at = now()
         returning snoozed_until`,
        [membership.gymId, account.id, id.data, until, zone],
      )
      await audit(tx, membership.gymId, account.id, 'alert.snooze', id.data, { until })
      return { until, snoozedUntil: new Date(saved.rows[0]?.snoozed_until ?? now).toISOString() }
    }, membership.gymId, account.id)
  })

  app.delete<{ Params: { id: string } }>('/v1/coach/clients/:id/snooze', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id

    return deps.db.run(async (tx) => {
      await accessibleClient(tx, id.data, onlyMine)
      const removed = await tx.query('delete from coach.alert_snoozes where coach_user_id = $1 and client_user_id = $2 returning id', [account.id, id.data])
      if (removed.rows.length > 0) await audit(tx, membership.gymId, account.id, 'alert.unsnooze', id.data, {})
      return { ok: true }
    }, membership.gymId, account.id)
  })
}
