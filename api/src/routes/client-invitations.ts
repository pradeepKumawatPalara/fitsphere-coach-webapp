import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { detailKinds, detailsSchema, joinedNameOk, namePart, storedDetails } from '../client-details.ts'
import { ApiError } from '../errors.ts'
import { INVITE_TTL_DAYS, assertUnderDailyLimit, isUniqueViolation, newToken } from '../invites.ts'

// Client invitations (task D04.3, CW-ADR-030). A pending invitation is an "invited client"; the client
// and the coach link exist only after acceptance. No email is sent (CLAUDE.md rule 10): the API hands
// back a link when CLIENT_INVITE_URL is set, and the head coach or coach shares it by hand.

const SERVICE_DEFAULTS = { training: true, nutrition: true, checkins: true, touchpoints: true, autonomy: false }
const servicesSchema = z
  .strictObject({
    training: z.boolean().default(true),
    nutrition: z.boolean().default(true),
    checkins: z.boolean().default(true),
    touchpoints: z.boolean().default(true),
    autonomy: z.boolean().default(false),
  })
  .default(SERVICE_DEFAULTS)

const createSchema = z
  .strictObject({
    // the client app's own name rules (FitSphere D-184): letters, spaces and . ' - ; 2 to 60 characters joined
    firstName: namePart,
    lastName: namePart,
    email: z.email().max(254),
    /** Head coach only. A coach always invites for themselves. */
    coachUserId: z.uuid().optional(),
    services: servicesSchema,
    /** Optional details about the client (CW-ADR-032). Kept on the invitation, never shown back. */
    details: detailsSchema.optional(),
  })
  .refine((v) => joinedNameOk(v.firstName, v.lastName))

type Row = {
  id: string
  email: string
  invited_name: string | null
  coach_user_id: string | null
  status: string
  sent_at: Date
  expires_at: Date
  resend_count: number
  services: Record<string, unknown>
}
const COLUMNS = 'id, email, invited_name, coach_user_id, status, sent_at, expires_at, resend_count, services'

