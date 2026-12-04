import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { findMemberships } from '../accounts.ts'
import type { Deps } from '../app.ts'
import { INVITE_COLUMNS as COLUMNS, assertInvitable, deliverInvite, inviteView as view, inviterNameOf as inviterName, type InviteRow } from '../coach-invites.ts'
import { ApiError } from '../errors.ts'
import { INVITE_TTL_DAYS, assertUnderDailyLimit, hashToken, isUniqueViolation, newToken } from '../invites.ts'

const createSchema = z.strictObject({
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  email: z.email().max(254),
  role: z.literal('coach'),
})

const acceptSchema = z.union([z.strictObject({ token: z.string().min(20).max(100) }), z.strictObject({ invitationId: z.uuid() })])

const previewQuerySchema = z.strictObject({ token: z.string().min(20).max(100) })

export function registerInvitationRoutes(app: FastifyInstance, deps: Deps) {
  const deliver = (input: Parameters<typeof deliverInvite>[1]) => deliverInvite(deps, input)

  // Head coach: invite a coach by email. The person joins only when they accept.
  app.post(
    '/v1/coach/invitations',
    { config: { access: 'member', roles: ['head_coach'], rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const parsed = createSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      const email = parsed.data.email.toLowerCase()
      const name = `${parsed.data.firstName} ${parsed.data.lastName}`
      const { token, hash } = newToken()

      const created = await deps.db.run(
        async (q) => {
          await assertUnderDailyLimit(q, account.id)
          // One gym per person (CW-ADR-052): someone in this gym, in another gym, or a platform admin is refused here.
          await assertInvitable(q, membership.gymId, email)
          // An invitation that ran out of time no longer blocks a new one for the same address.
          await q.query(
            "update coach.invitations set status = 'expired' where gym_id = $1 and kind = 'coach' and email = $2 and status = 'pending' and expires_at <= now()",
            [membership.gymId, email],
          )
          let row: InviteRow | undefined
          try {
            row = (
              await q.query<InviteRow>(
                `insert into coach.invitations (gym_id, kind, email, invited_name, role, invited_by_user_id, token_hash, expires_at)
                 values ($1, 'coach', $2, $3, 'coach', $4, $5, now() + make_interval(days => $6))
                 returning ${COLUMNS}`,
                [membership.gymId, email, name, account.id, hash, INVITE_TTL_DAYS],
              )
            ).rows[0]
          } catch (error) {
            if (isUniqueViolation(error)) throw new ApiError('ALREADY_INVITED')
            throw error
          }
          if (!row) throw new Error('invitation not created')
          await q.query('insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id) values ($1, $2, $3)', [membership.gymId, row.id, account.id])
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'invitation.create', 'invitation', $3)",
            [membership.gymId, account.id, row.id],
          )
          return { row, inviter: await inviterName(q, account.id) }
        },
        membership.gymId,
        account.id,
      )

      const sent = await deliver({ to: email, invitedName: name, gymName: membership.gymName, inviterName: created.inviter, token })
      return reply.status(201).send({ invitation: view(created.row), ...sent })
    },
  )

  // The gym's coach invitations. Head coach invitations the FitSphere admin sent are not listed: only the admin manages those.
  app.get('/v1/coach/invitations', { config: { access: 'member', roles: ['head_coach'] } }, async (request) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    const result = await deps.db.run(
      (q) =>
        q.query<InviteRow>(
          `select ${COLUMNS} from coach.invitations where kind = 'coach' and role = 'coach' and status in ('pending', 'expired') order by sent_at desc`,
        ),
      membership.gymId,
    )
    return { invitations: result.rows.map(view) }
  })

  // Resend: a new link and a new 7 days. Counts toward the daily limit. Works for an expired invitation.
  app.post<{ Params: { id: string } }>(
    '/v1/coach/invitations/:id/resend',
    { config: { access: 'member', roles: ['head_coach'], rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      const { token, hash } = newToken()

      const done = await deps.db.run(
        async (q) => {
          const found = (await q.query<InviteRow>(`select ${COLUMNS} from coach.invitations where id = $1 and kind = 'coach' and role = 'coach'`, [id.data])).rows[0]
          if (!found) throw new ApiError('NOT_FOUND')
          if (found.status === 'accepted' || found.status === 'cancelled') throw new ApiError('INVITE_INVALID')
          await assertUnderDailyLimit(q, account.id)
          const row = (
            await q.query<InviteRow>(
              `update coach.invitations set token_hash = $2, status = 'pending', sent_at = now(),
                 expires_at = now() + make_interval(days => $3), resend_count = resend_count + 1
               where id = $1 returning ${COLUMNS}`,
              [id.data, hash, INVITE_TTL_DAYS],
            )
          ).rows[0]
          if (!row) throw new Error('invitation not updated')
          await q.query('insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id) values ($1, $2, $3)', [membership.gymId, row.id, account.id])
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'invitation.resend', 'invitation', $3)",
            [membership.gymId, account.id, row.id],
          )
          return { row, inviter: await inviterName(q, account.id) }
        },
        membership.gymId,
        account.id,
      )

      const sent = await deliver({ to: done.row.email, invitedName: done.row.invited_name, gymName: membership.gymName, inviterName: done.inviter, token })
      return reply.status(200).send({ invitation: view(done.row), ...sent })
    },
  )

  app.post<{ Params: { id: string } }>(
    '/v1/coach/invitations/:id/cancel',
    { config: { access: 'member', roles: ['head_coach'] } },
    async (request) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      await deps.db.run(
        async (q) => {
          const result = await q.query(
            "update coach.invitations set status = 'cancelled', cancelled_at = now() where id = $1 and kind = 'coach' and role = 'coach' and status = 'pending' returning id",
            [id.data],
          )
          if (result.rows.length === 0) throw new ApiError('INVITE_INVALID')
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'invitation.cancel', 'invitation', $3)",
            [membership.gymId, account.id, id.data],
          )
        },
        membership.gymId,
        account.id,
      )
      return { ok: true }
    },
  )

  // The signed-in person's own pending invitations (the in-app pending invite).
  app.get('/v1/coach/invitations/mine', { config: { access: 'account' } }, async (request) => {
    const account = request.account
    if (!account) throw new Error('account missing')
    if (account.isAdmin) return { invitations: [] }
    const result = await deps.db.run((q) =>
      q.query<{ id: string; gym_name: string; invited_name: string | null; role: string; expires_at: Date }>(
        'select id, gym_name, invited_name, role, expires_at from coach.invitations_for_email($1)',
        [account.email],
      ),
    )
    return {
      invitations: result.rows.map((r) => ({ id: r.id, teamName: r.gym_name, role: r.role, expiresAt: new Date(r.expires_at).toISOString() })),
    }
  })

  // What a coach invitation link says, for the sign-up screen to show before the person has an account
  // (CW-ADR-031). Public: the token in the link is the secret, and it was sent only to the invited email.
  // It returns only what that screen shows, never the token, the ids or who invited. Every bad token
  // gets the same answer as on accept, so it cannot be used to find out which invitations exist.
  app.get(
    '/v1/coach/invitations/preview',
    { config: { access: 'public', rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const query = previewQuerySchema.safeParse(request.query)
      if (!query.success) throw new ApiError('INVITE_INVALID')
      const found = (
        await deps.db.run((q) =>
          q.query<{ gym_name: string; email: string; invited_name: string | null; role: string; status: string; expires_at: Date }>(
            'select gym_name, email, invited_name, role, status, expires_at from coach.invitation_by_token($1)',
            [hashToken(query.data.token)],
          ),
        )
      ).rows[0]
      if (!found || found.status !== 'pending') throw new ApiError('INVITE_INVALID')
      if (new Date(found.expires_at).getTime() <= Date.now()) throw new ApiError('INVITE_EXPIRED')
      return { gymName: found.gym_name, invitedName: found.invited_name, email: found.email, role: found.role }
    },
  )

  // Accept by the link in the email (token) or from the in-app list (id). Only the account with the
  // invited email can accept; any other account gets the same answer as an unknown invitation.
  // The person joins with the role on the invitation (CW-ADR-052). A head coach invitation for a gym
  // that already has a head coach makes the current one a coach first: they keep their clients.
  app.post(
    '/v1/coach/invitations/accept',
    { config: { access: 'account', rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const account = request.account
      if (!account) throw new Error('account missing')
      // A platform admin never joins a gym.
      if (account.isAdmin) throw new ApiError('FORBIDDEN')
      const parsed = acceptSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')

      type Found = { id: string; gym_id: string; gym_name: string; email: string; invited_name: string | null; role: string; status: string; expires_at: Date }
      const data = parsed.data
      const token = 'token' in data ? data.token : null
      const invitationId = 'invitationId' in data ? data.invitationId : null
      let found: Found | undefined
      if (token) {
        found = (
          await deps.db.run((q) =>
            q.query<Found>('select id, gym_id, gym_name, email, invited_name, role, status, expires_at from coach.invitation_by_token($1)', [hashToken(token)]),
          )
        ).rows[0]
      } else {
        const mine = await deps.db.run((q) =>
          q.query<Found>("select id, gym_id, gym_name, email, invited_name, role, 'pending' as status, expires_at from coach.invitations_for_email($1)", [account.email]),
        )
        found = mine.rows.find((r) => r.id === invitationId)
      }

      if (!found || found.email !== account.email.toLowerCase()) throw new ApiError('INVITE_INVALID')
      if (found.status !== 'pending') throw new ApiError('INVITE_INVALID')
      if (new Date(found.expires_at).getTime() <= Date.now()) throw new ApiError('INVITE_EXPIRED')
      if ((await findMemberships(deps.db, account.id)).length > 0) throw new ApiError('ALREADY_IN_TEAM')

      const role = found.role === 'head_coach' ? 'head_coach' : 'coach'
      const invite = found
      await deps.db.run(
        async (q) => {
          const accepted = await q.query(
            "update coach.invitations set status = 'accepted', accepted_user_id = $2, accepted_at = now() where id = $1 and status = 'pending' and expires_at > now() returning id",
            [invite.id, account.id],
          )
          if (accepted.rows.length === 0) throw new ApiError('INVITE_INVALID')
          if (role === 'head_coach') {
            // The old head goes first: a gym may have only one head coach at any moment.
            const demoted = await q.query<{ user_id: string }>(
              "update coach.gym_members set role = 'coach' where role = 'head_coach' and status <> 'deactivated' returning user_id",
            )
            for (const d of demoted.rows) {
              await q.query(
                "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, 'head_coach.replaced', 'coach', $3, $4::jsonb)",
                [invite.gym_id, account.id, d.user_id, JSON.stringify({ to: account.id })],
              )
            }
          }
          try {
            // A person the admin removed from this gym earlier comes back on the same row.
            await q.query(
              `insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, $3)
               on conflict (gym_id, user_id) do update set role = excluded.role, status = 'active', deactivated_at = null`,
              [invite.gym_id, account.id, role],
            )
          } catch (error) {
            if (isUniqueViolation(error)) throw new ApiError('HEAD_COACH_TAKEN')
            throw error
          }
          if (invite.invited_name) {
            await q.query(
              'insert into coach.member_profiles (user_id, display_name) values ($1, $2) on conflict (user_id) do update set display_name = coalesce(coach.member_profiles.display_name, excluded.display_name)',
              [account.id, invite.invited_name],
            )
          }
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'invitation.accept', 'invitation', $3)",
            [invite.gym_id, account.id, invite.id],
          )
        },
        invite.gym_id,
        account.id,
      )
      return { team: { id: invite.gym_id, name: invite.gym_name, role } }
    },
  )
}
