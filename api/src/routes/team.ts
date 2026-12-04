import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'

// The alert rules every new gym starts with (thresholds from the design; the team edits them).
export const DEFAULT_ALERTS: Array<[rule: string, threshold: number | null]> = [
  ['missed_workouts_in_row', 2],
  ['no_food_logged', 2],
  ['training_under_50', 50],
  ['nutrition_under_50', 50],
  ['protein_under_target', 5],
  ['no_weigh_in', 7],
  ['plan_ends_soon', 7],
  ['checkin_due', null],
  ['checkin_overdue', 3],
  ['training_due', null],
]

export function registerTeamRoutes(app: FastifyInstance, deps: Deps) {
  // "Name your team" is gone (CW-ADR-052): the FitSphere admin onboards every gym and invites its head
  // coach (routes/admin-gyms.ts). The route stays so an old open tab gets a clear answer, not a 404.
  app.post('/v1/coach/team', { config: { access: 'account', rateLimit: { max: 10, timeWindow: '1 minute' } } }, () => {
    throw new ApiError('TEAM_CREATION_DISABLED')
  })

  app.get('/v1/coach/team', { config: { access: 'member' } }, (request) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    return { team: { id: membership.gymId, name: membership.gymName, role: membership.role } }
  })


  // Head coach only: the people in the team, with the name each set and their email. `status=deactivated` lists the
  // coaches who left instead (they have no clients: those were handed over when they were deactivated).
  // `counts` is for the Active / Deactivated filter.
  app.get('/v1/coach/coaches', { config: { access: 'member', roles: ['head_coach'] } }, async (request) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    const query = z.object({ status: z.enum(['active', 'deactivated']).default('active') }).safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    type Person = { member_id: string; user_id: string; role: string; status: string; display_name: string | null; email: string; deactivated_at?: Date | null }
    const { people, counts, tally } = await deps.db.run(async (q) => {
      const members = await q.query<Person>(
        query.data.status === 'deactivated'
          ? 'select member_id, user_id, role, status, display_name, email, deactivated_at from coach.deactivated_members()'
          : 'select member_id, user_id, role, status, display_name, email from coach.team_members()',
      )
      const clients = await q.query<{ coach_user_id: string; n: number }>(
        "select coach_user_id, count(*)::int as n from coach.client_links where status = 'active' group by coach_user_id",
      )
      const tally = await q.query<{ active: number; deactivated: number }>(
        "select (count(*) filter (where status <> 'deactivated'))::int as active, (count(*) filter (where status = 'deactivated'))::int as deactivated from coach.gym_members",
      )
      return { people: members, counts: new Map(clients.rows.map((r) => [r.coach_user_id, r.n])), tally: tally.rows[0] ?? { active: 0, deactivated: 0 } }
    }, membership.gymId)
    return {
      coaches: people.rows.map((r) => ({
        id: r.member_id,
        userId: r.user_id,
        role: r.role,
        status: r.status,
        displayName: r.display_name,
        email: r.email,
        clientCount: counts.get(r.user_id) ?? 0,
        deactivatedAt: r.deactivated_at ? new Date(r.deactivated_at).toISOString() : null,
      })),
      counts: { active: tally.active, deactivated: tally.deactivated },
    }
  })
}
