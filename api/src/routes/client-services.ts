import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'

// A client's coaching services (task D04.3, slice 4e): the five switches of the Add client dialog,
// kept on coach.gym_clients. The assigned coach and the head coach may read and change them. Anyone
// else, another gym, an archived client or an unknown id gets the same 404.

const idSchema = z.uuid()
const KEYS = ['training', 'nutrition', 'checkins', 'touchpoints', 'autonomy'] as const
const patchSchema = z
  .strictObject({
    training: z.boolean().optional(),
    nutrition: z.boolean().optional(),
    checkins: z.boolean().optional(),
    touchpoints: z.boolean().optional(),
    autonomy: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Send at least one service.')

type Row = { training_enabled: boolean; nutrition_enabled: boolean; checkins_enabled: boolean; touchpoints_enabled: boolean; autonomy_enabled: boolean }
const view = (r: Row) => ({
  training: r.training_enabled,
  nutrition: r.nutrition_enabled,
  checkins: r.checkins_enabled,
  touchpoints: r.touchpoints_enabled,
  autonomy: r.autonomy_enabled,
})

/** The client's row, locked, if the caller may change it (head coach: any active client of the gym; coach: their own). */
async function visibleClient(q: Queryable, clientId: string, onlyMine: string | null) {
  const row = (
    await q.query<Row>(
      `select c.training_enabled, c.nutrition_enabled, c.checkins_enabled, c.touchpoints_enabled, c.autonomy_enabled
         from coach.gym_clients c
        where c.client_user_id = $1 and c.status = 'active'
          and ($2::uuid is null or exists (select 1 from coach.client_links l
                                           where l.client_user_id = c.client_user_id and l.status = 'active' and l.coach_user_id = $2))
        for update of c`,
      [clientId, onlyMine],
    )
  ).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return row
}

export function registerClientServiceRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { id: string } }>('/v1/coach/clients/:id/services', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const row = await deps.db.run((q) => visibleClient(q, id.data, onlyMine), membership.gymId, account.id)
    return { services: view(row) }
  })

  app.patch<{ Params: { id: string } }>('/v1/coach/clients/:id/services', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = patchSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const patch = body.data

    const after = await deps.db.run(
      async (q) => {
        const before = view(await visibleClient(q, id.data, onlyMine))
        const next = { ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) }
        await q.query(
          `update coach.gym_clients set training_enabled = $2, nutrition_enabled = $3, checkins_enabled = $4, touchpoints_enabled = $5, autonomy_enabled = $6
            where client_user_id = $1`,
          [id.data, next.training, next.nutrition, next.checkins, next.touchpoints, next.autonomy],
        )
        const changed = KEYS.filter((k) => before[k] !== next[k])
        if (changed.length > 0) {
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, before, after) values ($1, $2, 'client.services', 'client', $3, $4::jsonb, $5::jsonb)",
            [membership.gymId, account.id, id.data, JSON.stringify(before), JSON.stringify(next)],
          )
        }
        return next
      },
      membership.gymId,
      account.id,
    )
    return { services: after }
  })
}
