import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { findMemberships } from '../accounts.ts'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'

const createTeamSchema = z.strictObject({ name: z.string().trim().min(1).max(80) })

// The alert rules every new team starts with (thresholds from the design; the team edits them).
const DEFAULT_ALERTS: Array<[rule: string, threshold: number | null]> = [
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
  // "Name your team": the signed-in person becomes the head coach of a new gym (D03.3).
  app.post(
    '/v1/coach/team',
    { config: { access: 'account', rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const account = request.account
      if (!account) throw new Error('account missing')
      const parsed = createTeamSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')

      const existing = await findMemberships(deps.db, account.id)
      if (existing.length > 0) throw new ApiError('ALREADY_IN_TEAM')

      // The new gym's id is chosen here and set as the gym for the transaction, so row level
      // security lets the API create exactly this gym and its first rows, and no other.
      const gymId = randomUUID()
      await deps.db.run(async (q) => {
        await q.query('insert into coach.gyms (id, name) values ($1, $2)', [gymId, parsed.data.name])
        await q.query('insert into coach.gym_settings (gym_id) values ($1)', [gymId])
        await q.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'head_coach')", [gymId, account.id])
        for (const [rule, threshold] of DEFAULT_ALERTS) {
          await q.query('insert into coach.alert_settings (gym_id, rule, threshold) values ($1, $2, $3)', [gymId, rule, threshold])
        }
        await q.query(
          "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'team.create', 'gym', $3)",
          [gymId, account.id, gymId],
        )
      }, gymId)

      return reply.status(201).send({ team: { id: gymId, name: parsed.data.name, role: 'head_coach' } })
    },
  )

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
