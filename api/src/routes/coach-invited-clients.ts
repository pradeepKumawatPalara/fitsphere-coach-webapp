import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'

// The clients a coach has invited and who have not accepted yet, for the "Invited" section under each coach on
// the Coaches page (head coach only, like the rest of that page). They are pending or expired invitations
// (CW-ADR-030), not clients: no client row exists until they accept.

const paramsSchema = z.strictObject({ userId: z.uuid() })
const querySchema = z.object({ q: z.string().trim().max(80).optional() })
const LIMIT = 100

type Row = { id: string; invited_name: string | null; email: string; status: string; sent_at: Date; expires_at: Date }

export function registerCoachInvitedClientRoutes(app: FastifyInstance, deps: Deps) {
  app.get('/v1/coach/coaches/:userId/invited-clients', { config: { access: 'member', roles: ['head_coach'] } }, async (request) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    const params = paramsSchema.safeParse(request.params)
    const query = querySchema.safeParse(request.query)
    if (!params.success || !query.success) throw new ApiError('VALIDATION_FAILED')
    const like = query.data.q ? `%${query.data.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null

    return deps.db.run(async (tx) => {
      if (!(await tx.query('select 1 from coach.gym_members where user_id = $1', [params.data.userId])).rows[0]) throw new ApiError('NOT_FOUND')
      const where = `i.kind = 'client' and i.status in ('pending', 'expired') and i.coach_user_id = $1
                     and ($2::text is null or i.invited_name ilike $2 escape '\\' or i.email ilike $2 escape '\\')`
      const total = await tx.query<{ n: number }>(`select count(*)::int as n from coach.invitations i where ${where}`, [params.data.userId, like])
      const rows = await tx.query<Row>(
        `select i.id, i.invited_name, i.email, i.status, i.sent_at, i.expires_at from coach.invitations i
          where ${where} order by i.sent_at desc, i.id limit ${LIMIT}`,
        [params.data.userId, like],
      )
      return {
        total: total.rows[0]?.n ?? 0,
        clients: rows.rows.map((r) => ({
          invitationId: r.id,
          name: r.invited_name,
          email: r.email,
          status: r.status === 'pending' && new Date(r.expires_at).getTime() <= Date.now() ? ('expired' as const) : (r.status as 'pending' | 'expired'),
          sentAt: new Date(r.sent_at).toISOString(),
          expiresAt: new Date(r.expires_at).toISOString(),
        })),
      }
    }, membership.gymId)
  })
}
