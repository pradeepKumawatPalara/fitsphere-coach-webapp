import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { detailsSchema, joinedNameOk, namePart, storedDetails } from '../client-details.ts'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'

// Add a client directly (task D04.3, CW-ADR-033): the client is active at once, with no invitation, link or
// email. The client's user row is a PENDING user made by a function the client repo provides; until that
// exists, the development stand-in plays it (only when ALLOW_SIMULATED_ACCEPT=true, never in production).
// The person claims the row when they log in to the client app with the same confirmed email.

const servicesSchema = z
  .strictObject({
    training: z.boolean().default(true),
    nutrition: z.boolean().default(true),
    checkins: z.boolean().default(true),
    touchpoints: z.boolean().default(true),
    autonomy: z.boolean().default(false),
  })
  .default({ training: true, nutrition: true, checkins: true, touchpoints: true, autonomy: false })

const addClientSchema = z
  .strictObject({
    firstName: namePart,
    lastName: namePart,
    email: z.email().max(254),
    /** Head coach only. A coach always adds for themselves. */
    coachUserId: z.uuid().optional(),
    services: servicesSchema,
    details: detailsSchema.optional(),
  })
  .refine((v) => joinedNameOk(v.firstName, v.lastName))

export function registerAddClientRoutes(app: FastifyInstance, deps: Deps) {
  app.post(
    '/v1/coach/clients',
    { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const parsed = addClientSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      const head = membership.role === 'head_coach'
      if (!head && parsed.data.coachUserId && parsed.data.coachUserId !== account.id) throw new ApiError('FORBIDDEN')
      const coachId = head ? (parsed.data.coachUserId ?? account.id) : account.id
      const email = parsed.data.email.toLowerCase()
      const name = `${parsed.data.firstName} ${parsed.data.lastName}`
      const typed = storedDetails(parsed.data.details)
      // the name the coach typed is part of the profile kept for the client (CW-ADR-048)
      const details = { ...typed, profile: { ...(typed.profile as object | undefined), firstName: parsed.data.firstName, lastName: parsed.data.lastName } }

      // Without the client repo's function (production today) nothing is created. The stand-in is for development.
      if (!deps.config.allowSimulatedAccept) throw new ApiError('ADD_CLIENT_UNAVAILABLE')

      const userId = await deps.db.run(
        async (q) => {
          const coach = await q.query("select 1 from coach.gym_members where user_id = $1 and status = 'active'", [coachId])
          if (!coach.rows[0]) throw new ApiError('INVALID_COACH')
          // One active client per email inside one gym. The same email in another gym is allowed.
          const existing = await q.query<{ exists: boolean }>('select coach.client_exists_by_email($1) as exists', [email])
          if (existing.rows[0]?.exists) throw new ApiError('ALREADY_CLIENT')
          const pending = await q.query("select 1 from coach.invitations where gym_id = $1 and kind = 'client' and email = $2 and status = 'pending' and expires_at > now()", [membership.gymId, email])
          if (pending.rows[0]) throw new ApiError('ALREADY_INVITED')

          let created: string | undefined
          try {
            created = (await q.query<{ id: string }>('select coach_dev.create_pending_client($1, $2, $3::jsonb) as id', [email, name, JSON.stringify(details)])).rows[0]?.id
          } catch (error) {
            // 42883: the function is missing; 3F000: its schema is missing. Run `npm run dev:install`.
            const code = typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined
            if (code === '42883' || code === '3F000') throw new ApiError('ADD_CLIENT_UNAVAILABLE')
            throw error
          }
          if (!created) throw new Error('pending user not created')

          const outcome = (
            await q.query<{ outcome: string }>('select coach.add_client_direct($1, $2, $3, $4::jsonb, $5::jsonb) as outcome', [
              created,
              coachId,
              account.id,
              JSON.stringify(parsed.data.services),
              JSON.stringify(details),
            ])
          ).rows[0]?.outcome
          if (outcome === 'coach_unavailable') throw new ApiError('INVALID_COACH')
          if (outcome === 'already_client') throw new ApiError('ALREADY_CLIENT')
          if (outcome !== 'added') throw new Error('unexpected add outcome')
          return created
        },
        membership.gymId,
        account.id,
      )
      return reply.status(201).send({ client: { userId } })
    },
  )
}
