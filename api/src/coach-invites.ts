import type { Deps } from './app.ts'
import type { Queryable } from './db.ts'
import { coachInvitationEmail } from './email.ts'
import { ApiError } from './errors.ts'
import { INVITE_TTL_DAYS } from './invites.ts'

// Shared by the head coach's coach invitations and the FitSphere admin's head coach and coach
// invitations (CW-ADR-052): the row shape, how a row is shown, the link, and who may be invited.

export type InviteRow = {
  id: string
  email: string
  invited_name: string | null
  role: string
  status: string
  sent_at: Date
  expires_at: Date
  resend_count: number
}

export const INVITE_COLUMNS = 'id, email, invited_name, role, status, sent_at, expires_at, resend_count'

export function inviteView(row: InviteRow) {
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

export const webUrlOf = (deps: Deps) => deps.config.corsOrigin.split(',')[0]?.trim().replace(/\/+$/, '') ?? ''

export const acceptLink = (deps: Deps, token: string) => `${webUrlOf(deps)}/accept-invite?token=${token}`

/** Emails the link, or hands it back when no email service is set up or sending failed. */
export async function deliverInvite(
  deps: Deps,
  input: { to: string; invitedName: string | null; gymName: string; inviterName: string | null; token: string },
) {
  const acceptUrl = acceptLink(deps, input.token)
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

export const inviterNameOf = async (q: Queryable, userId: string) =>
  (await q.query<{ display_name: string | null }>('select display_name from coach.member_profiles where user_id = $1', [userId])).rows[0]
    ?.display_name ?? null

/**
 * One gym per person: refuses an email that belongs to a gym (this one: ALREADY_MEMBER, another:
 * MEMBER_OF_ANOTHER_GYM), a platform admin's email, or one with a live head coach invitation for
 * another gym. Runs inside a transaction scoped to `gymId`.
 */
export async function assertInvitable(q: Queryable, gymId: string, email: string) {
  const row = (
    await q.query<{ member_gym_id: string | null; is_admin: boolean; head_invite_gym_id: string | null }>(
      'select member_gym_id, is_admin, head_invite_gym_id from coach.invite_blockers($1)',
      [email],
    )
  ).rows[0]
  if (!row) return
  if (row.is_admin) throw new ApiError('INVITEE_IS_ADMIN')
  if (row.member_gym_id === gymId) throw new ApiError('ALREADY_MEMBER')
  if (row.member_gym_id) throw new ApiError('MEMBER_OF_ANOTHER_GYM')
  if (row.head_invite_gym_id && row.head_invite_gym_id !== gymId) throw new ApiError('MEMBER_OF_ANOTHER_GYM')
}
