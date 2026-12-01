import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { loadSummaries } from './client-summary.ts'
import { CLIENT_FROM, DETAIL_SELECT, toItem, type Row } from './clients.ts'

// One client for the client page header and the Profile and settings tab (task D05.2, CW-ADR-035). Same
// reach as the list: a coach sees their own clients, the head coach the whole gym; anyone else, another gym
// or an unknown id gets the same 404. Only what the coach side owns is returned. The client's own details
// (birth date, phone, health) stay in the client app.

const uuid = z.uuid()

export function registerClientDetailRoutes(app: FastifyInstance, deps: Deps) {
  const clock = () => (deps.now ?? (() => new Date()))()

  app.get<{ Params: { id: string } }>('/v1/coach/clients/:id', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    return deps.db.run(async (tx) => {
      const row = (
        await tx.query<Row & { training_enabled: boolean; nutrition_enabled: boolean; checkins_enabled: boolean; touchpoints_enabled: boolean; autonomy_enabled: boolean }>(
          `${DETAIL_SELECT}, c.training_enabled, c.nutrition_enabled, c.checkins_enabled, c.touchpoints_enabled, c.autonomy_enabled
             from ${CLIENT_FROM}
            where c.client_user_id = $1 and ($2::uuid is null or lk.coach_user_id = $2)`,
          [id.data, onlyMine],
        )
      ).rows[0]
      if (!row) throw new ApiError('NOT_FOUND')
      const loaded = row.status === 'active' ? (await loadSummaries(tx, [id.data], clock())).get(id.data) : undefined
      return {
        client: toItem(row, loaded),
        services: {
          training: row.training_enabled,
          nutrition: row.nutrition_enabled,
          checkins: row.checkins_enabled,
          touchpoints: row.touchpoints_enabled,
          autonomy: row.autonomy_enabled,
        },
      }
    }, membership.gymId, account.id)
  })
}
