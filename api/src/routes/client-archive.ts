import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// Archive and restore a client (task D05.1, CW-ADR-034). Archiving keeps everything and ends the coach link
// with the reason "archived"; restoring starts a new link with the previous coach, or with the coach the head
// coach picks when the previous coach has left. The head coach reaches any client, a coach their own.

const uuid = z.uuid()
const restoreSchema = z.strictObject({ coachUserId: uuid.optional() })

export function registerClientArchiveRoutes(app: FastifyInstance, deps: Deps) {
  app.post<{ Params: { id: string } }>('/v1/coach/clients/:id/archive', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    await deps.db.run(async (tx) => {
      const client = await accessibleClient(tx, id.data, onlyMine)
      if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
      await tx.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [id.data])
      await tx.query(
        "update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived', ended_by_user_id = $2 where client_user_id = $1 and status = 'active'",
        [id.data, account.id],
      )
      await audit(tx, membership.gymId, account.id, 'client.archive', id.data, { coach: client.coachUserId })
    }, membership.gymId, account.id)
    return reply.status(204).send()
  })

  app.post<{ Params: { id: string } }>('/v1/coach/clients/:id/restore', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = restoreSchema.safeParse(request.body ?? {})
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const isHead = membership.role === 'head_coach'
    // Only the head coach may restore a client into another coach's name.
    if (body.data.coachUserId && !isHead) throw new ApiError('FORBIDDEN')

    await deps.db.run(async (tx) => {
      const client = await accessibleClient(tx, id.data, isHead ? null : account.id)
      if (client.status !== 'archived') throw new ApiError('CLIENT_NOT_ARCHIVED')
      const wanted = body.data.coachUserId ?? client.coachUserId
      if (!wanted) throw new ApiError('COACH_REQUIRED')
      const coach = (await tx.query<{ n: number }>("select count(*)::int as n from coach.gym_members where user_id = $1 and status = 'active'", [wanted])).rows[0]
      if (!coach || coach.n === 0) throw new ApiError(body.data.coachUserId ? 'INVALID_COACH' : 'COACH_REQUIRED')
      await tx.query("update coach.gym_clients set status = 'active', archived_at = null where client_user_id = $1", [id.data])
      await tx.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [membership.gymId, wanted, id.data])
      await audit(tx, membership.gymId, account.id, 'client.restore', id.data, { coach: wanted })
    }, membership.gymId, account.id)
    return reply.status(204).send()
  })
}
