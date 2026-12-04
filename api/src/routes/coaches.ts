import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Role } from '../accounts.ts'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { overviewOf, type TileFacts } from '../compliance/needs.ts'
import { lightInChunks } from './clients.ts'

const uuid = z.uuid()
const paramsSchema = z.strictObject({ userId: uuid })
const clientsQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})
const assignSchema = z.strictObject({ clientUserId: uuid })
const moveSchema =z.strictObject({ toCoachUserId: uuid })
const deactivateSchema = z.union([
  z.strictObject({ allTo: uuid }),
  z.strictObject({ assignments: z.array(z.strictObject({ clientUserId: uuid, toCoachUserId: uuid })).max(500) }),
])

type Active = { user_id: string; role: string }

/** The person, if they are an active member of the gym set for this request (row level security scopes it). */
async function activeMember(q: Queryable, userId: string): Promise<Active | null> {
  const r = await q.query<Active>("select user_id, role from coach.gym_members where user_id = $1 and status = 'active'", [userId])
  return r.rows[0] ?? null
}

async function audit(q: Queryable, gymId: string, actorId: string, action: string, entity: string, entityId: string, after: object) {
  await q.query(
    'insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, $3, $4, $5, $6::jsonb)',
    [gymId, actorId, action, entity, entityId, JSON.stringify(after)],
  )
}

/** Ends the client's active link and starts one with the new coach. Returns false if the client had none. */
async function reassign(q: Queryable, gymId: string, actorId: string, clientUserId: string, toCoachUserId: string, reason: 'reassigned' | 'coach_deactivated') {
  const ended = await q.query<{ coach_user_id: string }>(
    `update coach.client_links set status = 'ended', ended_at = now(), end_reason = $3, ended_by_user_id = $4
     where gym_id = $1 and client_user_id = $2 and status = 'active' returning coach_user_id`,
    [gymId, clientUserId, reason, actorId],
  )
  const from = ended.rows[0]
  if (!from) return false
  await q.query("insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)", [gymId, toCoachUserId, clientUserId])
  await audit(q, gymId, actorId, 'client.move', 'client', clientUserId, { from: from.coach_user_id, to: toCoachUserId, reason })
  return true
}

