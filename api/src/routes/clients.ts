import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { NEED_KEYS, compareUrgency, needsOf, overviewOf, type NeedKey, type Urgency } from '../compliance/needs.ts'
import type { Queryable } from '../db.ts'
import type { Account, Membership } from '../accounts.ts'
import { ApiError } from '../errors.ts'
import { loadLight, loadSummaries, type Light, type Loaded } from './client-summary.ts'

// The Clients list (task D04.4, board "02 · Clients | 2"). A coach sees only the clients they have an
// active link to; the head coach sees the whole gym (CLAUDE.md rule 2 and 3; row level security only
// separates gyms, so the coach limit is in the query). Each active client carries the compliance numbers of
// CW-ADR-029 (training %, nutrition %, streak, touchpoints, next due), worked out for the page in one batch,
// and the list can be narrowed to the clients that have a given need (spec D04.1, section 4b).

const uuid = z.uuid()
/** "id1,id2": a comma-separated list of ids, at most 50. Empty or missing means no filter. */
const idList = z
  .string()
  .max(2000)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(uuid).max(50))
  .optional()

/** "overdue,no_plan": the needs to filter by. A client matching any of them is kept. */
const needList = z
  .string()
  .max(200)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.enum(NEED_KEYS as [NeedKey, ...NeedKey[]])).max(NEED_KEYS.length))
  .optional()

export const querySchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['active', 'archived', 'invited']).default('active'),
  coaches: idList,
  tags: idList,
  needs: needList,
  /** name (default), newest first, or most urgent first (measures the clients, like the needs filter). */
  sort: z.enum(['name', 'newest', 'urgent']).default('name'),
  limit: z.coerce.number().int().min(1).max(50).default(9),
  offset: z.coerce.number().int().min(0).default(0),
})

export type ListQuery = z.infer<typeof querySchema>

export type Row = {
  client_user_id: string
  name: string | null
  goal: string | null
  status: 'active' | 'archived'
  started_at: Date
  archived_at: Date | null
  time_zone: string | null
  referred_by: string | null
  coach_user_id: string | null
  coach_display_name: string | null
  coach_email: string | null
  tags: Array<{ id: string; name: string }>
  last_contact_at: Date | null
}

type InvitedRow = {
  id: string
  email: string
  invited_name: string | null
  status: string
  sent_at: Date
  expires_at: Date
  resend_count: number
  coach_user_id: string | null
  coach_display_name: string | null
  coach_email: string | null
}

// The coach a client is shown under: the active link, or for an archived client the link that was
// ended by archiving. Clients with no coach yet appear for the head coach with coach = null.
export const CLIENT_FROM = `coach.gym_clients c
      left join lateral (
        select l.coach_user_id from coach.client_links l
        where l.client_user_id = c.client_user_id and (l.status = 'active' or l.end_reason = 'archived')
        order by (l.status = 'active') desc, l.started_at desc limit 1
      ) lk on true
      left join coach_read.client_names n on n.client_user_id = c.client_user_id
      left join coach.team_members() t on t.user_id = lk.coach_user_id`

export const DETAIL_SELECT = `select c.client_user_id, n.name, c.goal, c.status, c.started_at, c.archived_at, c.time_zone, c.referred_by,
                lk.coach_user_id, t.display_name as coach_display_name, t.email as coach_email,
                coalesce((select json_agg(json_build_object('id', g.id, 'name', g.name) order by lower(g.name))
                          from coach.client_tag_links tl join coach.client_tags g on g.id = tl.tag_id
                          where tl.client_user_id = c.client_user_id), '[]'::json) as tags,
                (select max(a.at) from coach.audit_log a
                  where a.entity = 'client' and a.entity_id = c.client_user_id::text and a.actor_user_id is not null
                    and a.action ~ '^(calendar|lifestyle|comment|reaction)[.]') as last_contact_at`

const ORDER_BY = {
  name: `order by lower(coalesce(n.name, '')), c.client_user_id`,
  newest: `order by c.started_at desc, c.client_user_id`,
} as const

export function toItem(r: Row, loaded: Loaded | undefined) {
  return {
    userId: r.client_user_id,
    name: r.name,
    goal: r.goal,
    status: r.status,
    startedAt: new Date(r.started_at).toISOString(),
    archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : null,
    timeZone: r.time_zone,
    referredBy: r.referred_by,
    coach: r.coach_user_id ? { userId: r.coach_user_id, displayName: r.coach_display_name, email: r.coach_email ?? '' } : null,
    tags: r.tags,
    // the latest coach touchpoint action (calendar, lifestyle, comment, reaction; not private notes); null when none yet
    lastContactAt: r.last_contact_at ? new Date(r.last_contact_at).toISOString() : null,
    // null for an archived client: nothing is measured once they have left
    compliance: loaded ? loaded.summary : null,
    needs: loaded ? needsOf(loaded.input, loaded.summary) : ([] as NeedKey[]),
  }
}

