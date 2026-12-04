import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { addDays } from '../compliance/dates.ts'
import { dayStartInstant } from '../compliance/period.ts'
import { ApiError } from '../errors.ts'
import { CLIENT_FROM } from './clients.ts'
import { rangeFields, rangeOf } from './date-range.ts'

// The Dashboard's Live feed (task D09.3 slice S3, spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.3 and
// 7.2): what clients did in the client app in the last 7 days, newest first. Read only: nothing here writes anything.
//
//   GET /v1/coach/dashboard/feed?type=all|workout|meal&coaches=&q=&cursor=&limit=10
//
// Two kinds of item:
//   * meal     a row the client logged (coach_read.meals), at its recorded time;
//   * workout  a published calendar workout marked done, at the time the client logged it. The calendar item does not
//              hold that time, so it comes from the client's logged workout (coach_read.workouts), paired with the
//              same rule as the Clients tab's workout results (api/src/routes/calendar-results.ts, task D07.1): on one
//              client's day, the n-th calendar workout (by position, then created) goes with the n-th logged workout
//              (by time). When the phone sends `plan_activity_id`, that pairing changes there and here together.
//              A done workout with no logged workout to pair with has no time, so it is not in the feed.
//
// Which clients: active ones the caller can see (the head coach: the gym, narrowed by "Showing"; a coach: their
// own), narrowed by the header search; meals only with the nutrition service on, workouts only with training on.
// The cursor is the last item's time and key, so items that arrive while paging never shift or repeat a page.

export const FEED_WINDOW_DAYS = 7
const MAX_FOODS = 10

const commaList = z
  .string()
  .max(2000)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))

const querySchema = z.object({
  type: z.enum(['all', 'workout', 'meal']).default('all'),
  q: z.string().trim().max(80).optional(),
  coaches: commaList.pipe(z.array(z.uuid()).max(50)).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  /** The Dashboard's date range (CW-ADR-054), both days or neither. Left out: the last 7 days. */
  ...rangeFields,
})

/** The last item of a page: its time and its key ("meal:<client>:<id>" or "workout:<calendar id>"). */
type Cursor = { at: string; key: string }
const cursorSchema = z.object({ at: z.iso.datetime({ offset: true }), key: z.string().regex(/^(meal:[0-9a-f-]{36}:|workout:)[0-9a-f-]{36}$/) })
const encode = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')
function decode(raw: string): Cursor {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')))
    if (parsed.success) return parsed.data
  } catch {
    // fall through
  }
  throw new ApiError('VALIDATION_FAILED')
}

type FeedRow = {
  key: string
  kind: 'meal' | 'workout'
  at: Date
  client: string
  name: string | null
  day: string
  meal_type: string | null
  items: unknown
  kcal: number | null
  protein_g: number | null
  activity_id: string | null
  title: string | null
  duration_seconds: number | null
}

/** The food names (and grams, when given) of a meal's items, however the client app shaped them. */
export function foodsOf(items: unknown): Array<{ name: string; grams: number | null }> {
  if (!Array.isArray(items)) return []
  return items
    .flatMap((item: unknown) => {
      if (typeof item !== 'object' || item === null) return []
      const o = item as Record<string, unknown>
      const name = typeof o.name === 'string' ? o.name.trim() : ''
      if (!name) return []
      return [{ name: name.slice(0, 80), grams: typeof o.grams === 'number' && Number.isFinite(o.grams) ? o.grams : null }]
    })
    .slice(0, MAX_FOODS)
}

const seconds = (v: number | null): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)

/** Each client-day's totals so far, and the calorie and protein targets in force that day. */
async function dayTotals(q: Queryable, pairs: Array<{ client: string; day: string }>) {
  const out = new Map<string, { kcal: number; proteinG: number; kcalTarget: number | null; proteinTarget: number | null }>()
  if (pairs.length === 0) return out
  const clients = pairs.map((p) => p.client)
  const days = pairs.map((p) => p.day)
  const [sums, targets] = await Promise.all([
    q.query<{ client: string; day: string; kcal: number; protein: number }>(
      `select m.client_user_id::text as client, m.day::text as day, coalesce(sum(m.kcal), 0)::float8 as kcal, coalesce(sum(m.protein_g), 0)::float8 as protein
         from unnest($1::uuid[], $2::date[]) as p(client, day)
         join coach_read.meals m on m.client_user_id = p.client and m.day = p.day
        group by m.client_user_id, m.day`,
      [clients, days],
    ),
    q.query<{ client: string; day: string; kind: string; value: number }>(
      `select distinct on (p.client, p.day, t.kind) p.client::text as client, p.day::text as day, t.kind, t.value::float8 as value
         from unnest($1::uuid[], $2::date[]) as p(client, day)
         join coach_read.effective_targets t on t.client_user_id = p.client and t.kind in ('calories', 'protein') and t.day <= p.day
        order by p.client, p.day, t.kind, t.day desc`,
      [clients, days],
    ),
  ])
  for (const s of sums.rows) out.set(`${s.client}|${s.day}`, { kcal: s.kcal, proteinG: s.protein, kcalTarget: null, proteinTarget: null })
  for (const t of targets.rows) {
    const row = out.get(`${t.client}|${t.day}`)
    if (!row) continue
    if (t.kind === 'calories') row.kcalTarget = t.value
    else row.proteinTarget = t.value
  }
  return out
}

