import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ALERT_KEYS, LOOKBACK_DAYS, alertRank, alertSettings, alertsOf, type Alert, type AlertFacts, type AlertKey, type AlertSettings } from '../compliance/alerts.ts'
import { addDays, dayDiff, toDay, type Day } from '../compliance/dates.ts'
import { touchpointsBetween } from '../compliance/touchpoints.ts'
import { dayStartInstant, periodRange, type PeriodRange } from '../compliance/period.ts'
import type { NutritionDay, Target } from '../compliance/nutrition.ts'
import { RECENT_WEEKS, recentWeeks, recentWeeksStart, type RecentWeeks } from '../compliance/recent-weeks.ts'
import type { Activity } from '../compliance/status.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'
import { loadSummaries } from './client-summary.ts'
import { CLIENT_FROM, DETAIL_SELECT, toItem, type Row } from './clients.ts'
import { rangeFields, rangeOf } from './date-range.ts'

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
  /** The Dashboard's date range (CW-ADR-054), both days or neither. Left out: the rules as they stand right now. */
  ...rangeFields,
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

type ClientRow = {
  client: string
  started_at: Date
  time_zone: string | null
  training_enabled: boolean
  nutrition_enabled: boolean
  gym_zone: string | null
}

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
export async function loadAlertFacts(q: Queryable, clientIds: string[], now: Date, range?: PeriodRange): Promise<Map<string, AlertFacts>> {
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
    const today = toDay(now, timeZone)
    // a range in the past is judged as it stood when it ended: the day after it plays "today"
    const asOf = range && range.end < today ? addDays(range.end, 1) : today
    // the last day to read facts from: the range's end, or today
    const upto = range && range.end < today ? range.end : today
    // a range reaches back to its first day, a year further than the usual 30
    const from = range && range.start < addDays(asOf, -LOOKBACK_DAYS) ? range.start : addDays(asOf, -LOOKBACK_DAYS)
    return { row: c, asOf, upto, joinedOn: toDay(c.started_at, timeZone), from }
  })
  const ids = info.map((i) => i.row.client)
  const asOfs = info.map((i) => i.asOf)
  const joined = info.map((i) => i.joinedOn)
  const froms = info.map((i) => i.from)
  const uptos = info.map((i) => i.upto)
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
         from unnest($1::uuid[], $2::date[], $3::date[], $4::date[]) as t(client, as_of, joined_on, from_day)
         join coach.calendar_activities a on a.gym_id = coach.current_gym_id() and a.client_user_id = t.client and a.type = 'workout'
          and a.day >= greatest(t.joined_on, t.from_day) and a.day <= t.as_of`,
      [ids, asOfs, joined, froms],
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
         from unnest($1::uuid[], $2::date[]) as t(client, upto) join coach_read.weigh_ins w on w.client_user_id = t.client and w.day <= t.upto
        group by w.client_user_id`,
      [ids, uptos],
    ),
    // today's plan; in a range, the plan that ends inside it (the latest, if several)
    q.query<{ client: string; plan_end: Day; next_plan: boolean }>(
      `select t.client::text as client, cur.end_date::text as plan_end,
              exists (select 1 from coach.client_plans nx
                       where nx.gym_id = coach.current_gym_id() and nx.client_user_id = t.client and nx.start_date > cur.end_date) as next_plan
         from ${t}
         join lateral (
           select p.end_date from coach.client_plans p
            where p.gym_id = coach.current_gym_id() and p.client_user_id = t.client
              and ($4::boolean is false and p.start_date <= t.as_of and p.end_date >= t.as_of
                   or $4::boolean is true and p.end_date >= $5::date and p.end_date <= $6::date)
            order by p.end_date desc limit 1
         ) cur on true`,
      [ids, asOfs, joined, range !== undefined, range?.start ?? '1970-01-01', range?.end ?? '1970-01-01'],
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
      ...(range ? { period: range } : {}),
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
async function alertsInChunks(q: Queryable, ids: string[], settings: AlertSettings, now: Date, range?: PeriodRange): Promise<Map<string, Alert[]>> {
  const out = new Map<string, Alert[]>()
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (const [id, facts] of await loadAlertFacts(q, ids.slice(i, i + CHUNK), now, range)) out.set(id, alertsOf(facts, settings))
  }
  return out
}

