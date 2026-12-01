import { createHash, randomBytes } from 'node:crypto'
import type { Queryable } from './db.ts'
import { ApiError } from './errors.ts'

// Shared by coach invitations and client invitations: token, expiry, daily limit.

export const INVITE_TTL_DAYS = 7
export const DAILY_INVITE_LIMIT = 20

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export const newToken = () => {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashToken(token) }
}

export const isUniqueViolation = (error: unknown) => typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'

/** One limit per person, counting coach and client invitations together (every first send and resend). */
export async function assertUnderDailyLimit(q: Queryable, userId: string) {
  const { rows } = await q.query<{ n: number }>(
    "select count(*)::int n from coach.invitation_sends where sent_by_user_id = $1 and sent_at > now() - interval '24 hours'",
    [userId],
  )
  if ((rows[0]?.n ?? 0) >= DAILY_INVITE_LIMIT) throw new ApiError('INVITE_LIMIT')
}
