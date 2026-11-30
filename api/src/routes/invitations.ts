import { createHash, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { findMemberships } from '../accounts.ts'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { coachInvitationEmail } from '../email.ts'
import { ApiError } from '../errors.ts'

export const INVITE_TTL_DAYS = 7
export const DAILY_INVITE_LIMIT = 20

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
const newToken = () => {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashToken(token) }
}

const createSchema = z.strictObject({
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  email: z.email().max(254),
  role: z.literal('coach'),
})

const acceptSchema = z.union([z.strictObject({ token: z.string().min(20).max(100) }), z.strictObject({ invitationId: z.uuid() })])

type InviteRow = {
  id: string
  email: string
  invited_name: string | null
  role: string
  status: string
  sent_at: Date
  expires_at: Date
  resend_count: number
}

const COLUMNS = 'id, email, invited_name, role, status, sent_at, expires_at, resend_count'

function view(row: InviteRow) {
  const expired = row.status === 'pending' && new Date(row.expires_at).getTime() <= Date.now()
  return {
    id: row.id,
    email: row.email,
    invitedName: row.invited_name,
    role: row.role,
    status: expired ? 'expired' : row.status,
    sentAt: new Date(row.sent_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    resendCount: row.resend_count,
  }
}

const isUniqueViolation = (error: unknown) => typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'

async function assertUnderDailyLimit(q: Queryable, userId: string) {
  const { rows } = await q.query<{ n: number }>(
    "select count(*)::int n from coach.invitation_sends where sent_by_user_id = $1 and sent_at > now() - interval '24 hours'",
    [userId],
  )
  if ((rows[0]?.n ?? 0) >= DAILY_INVITE_LIMIT) throw new ApiError('INVITE_LIMIT')
}

export function registerInvitationRoutes(app: FastifyInstance, deps: Deps) {
  const webUrl = deps.config.corsOrigin.split(',')[0]?.trim().replace(/\/+$/, '') ?? ''

  /** Emails the link, or hands it back when no email service is set up or sending failed. */
  async function deliver(input: { to: string; invitedName: string | null; gymName: string; inviterName: string | null; token: string }) {
    const acceptUrl = `${webUrl}/accept-invite?token=${input.token}`
    if (!deps.email) return { delivery: 'link' as const, inviteLink: acceptUrl }
    try {
      await deps.email.send(
        coachInvitationEmail({
          to: input.to,
          invitedName: input.invitedName,
          gymName: input.gymName,
          inviterName: input.inviterName,
          acceptUrl,
          expiresInDays: INVITE_TTL_DAYS,
        }),
      )
      return { delivery: 'email' as const }
    } catch {
      return { delivery: 'failed' as const, inviteLink: acceptUrl }
    }
  }

  const inviterName = async (q: Queryable, userId: string) =>
    (await q.query<{ display_name: string | null }>('select display_name from coach.member_profiles where user_id = $1', [userId])).rows[0]
      ?.display_name ?? null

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
          const member = await q.query<{ exists: boolean }>('select coach.member_exists_by_email($1) as exists', [email])
          if (member.rows[0]?.exists) throw new ApiError('ALREADY_MEMBER')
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

  app.get('/v1/coach/invitations', { config: { access: 'member', roles: ['head_coach'] } }, async (request) => {
    const membership = request.membership
    if (!membership) throw new Error('membership missing')
    const result = await deps.db.run(
      (q) =>
        q.query<InviteRow>(
          `select ${COLUMNS} from coach.invitations where kind = 'coach' and status in ('pending', 'expired') order by sent_at desc`,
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
          const found = (await q.query<InviteRow>(`select ${COLUMNS} from coach.invitations where id = $1 and kind = 'coach'`, [id.data])).rows[0]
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
            "update coach.invitations set status = 'cancelled', cancelled_at = now() where id = $1 and kind = 'coach' and status = 'pending' returning id",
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

  // Accept by the link in the email (token) or from the in-app list (id). Only the account with the
  // invited email can accept; any other account gets the same answer as an unknown invitation.
  app.post(
    '/v1/coach/invitations/accept',
    { config: { access: 'account', rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const account = request.account
      if (!account) throw new Error('account missing')
      const parsed = acceptSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')

      type Found = { id: string; gym_id: string; gym_name: string; email: string; invited_name: string | null; status: string; expires_at: Date }
      const data = parsed.data
      const token = 'token' in data ? data.token : null
      const invitationId = 'invitationId' in data ? data.invitationId : null
      let found: Found | undefined
      if (token) {
        found = (
          await deps.db.run((q) =>
            q.query<Found>('select id, gym_id, gym_name, email, invited_name, status, expires_at from coach.invitation_by_token($1)', [hashToken(token)]),
          )
        ).rows[0]
      } else {
        const mine = await deps.db.run((q) =>
          q.query<Found>("select id, gym_id, gym_name, email, invited_name, 'pending' as status, expires_at from coach.invitations_for_email($1)", [account.email]),
        )
        found = mine.rows.find((r) => r.id === invitationId)
      }

      if (!found || found.email !== account.email.toLowerCase()) throw new ApiError('INVITE_INVALID')
      if (found.status !== 'pending') throw new ApiError('INVITE_INVALID')
      if (new Date(found.expires_at).getTime() <= Date.now()) throw new ApiError('INVITE_EXPIRED')
      if ((await findMemberships(deps.db, account.id)).length > 0) throw new ApiError('ALREADY_IN_TEAM')

      await deps.db.run(
        async (q) => {
          const accepted = await q.query(
            "update coach.invitations set status = 'accepted', accepted_user_id = $2, accepted_at = now() where id = $1 and status = 'pending' and expires_at > now() returning id",
            [found.id, account.id],
          )
          if (accepted.rows.length === 0) throw new ApiError('INVITE_INVALID')
          await q.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [found.gym_id, account.id])
          if (found.invited_name) {
            await q.query(
              'insert into coach.member_profiles (user_id, display_name) values ($1, $2) on conflict (user_id) do update set display_name = coalesce(coach.member_profiles.display_name, excluded.display_name)',
              [account.id, found.invited_name],
            )
          }
          await q.query(
            "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'invitation.accept', 'invitation', $3)",
            [found.gym_id, account.id, found.id],
          )
        },
        found.gym_id,
        account.id,
      )
      return { team: { id: found.gym_id, name: found.gym_name, role: 'coach' } }
    },
  )
}
