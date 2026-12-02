import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'

// The gym's touchpoint goal and the day its week starts (task D09.3 slice S2, spec
// docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md sections 5.5 and 7.4). One number for the whole gym; every
// member can read it, only the head coach can change it (Dashboard owner, 2 Dec 2026). The touchpoint formula
// (CW-ADR-029) already reads both values, so a change shows at once in the tiles, the card and the Clients list.
//
//   GET   /v1/coach/gym-settings   { touchpointWeeklyGoal, weekResetDay }
//   PATCH /v1/coach/gym-settings   head coach only; writes an audit row, which is not a touchpoint

export const MAX_TOUCHPOINT_GOAL = 50

const patchSchema = z
  .strictObject({
    touchpointWeeklyGoal: z.number().int().min(0).max(MAX_TOUCHPOINT_GOAL).optional(),
    /** 0 = Sunday ... 6 = Saturday, as `coach.gym_settings.week_reset_day`. */
    weekResetDay: z.number().int().min(0).max(6).optional(),
  })
  .refine((v) => v.touchpointWeeklyGoal !== undefined || v.weekResetDay !== undefined)

type Row = { touchpoint_weekly_goal: number; week_reset_day: number }
const toBody = (r: Row) => ({ touchpointWeeklyGoal: r.touchpoint_weekly_goal, weekResetDay: r.week_reset_day })

/** The gym's row, made with the defaults (goal 1, Monday) if a gym from before migration-time setup lacks one. */
async function load(q: Queryable, gymId: string): Promise<Row> {
  await q.query('insert into coach.gym_settings (gym_id) values ($1) on conflict (gym_id) do nothing', [gymId])
  const row = (await q.query<Row>('select touchpoint_weekly_goal, week_reset_day from coach.gym_settings where gym_id = $1', [gymId])).rows[0]
  if (!row) throw new Error('gym settings missing')
  return row
}

export function registerGymSettingsRoutes(app: FastifyInstance, deps: Deps) {
  app.get('/v1/coach/gym-settings', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    return toBody(await deps.db.run((q) => load(q, membership.gymId), membership.gymId, account.id))
  })

  app.patch('/v1/coach/gym-settings', { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    if (membership.role !== 'head_coach') throw new ApiError('FORBIDDEN')
    const body = patchSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const patch = body.data

    return deps.db.run(async (q) => {
      const before = await load(q, membership.gymId)
      const after: Row = {
        touchpoint_weekly_goal: patch.touchpointWeeklyGoal ?? before.touchpoint_weekly_goal,
        week_reset_day: patch.weekResetDay ?? before.week_reset_day,
      }
      await q.query('update coach.gym_settings set touchpoint_weekly_goal = $2, week_reset_day = $3, updated_at = now() where gym_id = $1', [
        membership.gymId,
        after.touchpoint_weekly_goal,
        after.week_reset_day,
      ])
      // 'gym.' is not one of the touchpoint action names (calendar., lifestyle., comment., reaction.)
      await q.query(
        "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, before, after) values ($1, $2, 'gym.settings', 'gym', $3, $4::jsonb, $5::jsonb)",
        [membership.gymId, account.id, membership.gymId, JSON.stringify(toBody(before)), JSON.stringify(toBody(after))],
      )
      return toBody(after)
    }, membership.gymId, account.id)
  })
}
