import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'

// Shared by the client routes of D05.1 and D05.2: may this caller act on this client?
// The head coach reaches any client of the gym; a coach only the clients they have an active link to
// (for an archived client: the link that archiving ended). Anyone else, another gym or an unknown id
// gets the same 404, so a coach cannot tell a client of another coach from a client that does not exist.

export type ClientAccess = { clientUserId: string; status: 'active' | 'archived'; coachUserId: string | null }

export async function accessibleClient(q: Queryable, clientUserId: string, onlyMine: string | null): Promise<ClientAccess> {
  const row = (
    await q.query<{ status: 'active' | 'archived'; coach_user_id: string | null }>(
      `select c.status, lk.coach_user_id
         from coach.gym_clients c
         left join lateral (
           select l.coach_user_id from coach.client_links l
           where l.client_user_id = c.client_user_id and (l.status = 'active' or l.end_reason = 'archived')
           order by (l.status = 'active') desc, l.started_at desc limit 1
         ) lk on true
        where c.client_user_id = $1 and ($2::uuid is null or lk.coach_user_id = $2)`,
      [clientUserId, onlyMine],
    )
  ).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return { clientUserId, status: row.status, coachUserId: row.coach_user_id }
}

export async function audit(q: Queryable, gymId: string, actorId: string, action: string, entityId: string, after: object) {
  await q.query(
    "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, $3, 'client', $4, $5::jsonb)",
    [gymId, actorId, action, entityId, JSON.stringify(after)],
  )
}