/** The clients in scope: $1 the caller when not the head coach, $2 a name search, $3 the coaches to show. */
const SCOPE_WHERE = `c.status = 'active'
        and ($1::uuid is null or lk.coach_user_id = $1)
        and ($2::text is null
             or n.name ilike $2 escape '\\'
             or exists (select 1 from coach.client_tag_links tl join coach.client_tags g on g.id = tl.tag_id
                        where tl.client_user_id = c.client_user_id and g.name ilike $2 escape '\\'))
        and ($3::uuid[] is null or lk.coach_user_id = any($3::uuid[]))`

const touchpointsQuerySchema = z.object({
  coaches: commaList.pipe(z.array(z.uuid()).max(50)).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  offset: z.coerce.number().int().min(0).default(0),
  ...rangeFields,
})

/** Weeks a date range spans, counted up: 1 to 7 days is one week, 8 to 14 two, and so on. */
export const weeksIn = (range: PeriodRange): number => Math.max(1, Math.ceil((dayDiff(range.end, range.start) + 1) / 7))

/**
 * The clients behind each Needs-attention card for a date range (CW-ADR-054), on the same scope and rules as the
 * alerts list and not snoozed by the caller, so a follow-up task always matches the card it comes from.
 */
export async function rangeAlertClients(
  tx: Queryable,
  o: { onlyMine: string | null; coaches: string[] | null; accountId: string; now: Date; range: PeriodRange },
): Promise<Map<AlertKey, string[]>> {
  const ids = (
    await tx.query<{ client_user_id: string }>(`select c.client_user_id from ${CLIENT_FROM} where ${SCOPE_WHERE} ${ORDER_BY.name}`, [
      o.onlyMine,
      null,
      o.coaches && o.coaches.length > 0 ? o.coaches : null,
    ])
  ).rows.map((r) => r.client_user_id)
  const settings = alertSettings(
    (await tx.query<{ rule: string; threshold: number | null; enabled: boolean }>(
      'select rule, threshold::float8 as threshold, enabled from coach.alert_settings where gym_id = coach.current_gym_id()',
    )).rows,
  )
  const snoozed = new Set(
    (
      await tx.query<{ client: string }>('select client_user_id::text as client from coach.alert_snoozes where coach_user_id = $1 and snoozed_until > $2', [
        o.accountId,
        o.now,
      ])
    ).rows.map((r) => r.client),
  )
  const alerts = await alertsInChunks(tx, ids, settings, o.now, o.range)
  const out = new Map<AlertKey, string[]>(ALERT_KEYS.map((k) => [k, []]))
  for (const [id, list] of alerts) if (!snoozed.has(id)) for (const a of list) out.get(a.key)?.push(id)
  return out
}