export function registerCoachRoutes(app: FastifyInstance, deps: Deps) {
  const head: { config: { access: 'member'; roles: Role[] } } = { config: { access: 'member', roles: ['head_coach'] } }
  const clock = () => (deps.now ?? (() => new Date()))()

  // The Coaches page numbers (CQ-30, option 1): a coach's Training and Nutrition are the plain average of their
  // active clients' 30-day figures, counting only clients that have one (a client with nothing to measure is left
  // out, never counted as 0). The same rule the Clients tiles use (overviewOf). Touchpoints and check-ins are not
  // part of this. `compliance` is the same average over every active client of the gym (the number the Dashboard shows).
  app.get('/v1/coach/coaches/overview', head, async (request, reply) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    const now = clock()
    const result = await deps.db.run(async (tx) => {
      const links = (
        await tx.query<{ coach_user_id: string | null; client_user_id: string }>(
          `select l.coach_user_id, c.client_user_id from coach.gym_clients c
             left join coach.client_links l on l.client_user_id = c.client_user_id and l.status = 'active'
            where c.status = 'active'`,
        )
      ).rows
      const light = await lightInChunks(tx, [...new Set(links.map((l) => l.client_user_id))], now)
      const byCoach = new Map<string, TileFacts[]>()
      const everyone: TileFacts[] = []
      for (const l of links) {
        const tile = light.get(l.client_user_id)?.tile
        if (!tile) continue
        everyone.push(tile)
        if (l.coach_user_id) byCoach.set(l.coach_user_id, [...(byCoach.get(l.coach_user_id) ?? []), tile])
      }
      const coaches: Record<string, { clients: number; training: number | null; nutrition: number | null }> = {}
      for (const [coachId, tiles] of byCoach) {
        const o = overviewOf(tiles)
        coaches[coachId] = { clients: tiles.length, training: o.compliance.training, nutrition: o.compliance.nutrition }
      }
      return { coaches, compliance: overviewOf(everyone).compliance }
    }, membership.gymId)
    void reply.header('cache-control', 'private, no-store')
    return result
  })

  // The clients one coach looks after (head coach only), searchable by name.
  app.get('/v1/coach/coaches/:userId/clients', head, async (request) => {
    const membership = request.membership
    const actor = request.account?.id
    if (!membership || !actor) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    const query = clientsQuerySchema.safeParse(request.query)
    if (!params.success || !query.success) throw new ApiError('VALIDATION_FAILED')
    const { q, limit, offset } = query.data
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null

    return deps.db.run(async (tx) => {
      if (!(await tx.query('select 1 from coach.gym_members where user_id = $1', [params.data.userId])).rows[0]) throw new ApiError('NOT_FOUND')
      const where = `l.coach_user_id = $1 and l.status = 'active' and ($2::text is null or n.name ilike $2 escape '\\')`
      const from = `coach.client_links l
        left join coach_read.client_names n on n.client_user_id = l.client_user_id
        left join coach.gym_clients c on c.client_user_id = l.client_user_id`
      const total = await tx.query<{ n: number }>(`select count(*)::int as n from ${from} where ${where}`, [params.data.userId, like])
      const rows = await tx.query<{ client_user_id: string; name: string | null; goal: string | null; started_at: string }>(
        `select l.client_user_id, n.name, c.goal, l.started_at from ${from} where ${where}
         order by lower(coalesce(n.name, '')), l.client_user_id limit $3 offset $4`,
        [params.data.userId, like, limit, offset],
      )
      // Each client's own 30-day figures (null = nothing to measure yet, not 0).
      const light = await lightInChunks(tx, rows.rows.map((r) => r.client_user_id), clock())
      return {
        total: total.rows[0]?.n ?? 0,
        clients: rows.rows.map((r) => ({
          userId: r.client_user_id,
          name: r.name,
          goal: r.goal,
          since: r.started_at,
          training30: light.get(r.client_user_id)?.tile.training30 ?? null,
          nutrition30: light.get(r.client_user_id)?.tile.nutrition30 ?? null,
        })),
      }
    }, membership.gymId)
  })

  // The gym's active clients this coach does not look after yet, with who has them now (null = nobody).
  // This is the pick list behind "Assign client".
  app.get('/v1/coach/coaches/:userId/assignable-clients', head, async (request) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    const query = clientsQuerySchema.safeParse(request.query)
    if (!params.success || !query.success) throw new ApiError('VALIDATION_FAILED')
    const { q, limit, offset } = query.data
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null

    return deps.db.run(async (tx) => {
      if (!(await activeMember(tx, params.data.userId))) throw new ApiError('INVALID_COACH')
      const from = `coach.gym_clients c
        left join coach_read.client_names n on n.client_user_id = c.client_user_id
        left join coach.client_links l on l.client_user_id = c.client_user_id and l.status = 'active'`
      const where = `c.status = 'active' and l.coach_user_id is distinct from $1 and ($2::text is null or n.name ilike $2 escape '\\')`
      const total = await tx.query<{ n: number }>(`select count(*)::int as n from ${from} where ${where}`, [params.data.userId, like])
      const rows = await tx.query<{ client_user_id: string; name: string | null; goal: string | null; coach_user_id: string | null }>(
        `select c.client_user_id, n.name, c.goal, l.coach_user_id from ${from} where ${where}
         order by lower(coalesce(n.name, '')), c.client_user_id limit $3 offset $4`,
        [params.data.userId, like, limit, offset],
      )
      return {
        total: total.rows[0]?.n ?? 0,
        clients: rows.rows.map((r) => ({ userId: r.client_user_id, name: r.name, goal: r.goal, currentCoachUserId: r.coach_user_id })),
      }
    }, membership.gymId)
  })

  // Give a client to this coach. A client with another coach is moved (that coach loses access at once);
  // a client with nobody simply gets this coach.
  app.post('/v1/coach/coaches/:userId/clients', head, async (request) => {
    const membership = request.membership
    const actor = request.account?.id
    if (!membership || !actor) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    const body = assignSchema.safeParse(request.body)
    if (!params.success || !body.success) throw new ApiError('VALIDATION_FAILED')
    const coachId = params.data.userId
    const clientId = body.data.clientUserId

    await deps.db.run(async (tx) => {
      if (!(await activeMember(tx, coachId))) throw new ApiError('INVALID_COACH')
      const client = await tx.query("select 1 from coach.gym_clients where client_user_id = $1 and status = 'active'", [clientId])
      if (!client.rows[0]) throw new ApiError('NOT_FOUND')
      const current = (await tx.query<{ coach_user_id: string }>("select coach_user_id from coach.client_links where client_user_id = $1 and status = 'active'", [clientId])).rows[0]
      if (current?.coach_user_id === coachId) throw new ApiError('INVALID_COACH')
      if (current) {
        await reassign(tx, membership.gymId, actor, clientId, coachId, 'reassigned')
      } else {
        await tx.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [membership.gymId, coachId, clientId])
        await audit(tx, membership.gymId, actor, 'client.assign', 'client', clientId, { to: coachId })
      }
    }, membership.gymId, actor)
    return { ok: true }
  })

  // Move one client to another coach. The old coach loses access at once.
  app.post('/v1/coach/clients/:userId/move', head, async (request) => {
    const membership = request.membership
    const actor = request.account?.id
    if (!membership || !actor) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    const body = moveSchema.safeParse(request.body)
    if (!params.success || !body.success) throw new ApiError('VALIDATION_FAILED')

    await deps.db.run(async (tx) => {
      if (!(await activeMember(tx, body.data.toCoachUserId))) throw new ApiError('INVALID_COACH')
      const current = await tx.query<{ coach_user_id: string }>(
        "select coach_user_id from coach.client_links where client_user_id = $1 and status = 'active'",
        [params.data.userId],
      )
      const link = current.rows[0]
      if (!link) throw new ApiError('NOT_FOUND')
      if (link.coach_user_id === body.data.toCoachUserId) throw new ApiError('INVALID_COACH')
      await reassign(tx, membership.gymId, actor, params.data.userId, body.data.toCoachUserId, 'reassigned')
    }, membership.gymId, actor)
    return { ok: true }
  })

  // Deactivate a coach. Every one of their clients must have a new coach first; it is all or nothing.
  app.post('/v1/coach/coaches/:userId/deactivate', head, async (request) => {
    const membership = request.membership
    const actor = request.account?.id
    if (!membership || !actor) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    const body = deactivateSchema.safeParse(request.body)
    if (!params.success || !body.success) throw new ApiError('VALIDATION_FAILED')
    const coachId = params.data.userId

    await deps.db.run(async (tx) => {
      const member = await activeMember(tx, coachId)
      if (!member) throw new ApiError('NOT_FOUND')
      if (member.role === 'head_coach') throw new ApiError('CANNOT_DEACTIVATE_HEAD')

      const clients = (
        await tx.query<{ client_user_id: string }>("select client_user_id from coach.client_links where coach_user_id = $1 and status = 'active'", [coachId])
      ).rows.map((r) => r.client_user_id)

      const target = new Map<string, string>()
      if ('allTo' in body.data) for (const c of clients) target.set(c, body.data.allTo)
      else for (const a of body.data.assignments) target.set(a.clientUserId, a.toCoachUserId)

      // Every client needs a new coach, and nobody outside this coach's clients may be moved here.
      if (clients.some((c) => !target.has(c)) || [...target.keys()].some((c) => !clients.includes(c))) throw new ApiError('REASSIGNMENT_REQUIRED')
      for (const to of new Set(target.values())) {
        if (to === coachId || !(await activeMember(tx, to))) throw new ApiError('INVALID_COACH')
      }

      for (const [client, to] of target) await reassign(tx, membership.gymId, actor, client, to, 'coach_deactivated')
      await tx.query("update coach.gym_members set status = 'deactivated', deactivated_at = now() where user_id = $1", [coachId])
      await audit(tx, membership.gymId, actor, 'coach.deactivate', 'coach', coachId, { clientsMoved: target.size })
    }, membership.gymId, actor)
    return { ok: true }
  })

  // Hand the team over: the other coach becomes head coach and the current head becomes a coach.
  app.post('/v1/coach/coaches/:userId/make-head', head, async (request) => {
    const membership = request.membership
    const actor = request.account?.id
    if (!membership || !actor) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) throw new ApiError('VALIDATION_FAILED')
    if (params.data.userId === actor) throw new ApiError('INVALID_COACH')

    await deps.db.run(async (tx) => {
      if (!(await activeMember(tx, params.data.userId))) throw new ApiError('INVALID_COACH')
      // The old head goes first: a gym may have only one head coach at any moment.
      await tx.query("update coach.gym_members set role = 'coach' where user_id = $1", [actor])
      await tx.query("update coach.gym_members set role = 'head_coach' where user_id = $1", [params.data.userId])
      await audit(tx, membership.gymId, actor, 'team.hand_over', 'coach', params.data.userId, { from: actor })
    }, membership.gymId, actor)
    return { ok: true }
  })
}
