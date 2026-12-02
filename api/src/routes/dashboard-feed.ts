import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { CLIENT_FROM } from './clients.ts'

// The Dashboard's Live feed (task D09.3 slice S3, spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.3 and
// 7.2). For now it holds the meals clients logged in the client app in the last 7 days; finished workouts join it
// once their done time is settled (open point O4). Read only: nothing here writes anything.
//
//   GET /v1/coach/dashboard/feed?coaches=&q=&cursor=&limit=10
//
// Which clients: active ones the caller can see (the head coach: the gym, narrowed by "Showing"; a coach: their
// own), narrowed by the header search, and only those with the nutrition service on. Newest first; the cursor is
// the last item's time and id, so items that arrive while paging never shift or repeat a page.

export const FEED_WINDOW_DAYS = 7
const MAX_FOODS = 10

const commaList = z
  .string()
  .max(2000)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))

const querySchema = z.object({
  q: z.string().trim().max(80).optional(),
  coaches: commaList.pipe(z.array(z.uuid()).max(50)).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

type Cursor = { at: string; id: string }
const cursorSchema = z.object({ at: z.iso.datetime({ offset: true }), id: z.uuid() })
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

type MealRow = {
  id: string
  client: string
  name: string | null
  day: string
  meal_type: string | null
  items: unknown
  kcal: number | null
  protein_g: number | null
  recorded_at: Date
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
         join coach_read.targets t on t.client_user_id = p.client and t.kind in ('calories', 'protein') and t.day <= p.day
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
    const { q, coaches, cursor, limit } = query.data
    const after = cursor ? decode(cursor) : null
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    const since = new Date(clock().getTime() - FEED_WINDOW_DAYS * 86_400_000)

    const result = await deps.db.run(async (tx) => {
      // the same client scope and search as Needs attention (dashboard.ts), plus the nutrition service
      const meals = await tx.query<MealRow>(
        `with scope as (
           select c.client_user_id, n.name from ${CLIENT_FROM}
            where c.status = 'active' and c.nutrition_enabled
              and ($1::uuid is null or lk.coach_user_id = $1)
              and ($2::text is null
                   or n.name ilike $2 escape '\\'
                   or exists (select 1 from coach.client_tag_links tl join coach.client_tags g on g.id = tl.tag_id
                              where tl.client_user_id = c.client_user_id and g.name ilike $2 escape '\\'))
              and ($3::uuid[] is null or lk.coach_user_id = any($3::uuid[]))
         )
         select m.id::text as id, m.client_user_id::text as client, s.name, m.day::text as day, m.meal_type, m.items,
                m.kcal::float8 as kcal, m.protein_g::float8 as protein_g, m.recorded_at
           from coach_read.meals m
           join scope s on s.client_user_id = m.client_user_id
          where m.recorded_at >= $4
            and ($5::timestamptz is null or (m.recorded_at, m.id) < ($5::timestamptz, $6::uuid))
          order by m.recorded_at desc, m.id desc
          limit $7`,
        [onlyMine, like, coaches && coaches.length > 0 ? coaches : null, since, after?.at ?? null, after?.id ?? null, limit + 1],
      )
      const page = meals.rows.slice(0, limit)
      const totals = await dayTotals(tx, [...new Map(page.map((m) => [`${m.client}|${m.day}`, { client: m.client, day: m.day }])).values()])
      const last = page.at(-1)
      return {
        items: page.map((m) => ({
          id: `meal:${m.client}:${m.id}`,
          kind: 'meal' as const,
          at: new Date(m.recorded_at).toISOString(),
          client: { userId: m.client, name: m.name },
          day: m.day,
          mealType: m.meal_type,
          foods: foodsOf(m.items),
          kcal: m.kcal,
          proteinG: m.protein_g,
          dayTotals: totals.get(`${m.client}|${m.day}`) ?? null,
        })),
        nextCursor: meals.rows.length > limit && last ? encode({ at: new Date(last.recorded_at).toISOString(), id: last.id }) : null,
      }
    }, membership.gymId, account.id)
    // what clients eat is health data: never kept by a browser or a proxy
    void reply.header('cache-control', 'private, no-store')
    return result
  })
}