export function clientInvitationView(row: Row) {
  const expired = row.status === 'pending' && new Date(row.expires_at).getTime() <= Date.now()
  return {
    id: row.id,
    email: row.email,
    invitedName: row.invited_name,
    coachUserId: row.coach_user_id,
    status: expired ? 'expired' : row.status,
    sentAt: new Date(row.sent_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    resendCount: row.resend_count,
    services: row.services,
  }
}

export function registerClientInvitationRoutes(app: FastifyInstance, deps: Deps) {
  const inviteUrl = deps.config.clientInviteUrl?.trim()
  /** The link to share, or nothing while the owner has not decided how clients accept (C-D7). */
  const linkFor = (token: string) =>
    inviteUrl
      ? { delivery: 'link' as const, inviteLink: `${inviteUrl}${inviteUrl.includes('?') ? '&' : '?'}token=${token}` }
      : { delivery: 'none' as const }

  /** The invitation, if the caller may act on it: the head coach, the assigned coach, or who sent it. */
  async function visible(q: Queryable, id: string, head: boolean, userId: string) {
    const row = (
      await q.query<Row>(
        `select ${COLUMNS} from coach.invitations where id = $1 and kind = 'client' and ($2::boolean or coach_user_id = $3 or invited_by_user_id = $3)`,
        [id, head, userId],
      )
    ).rows[0]
    if (!row) throw new ApiError('NOT_FOUND')
    return row
  }

  app.post(
    '/v1/coach/client-invitations',
    { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const parsed = createSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      const head = membership.role === 'head_coach'
      if (!head && parsed.data.coachUserId && parsed.data.coachUserId !== account.id) throw new ApiError('FORBIDDEN')
      const coachId = head ? (parsed.data.coachUserId ?? account.id) : account.id
      const email = parsed.data.email.toLowerCase()
      const name = `${parsed.data.firstName} ${parsed.data.lastName}`
      const { token, hash } = newToken()
      // the name the coach typed is part of the profile kept for the client on acceptance (CW-ADR-048)
      const typed = storedDetails(parsed.data.details)
      const details = { ...typed, profile: { ...(typed.profile as object | undefined), firstName: parsed.data.firstName, lastName: parsed.data.lastName } }

      const row = await deps.db.run(
        async (q) => {
          await assertUnderDailyLimit(q, account.id)
          const coach = await q.query("select 1 from coach.gym_members where user_id = $1 and status = 'active'", [coachId])
          if (!coach.rows[0]) throw new ApiError('INVALID_COACH')
          const existing = await q.query<{ exists: boolean }>('select coach.client_exists_by_email($1) as exists', [email])
          if (existing.rows[0]?.exists) throw new ApiError('ALREADY_CLIENT')
          // An invitation that ran out of time no longer blocks a new one for the same address.
          await q.query(
            "update coach.invitations set status = 'expired' where gym_id = $1 and kind = 'client' and email = $2 and status = 'pending' and expires_at <= now()",
            [membership.gymId, email],
          )
          let created: Row | undefined
          try {
            created = (
              await q.query<Row>(
                `insert into coach.invitations (gym_id, kind, email, invited_name, invited_by_user_id, coach_user_id, services, details, token_hash, expires_at)
                 values ($1, 'client', $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, now() + make_interval(days => $9))
                 returning ${COLUMNS}`,
                [membership.gymId, email, name, account.id, coachId, JSON.stringify(parsed.data.services), JSON.stringify(details), hash, INVITE_TTL_DAYS],
              )
            ).rows[0]
          } catch (error) {
            if (isUniqueViolation(error)) throw new ApiError('ALREADY_INVITED')
            throw error
          }
          if (!created) throw new Error('invitation not created')
          await q.query('insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id) values ($1, $2, $3)', [membership.gymId, created.id, account.id])
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, 'client_invitation.create', 'invitation', $3, $4::jsonb)",
            // Which kinds of detail were given, never their values (they are personal data).
            [membership.gymId, account.id, created.id, JSON.stringify({ coach: coachId, services: parsed.data.services, details: detailKinds(typed) })],
          )
          return created
        },
        membership.gymId,
        account.id,
      )
      return reply.status(201).send({ invitation: clientInvitationView(row), ...linkFor(token) })
    },
  )

  // Resend: a new link and a new 7 days. Counts toward the daily limit. Works for an expired invitation.
  app.post<{ Params: { id: string } }>(
    '/v1/coach/client-invitations/:id/resend',
    { config: { access: 'member', rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      const head = membership.role === 'head_coach'
      const { token, hash } = newToken()

      const row = await deps.db.run(
        async (q) => {
          const found = await visible(q, id.data, head, account.id)
          if (found.status === 'accepted' || found.status === 'cancelled') throw new ApiError('INVITE_INVALID')
          await assertUnderDailyLimit(q, account.id)
          const updated = (
            await q.query<Row>(
              `update coach.invitations set token_hash = $2, status = 'pending', sent_at = now(),
                 expires_at = now() + make_interval(days => $3), resend_count = resend_count + 1
               where id = $1 returning ${COLUMNS}`,
              [id.data, hash, INVITE_TTL_DAYS],
            )
          ).rows[0]
          if (!updated) throw new Error('invitation not updated')
          await q.query('insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id) values ($1, $2, $3)', [membership.gymId, updated.id, account.id])
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'client_invitation.resend', 'invitation', $3)",
            [membership.gymId, account.id, updated.id],
          )
          return updated
        },
        membership.gymId,
        account.id,
      )
      return { invitation: clientInvitationView(row), ...linkFor(token) }
    },
  )

  // Cancel: the invitation ends and the same email can be invited again. Works for an expired one too.
  app.post<{ Params: { id: string } }>('/v1/coach/client-invitations/:id/cancel', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = z.uuid().safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const head = membership.role === 'head_coach'
    await deps.db.run(
      async (q) => {
        const found = await visible(q, id.data, head, account.id)
        if (found.status !== 'pending' && found.status !== 'expired') throw new ApiError('INVITE_INVALID')
        // The details typed for a person who never joined are removed with the invitation (CW-ADR-032).
        await q.query("update coach.invitations set status = 'cancelled', cancelled_at = now(), details = '{}'::jsonb where id = $1", [id.data])
        await q.query(
          "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'client_invitation.cancel', 'invitation', $3)",
          [membership.gymId, account.id, id.data],
        )
      },
      membership.gymId,
      account.id,
    )
    return { ok: true }
  })

  // DEVELOPMENT ONLY (CW-ADR-030). Not registered at all unless ALLOW_SIMULATED_ACCEPT=true, so in
  // production this address answers 404. It makes a fake client account (the dev-only function installed
  // by `npm run dev:install`), then accepts the invitation as that account through the same function the
  // real client-app path will use. Head coach only. Any failure rolls the fake account back too.
  if (deps.config.allowSimulatedAccept) {
    app.post<{ Params: { id: string } }>('/v1/coach/client-invitations/:id/simulate-accept', { config: { access: 'member', roles: ['head_coach'] } }, async (request) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')

      const clientUserId = await deps.db.run(
        async (q) => {
          const found = await visible(q, id.data, true, account.id)
          let fake: string | undefined
          try {
            // The suggested profile and targets go to the fake account, as a real client app would apply them.
            const stored = (await q.query<{ details: Record<string, unknown> }>('select details from coach.invitations where id = $1', [id.data])).rows[0]?.details ?? {}
            fake = (
              await q.query<{ id: string }>('select coach_dev.simulate_client_account($1, $2::jsonb) as id', [
                found.invited_name ?? 'Simulated client',
                JSON.stringify(stored),
              ])
            ).rows[0]?.id
          } catch (error) {
            // 42883: the function is missing; 3F000: its schema is missing. Run `npm run dev:install`.
            const code = typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined
            if (code === '42883' || code === '3F000') throw new ApiError('SERVICE_UNAVAILABLE')
            throw error
          }
          if (!fake) throw new Error('fake account not created')
          const outcome = (await q.query<{ outcome: string }>('select coach.accept_client_invitation($1, $2) as outcome', [id.data, fake])).rows[0]?.outcome
          if (outcome === 'not_pending') throw new ApiError('INVITE_INVALID')
          if (outcome === 'expired') throw new ApiError('INVITE_EXPIRED')
          if (outcome === 'coach_unavailable') throw new ApiError('INVALID_COACH')
          if (outcome === 'already_client') throw new ApiError('ALREADY_CLIENT')
          if (outcome === 'not_found') throw new ApiError('NOT_FOUND')
          if (outcome !== 'accepted') throw new Error('unexpected accept outcome')
          return fake
        },
        membership.gymId,
        account.id,
      )
      return { client: { userId: clientUserId } }
    })
  }
}
