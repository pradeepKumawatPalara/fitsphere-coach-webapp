import type { FastifyInstance } from 'fastify'
import type { Deps } from '../app.ts'

export function registerSummaryRoutes(app: FastifyInstance, deps: Deps) {
  // The numbers on the menu. A coach counts only their own clients; the head coach counts the team.
  app.get('/v1/coach/summary', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const head = membership.role === 'head_coach'
    const result = await deps.db.run(
      (q) =>
        q.query<{ clients: number; coaches: number; programs: number; unread: number }>(
          `select
             (case when $2 then (select count(*)::int from coach.gym_clients where status = 'active')
                   else (select count(*)::int from coach.client_links where coach_user_id = $1 and status = 'active') end) as clients,
             (select count(*)::int from coach.gym_members where status = 'active') as coaches,
             -- Programs the caller sees (CW-ADR-036): the head coach all, a coach their own and head coaches'.
             (select count(*)::int from coach.programs p where p.gym_id = $3 and p.archived_at is null
                and ($2 or p.owner_user_id = $1 or exists (select 1 from coach.gym_members hm
                     where hm.user_id = p.owner_user_id and hm.role = 'head_coach' and hm.status = 'active'))) as programs,
             (select count(*)::int from coach.notifications where recipient_user_id = $1 and read_at is null) as unread`,
          [account.id, head, membership.gymId],
        ),
      membership.gymId,
      account.id,
    )
    const row = result.rows[0]
    return {
      clients: row?.clients ?? 0,
      coaches: head ? (row?.coaches ?? 0) : null,
      programs: row?.programs ?? 0,
      needsAttention: 0,
      unreadNotifications: row?.unread ?? 0,
    }
  })

  app.get('/v1/coach/notifications', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const result = await deps.db.run(
      (q) =>
        q.query<{ id: string; kind: string; text: string; created_at: Date; read_at: Date | null }>(
          'select id, kind, text, created_at, read_at from coach.notifications where recipient_user_id = $1 order by created_at desc limit 30',
          [account.id],
        ),
      membership.gymId,
      account.id,
    )
    return {
      notifications: result.rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        text: r.text,
        createdAt: new Date(r.created_at).toISOString(),
        read: r.read_at !== null,
      })),
    }
  })

  app.post('/v1/coach/notifications/read-all', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    await deps.db.run(
      (q) => q.query('update coach.notifications set read_at = now() where recipient_user_id = $1 and read_at is null', [account.id]),
      membership.gymId,
      account.id,
    )
    return { ok: true }
  })
}