const CHUNK = 100

/** What the list needs to rank and filter many clients, loaded in chunks so one query never carries a whole gym. */
export async function lightInChunks(q: Queryable, ids: string[], now: Date): Promise<Map<string, Light>> {
  const out = new Map<string, Light>()
  for (let i = 0; i < ids.length; i += CHUNK) for (const [k, v] of await loadLight(q, ids.slice(i, i + CHUNK), now)) out.set(k, v)
  return out
}

const LAST: Urgency = { rank: 99, day: '' }

export type ClientLister = (account: Account, membership: Membership, params: ListQuery) => Promise<{ total: number; clients: unknown[] }>

export function registerClientRoutes(app: FastifyInstance, deps: Deps): ClientLister {
  const clock = () => (deps.now ?? (() => new Date()))()

  // How many clients the caller has in each view: the numbers on the filter panel and under the title.
  // Registered before /v1/coach/clients/:id style routes so "counts" is never read as an id.
  app.get('/v1/coach/clients/counts', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    return deps.db.run(async (tx) => {
      const clients = await tx.query<{ status: string; n: number }>(
        `select c.status, count(*)::int as n from ${CLIENT_FROM} where ($1::uuid is null or lk.coach_user_id = $1) group by c.status`,
        [onlyMine],
      )
      const invited = await tx.query<{ n: number }>(
        "select count(*)::int as n from coach.invitations i where i.kind = 'client' and i.status in ('pending', 'expired') and ($1::uuid is null or i.coach_user_id = $1)",
        [onlyMine],
      )
      const by = new Map(clients.rows.map((r) => [r.status, r.n]))
      return { active: by.get('active') ?? 0, invited: invited.rows[0]?.n ?? 0, archived: by.get('archived') ?? 0 }
    }, membership.gymId, account.id)
  })

  /** One page of the list for the caller. The Clients list and the "export all" file both read it, so a person can never export more than they can see. */
  async function fetchClients(account: Account, membership: Membership, listQuery: ListQuery) {
    const { q, status, coaches, tags, needs, sort, limit, offset } = listQuery
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    const onlyMine = membership.role === 'head_coach' ? null : account.id

    // Invited clients are pending invitations (D04.3): their own query, no client row exists yet.
    if (status === 'invited') {
      const coachList = coaches && coaches.length > 0 ? coaches : null
      return deps.db.run(async (tx) => {
        // Invitations carry no tags, so a tag filter matches none.
        const noTags = tags !== undefined && tags.length > 0
        const where = `i.kind = 'client' and i.status in ('pending', 'expired') and not $1::boolean
          and ($2::uuid is null or i.coach_user_id = $2)
          and ($3::text is null or i.invited_name ilike $3 escape '\\' or i.email ilike $3 escape '\\')
          and ($4::uuid[] is null or i.coach_user_id = any($4::uuid[]))`
        const base = [noTags, onlyMine, like, coachList]
        const total = await tx.query<{ n: number }>(`select count(*)::int as n from coach.invitations i where ${where}`, base)
        const rows = await tx.query<InvitedRow>(
          `select i.id, i.email, i.invited_name, i.status, i.sent_at, i.expires_at, i.resend_count, i.coach_user_id,
                  t.display_name as coach_display_name, t.email as coach_email
           from coach.invitations i left join coach.team_members() t on t.user_id = i.coach_user_id
           where ${where}
           ${sort === 'newest' ? 'order by i.sent_at desc, i.id' : 'order by lower(coalesce(i.invited_name, i.email)), i.id'} limit $5 offset $6`,
          [...base, limit, offset],
        )
        return {
          total: total.rows[0]?.n ?? 0,
          clients: rows.rows.map((r) => ({
            userId: null,
            invitationId: r.id,
            name: r.invited_name,
            email: r.email,
            goal: null,
            status: r.status === 'pending' && new Date(r.expires_at).getTime() <= Date.now() ? ('expired' as const) : (r.status as 'pending' | 'expired'),
            startedAt: new Date(r.sent_at).toISOString(),
            expiresAt: new Date(r.expires_at).toISOString(),
            resendCount: r.resend_count,
            coach: r.coach_user_id ? { userId: r.coach_user_id, displayName: r.coach_display_name, email: r.coach_email ?? '' } : null,
            tags: [] as Array<{ id: string; name: string }>,
            lastContactAt: null,
          })),
        }
      }, membership.gymId, account.id)
    }

    const from = CLIENT_FROM
    const where = `c.status = $1
      and ($2::uuid is null or lk.coach_user_id = $2)
      and ($3::text is null
           or n.name ilike $3 escape '\\'
           or exists (select 1 from coach.client_tag_links tl join coach.client_tags g on g.id = tl.tag_id
                      where tl.client_user_id = c.client_user_id and g.name ilike $3 escape '\\'))
      and ($4::uuid[] is null or lk.coach_user_id = any($4::uuid[]))
      and ($5::uuid[] is null or exists (select 1 from coach.client_tag_links tl
                                         where tl.client_user_id = c.client_user_id and tl.tag_id = any($5::uuid[])))`
    const params = [status, onlyMine, like, coaches && coaches.length > 0 ? coaches : null, tags && tags.length > 0 ? tags : null]
    const wanted = needs && needs.length > 0 ? needs : null
    const now = clock()
    // "Most urgent" and the needs filter can only be answered by measuring the clients, so they work on every
    // client that matches the other filters and only then page. Archived clients are not measured: they have no
    // needs, and for them "most urgent" is the name order.
    const order = ORDER_BY[sort === 'newest' ? 'newest' : 'name']
    const measure = status === 'active' && (wanted !== null || sort === 'urgent')

    return deps.db.run(async (tx) => {
      if (wanted && status !== 'active') return { total: 0, clients: [] }

      if (measure) {
        const matching = (await tx.query<{ client_user_id: string }>(`select c.client_user_id from ${from} where ${where} ${order}`, params)).rows.map((r) => r.client_user_id)
        const light = await lightInChunks(tx, matching, now)
        let kept = matching.filter((id) => {
          const l = light.get(id)
          return l !== undefined && (wanted === null || l.needs.some((n) => wanted.includes(n)))
        })
        // Array.sort is stable: clients that tie stay in name order
        if (sort === 'urgent') kept = [...kept].sort((a, b) => compareUrgency(light.get(a)?.urgency ?? LAST, light.get(b)?.urgency ?? LAST))
        const pageIds = kept.slice(offset, offset + limit)
        const rows = await tx.query<Row>(`${DETAIL_SELECT} from ${from} where c.client_user_id = any($1::uuid[]) order by array_position($1::uuid[], c.client_user_id)`, [pageIds])
        // only the clients on the page get the full numbers
        const loaded = await loadSummaries(tx, pageIds, now)
        return { total: kept.length, clients: rows.rows.map((r) => toItem(r, loaded.get(r.client_user_id))) }
      }

      const total = await tx.query<{ n: number }>(`select count(*)::int as n from ${from} where ${where}`, params)
      const rows = await tx.query<Row>(`${DETAIL_SELECT} from ${from} where ${where} ${order} limit $6 offset $7`, [...params, limit, offset])
      const loaded = status === 'active' ? await loadSummaries(tx, rows.rows.map((r) => r.client_user_id), now) : new Map<string, Loaded>()
      return { total: total.rows[0]?.n ?? 0, clients: rows.rows.map((r) => toItem(r, loaded.get(r.client_user_id))) }
    }, membership.gymId, account.id)
  }

  app.get('/v1/coach/clients', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = querySchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    return fetchClients(account, membership, query.data)
  })

  // The numbers of the tiles (compliance, touchpoints) and of the NEEDS filter, over every active client the
  // caller can see. It measures them all, so the page asks for it once and keeps it. `coaches` narrows it to
  // some coaches' clients (the Dashboard's "Showing" switcher, D09.2); a coach naming another coach gets none.
  const overviewQuery = z.object({ coaches: idList })
  app.get('/v1/coach/clients/overview', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const query = overviewQuery.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const coaches = query.data.coaches && query.data.coaches.length > 0 ? query.data.coaches : null
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const now = clock()
    const overview = await deps.db.run(async (tx) => {
      const ids = (
        await tx.query<{ client_user_id: string }>(
          `select c.client_user_id from ${CLIENT_FROM} where c.status = 'active' and ($1::uuid is null or lk.coach_user_id = $1) and ($2::uuid[] is null or lk.coach_user_id = any($2::uuid[]))`,
          [onlyMine, coaches],
        )
      ).rows.map((r) => r.client_user_id)
      const light = await lightInChunks(tx, ids, now)
      return overviewOf([...light.values()].map((l) => l.tile))
    }, membership.gymId, account.id)
    void reply.header('cache-control', 'private, no-store')
    return overview
  })

  // The gym's tags for the filter panel, each with how many of the caller's active clients carry it.
  // Creating, renaming and deleting tags is task D05.1.
  app.get('/v1/coach/tags', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    return deps.db.run(async (tx) => {
      const rows = await tx.query<{ id: string; name: string; client_count: number }>(
        `select g.id, g.name,
                (select count(*)::int from coach.client_tag_links tl
                   join coach.gym_clients c on c.client_user_id = tl.client_user_id and c.status = 'active'
                  where tl.tag_id = g.id
                    and ($1::uuid is null or exists (select 1 from coach.client_links l
                                                     where l.client_user_id = c.client_user_id and l.status = 'active' and l.coach_user_id = $1))) as client_count
           from coach.client_tags g order by lower(g.name), g.id`,
        [onlyMine],
      )
      return { tags: rows.rows.map((r) => ({ id: r.id, name: r.name, clientCount: r.client_count })) }
    }, membership.gymId, account.id)
  })

  return fetchClients
}
