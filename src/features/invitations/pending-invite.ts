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
  ALREADY_IN_TEAM: 'You already belong to a gym, so you cannot join another with this account.',
  MEMBER_OF_ANOTHER_GYM: 'You already belong to a gym, so you cannot join another with this account.',
  HEAD_COACH_TAKEN: 'This gym already has a head coach. Ask FitSphere for a new invitation.',
  TEAM_CREATION_DISABLED: 'Gyms are set up by FitSphere. Open the invitation link you were sent.',
  FORBIDDEN: 'This account cannot join a gym. Sign in with the email address that was invited.',
}

/** "the head coach" or "a coach", for sentences about an invitation. */
export function roleText(role: string): string {
  return role === 'head_coach' ? 'the head coach' : 'a coach'
}

/** The toast after joining: it names the role, so a new head coach knows they now run the gym. */
export function joinedText(team: { name: string; role: string }): string {
  return team.role === 'head_coach' ? `You joined ${team.name} as head coach` : `You joined ${team.name}`
}
