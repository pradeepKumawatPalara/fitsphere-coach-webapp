// Holds the token of an invitation link through sign-in or sign-up, for this tab only. The person
// opens the link first, may need to log in or create an account, and is then brought back to join.
const KEY = 'fs-invite-token'

export function rememberInviteToken(token: string): void {
  try {
    sessionStorage.setItem(KEY, token)
  } catch {
    // Without storage the person opens the link again after signing in.
  }
}

export function readInviteToken(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function forgetInviteToken(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing to clear.
  }
}

export const INVITE_MESSAGES: Record<string, string> = {
  INVITE_INVALID:
    'This invitation is not valid. It may have been used or cancelled, or it was sent to a different email address. Sign in with the email address your head coach invited, then open the link again.',
  INVITE_EXPIRED: 'This invitation has expired. Ask your head coach to send a new one.',
  ALREADY_IN_TEAM: 'You already belong to a team, so you cannot join another with this account.',
}