export function registerDashboardRoutes(app: FastifyInstance, deps: Deps) {
  const clock = () => (deps.now ?? (() => new Date()))()

  // "Touchpoints" over the Dashboard's dates (CW-ADR-054): the active clients with touchpoints switched on whom the
  // coaches have not touched often enough in the range. "Often enough" is the gym's weekly goal times the weeks the
  // range spans (a goal of 2 a week asks 8 in a 4-week month); with no weekly goal nobody is listed. A touchpoint is
  // counted as everywhere else (compliance/touchpoints.ts). Fewest first, then the longest since the last contact.
  //
  //   GET /v1/coach/dashboard/touchpoints?from=&to=&coaches=&limit=&offset=      without dates: the gym's current week
  app.get('/v1/coach/dashboard/touchpoints', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = touchpointsQuerySchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { coaches, limit, offset } = query.data
    const asked = rangeOf(query.data)
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const now = clock()

    const result = await deps.db.run(async (tx) => {
      const gym = (
        await tx.query<{ zone: string | null; week_reset_day: number; goal: number }>(
          `select g.timezone as zone, coalesce(s.week_reset_day, 1)::int as week_reset_day, coalesce(s.touchpoint_weekly_goal, 1)::int as goal
             from coach.gyms g left join coach.gym_settings s on s.gym_id = g.id where g.id = coach.current_gym_id()`,
        )
      ).rows[0]
      const gymZone = gym?.zone ?? DEFAULT_ZONE
      const range = asked ?? periodRange('week', toDay(now, gymZone), gym?.week_reset_day ?? 1)
      const goal = gym?.goal ?? 1
      const required = goal * weeksIn(range)
      if (required === 0) return { total: 0, goal, required, clients: [] }

      const clients = (
        await tx.query<{ client: string; name: string | null; time_zone: string | null; last_contact_at: Date | null }>(
          `select c.client_user_id::text as client, n.name, c.time_zone,
                  (select max(a.at) from coach.audit_log a
                    where a.entity = 'client' and a.entity_id = c.client_user_id::text and a.actor_user_id is not null
                      and a.action ~ '^(calendar|lifestyle|comment|reaction)[.]') as last_contact_at
             from ${CLIENT_FROM} where ${SCOPE_WHERE} and c.touchpoints_enabled`,
          [onlyMine, null, coaches && coaches.length > 0 ? coaches : null],
        )
      ).rows
      const ids = clients.map((c) => c.client)
      // a day of slack each side, as every client's own time zone decides which day an action falls on
      const events = ids.length === 0
        ? []
        : (
            await tx.query<{ client: string; actor: string; at: Date }>(
              `select entity_id as client, actor_user_id::text as actor, at from coach.audit_log
                where entity = 'client' and entity_id = any($1::text[]) and actor_user_id is not null
                  and action ~ '^(calendar|lifestyle|comment|reaction)[.]' and at >= $2::timestamptz and at < $3::timestamptz`,
              [ids, dayStartInstant(addDays(range.start, -1), gymZone), dayStartInstant(addDays(range.end, 2), gymZone)],
            )
          ).rows
      const byClient = new Map<string, Array<{ actorId: string; clientId: string; at: Date }>>()
      for (const e of events) byClient.set(e.client, [...(byClient.get(e.client) ?? []), { actorId: e.actor, clientId: e.client, at: e.at }])

      const short = clients
        .map((c) => ({ c, count: touchpointsBetween(byClient.get(c.client) ?? [], range.start, range.end, c.time_zone ?? gymZone) }))
        .filter((x) => x.count < required)
        // fewest touchpoints first, then the longest since any contact (never touched first), then by name
        .sort((a, b) => a.count - b.count || (a.c.last_contact_at?.getTime() ?? 0) - (b.c.last_contact_at?.getTime() ?? 0) || (a.c.name ?? '').localeCompare(b.c.name ?? ''))
      return {
        total: short.length,
        goal,
        required,
        clients: short.slice(offset, offset + limit).map(({ c, count }) => ({
          userId: c.client,
          name: c.name,
          lastContactAt: c.last_contact_at ? new Date(c.last_contact_at).toISOString() : null,
          touchpoints: count,
        })),
      }
    }, membership.gymId, account.id)
    // names and contact history of clients: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return result
  })

  app.get('/v1/coach/dashboard/alerts', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = querySchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { q, coaches, alerts: wanted, sort, snoozed, limit, offset } = query.data
    const range = rangeOf(query.data) ?? undefined
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    const now = clock()

    const result = await deps.db.run(async (tx) => {
      const where = SCOPE_WHERE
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
      const alerts = await alertsInChunks(tx, ids, settings, now, range)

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