export function registerDashboardFeedRoutes(app: FastifyInstance, deps: Deps) {
  const clock = () => (deps.now ?? (() => new Date()))()

  app.get('/v1/coach/dashboard/feed', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = querySchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { type, q, coaches, cursor, limit } = query.data
    const range = rangeOf(query.data)
    const after = cursor ? decode(cursor) : null
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    const result = await deps.db.run(async (tx) => {
      // the last 7 days, or the chosen dates: from the start of the first day to the end of the last, in the gym's zone
      let since = new Date(clock().getTime() - FEED_WINDOW_DAYS * 86_400_000)
      let until = new Date(clock().getTime() + 86_400_000)
      if (range) {
        const zone = (await tx.query<{ zone: string | null }>('select timezone as zone from coach.gyms where id = coach.current_gym_id()')).rows[0]?.zone ?? 'Asia/Kolkata'
        since = dayStartInstant(range.start, zone)
        until = dayStartInstant(addDays(range.end, 1), zone)
      }
      // the same client scope and search as Needs attention (dashboard.ts)
      const rows = await tx.query<FeedRow>(
        `with scope as (
           select c.client_user_id, n.name, c.training_enabled, c.nutrition_enabled from ${CLIENT_FROM}
            where c.status = 'active'
              and ($1::uuid is null or lk.coach_user_id = $1)
              and ($2::text is null
                   or n.name ilike $2 escape '\\'
                   or exists (select 1 from coach.client_tag_links tl join coach.client_tags g on g.id = tl.tag_id
                              where tl.client_user_id = c.client_user_id and g.name ilike $2 escape '\\'))
              and ($3::uuid[] is null or lk.coach_user_id = any($3::uuid[]))
         ),
         meals as (
           select ('meal:' || m.client_user_id::text || ':' || m.id::text) as key, 'meal'::text as kind, m.recorded_at as at,
                  m.client_user_id::text as client, s.name, m.day::text as day, m.meal_type, m.items,
                  m.kcal::float8 as kcal, m.protein_g::float8 as protein_g,
                  null::text as activity_id, null::text as title, null::float8 as duration_seconds
             from coach_read.meals m
             join scope s on s.client_user_id = m.client_user_id and s.nutrition_enabled
            where $4::text in ('all', 'meal') and m.recorded_at >= $5 and m.recorded_at < $9
         ),
         -- the pairing of calendar-results.ts: the n-th calendar workout of a client's day with the n-th logged one
         planned as (
           select a.id, a.client_user_id, a.day, a.title, a.status, a.published_at,
                  row_number() over (partition by a.client_user_id, a.day order by a.position, a.created_at, a.id) as n
             from coach.calendar_activities a
             join scope s on s.client_user_id = a.client_user_id and s.training_enabled
            where $4::text in ('all', 'workout') and a.gym_id = coach.current_gym_id()
              and a.type = 'workout' and a.deleted_at is null and a.day >= ($5::timestamptz)::date - 1
         ),
         logged as (
           select w.client_user_id, w.day, w.recorded_at, w.timer_counted_seconds,
                  row_number() over (partition by w.client_user_id, w.day order by w.recorded_at, w.id) as n
             from coach_read.workouts w
             join scope s on s.client_user_id = w.client_user_id and s.training_enabled
            where $4::text in ('all', 'workout') and w.day >= ($5::timestamptz)::date - 1
         ),
         workouts as (
           select ('workout:' || p.id::text) as key, 'workout'::text as kind, l.recorded_at as at,
                  p.client_user_id::text as client, s.name, p.day::text as day, null::text as meal_type, null::jsonb as items,
                  null::float8 as kcal, null::float8 as protein_g,
                  p.id::text as activity_id, p.title, l.timer_counted_seconds::float8 as duration_seconds
             from planned p
             join logged l on l.client_user_id = p.client_user_id and l.day = p.day and l.n = p.n
             join scope s on s.client_user_id = p.client_user_id
            where p.status = 'done' and p.published_at is not null and l.recorded_at >= $5 and l.recorded_at < $9
         )
         select * from (select * from meals union all select * from workouts) f
          where ($6::timestamptz is null or (f.at, f.key) < ($6::timestamptz, $7::text))
          order by f.at desc, f.key desc
          limit $8`,
        [onlyMine, like, coaches && coaches.length > 0 ? coaches : null, type, since, after?.at ?? null, after?.key ?? null, limit + 1, until],
      )
      const page = rows.rows.slice(0, limit)
      const meals = page.filter((r) => r.kind === 'meal')
      const totals = await dayTotals(tx, [...new Map(meals.map((m) => [`${m.client}|${m.day}`, { client: m.client, day: m.day }])).values()])
      const last = page.at(-1)
      return {
        items: page.map((r) => {
          const common = { id: r.key, at: new Date(r.at).toISOString(), client: { userId: r.client, name: r.name }, day: r.day }
          return r.kind === 'workout'
            ? { ...common, kind: 'workout' as const, activityId: r.activity_id ?? '', title: r.title, durationSeconds: seconds(r.duration_seconds) }
            : {
                ...common,
                kind: 'meal' as const,
                mealType: r.meal_type,
                foods: foodsOf(r.items),
                kcal: r.kcal,
                proteinG: r.protein_g,
                dayTotals: totals.get(`${r.client}|${r.day}`) ?? null,
              }
        }),
        nextCursor: rows.rows.length > limit && last ? encode({ at: new Date(last.at).toISOString(), key: last.key }) : null,
      }
    }, membership.gymId, account.id)
    // what clients eat and do is health data: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return result
  })
}
