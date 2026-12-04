// One error shape for the whole API: { "error": { "code": "...", "message": "..." } }.
// Messages are fixed text, never built from the request, so an error cannot echo personal data.

export const ERRORS = {
  AUTH_REQUIRED: { status: 401, message: 'Sign in to continue.' },
  FORBIDDEN: { status: 403, message: 'You do not have access to this.' },
  EMAIL_NOT_VERIFIED: { status: 403, message: 'Confirm your email address first.' },
  AGE_CONFIRMATION_REQUIRED: { status: 400, message: 'You must confirm you are 18 or older.' },
  VALIDATION_FAILED: { status: 400, message: 'Some details are missing or not valid.' },
  NOT_FOUND: { status: 404, message: 'Not found.' },
  ACCOUNT_SETUP_REQUIRED: { status: 409, message: 'Finish setting up your account first.' },
  INVITE_INVALID: { status: 400, message: 'This invitation is not valid.' },
  INVITE_EXPIRED: { status: 410, message: 'This invitation has expired. Ask for a new one.' },
  INVITE_LIMIT: { status: 429, message: 'You have reached the limit of 20 invitations a day.' },
  ALREADY_MEMBER: { status: 409, message: 'That person is already on your team.' },
  ALREADY_CLIENT: { status: 409, message: 'That person is already a client of your team.' },
  ALREADY_INVITED: { status: 409, message: 'An invitation to that email is already pending. Resend it instead.' },
  STORAGE_UNAVAILABLE: { status: 503, message: 'Photo upload is not set up yet.' },
  ADD_CLIENT_UNAVAILABLE: { status: 503, message: 'Adding clients is not switched on yet.' },
  DETAILS_UNAVAILABLE: { status: 503, message: "Changing a client's details is not switched on yet." },
  REASSIGNMENT_REQUIRED: { status: 409, message: 'Choose a new coach for every client first.' },
  CANNOT_DEACTIVATE_HEAD: { status: 409, message: 'Hand over the team to another coach before deactivating the head coach.' },
  INVALID_COACH: { status: 400, message: 'That person cannot take clients.' },
  TAG_EXISTS: { status: 409, message: 'A tag with that name already exists.' },
  CLIENT_ARCHIVED: { status: 409, message: 'This client is archived. Restore them first.' },
  CLIENT_NOT_ARCHIVED: { status: 409, message: 'This client is not archived.' },
  COACH_REQUIRED: { status: 409, message: 'Choose a coach for this client first.' },
  TYPE_LOCKED: { status: 400, message: 'The type of a program cannot change after it is created.' },
  PROGRAM_ARCHIVED: { status: 409, message: 'This program is archived. Restore it first.' },
  PLAN_OVERLAP: { status: 409, message: 'These dates overlap another plan.' },
  WORKOUT_DONE: { status: 409, message: 'The client has done this workout, so it cannot be changed.' },
  NEVER_PUBLISHED: { status: 409, message: 'This item has never been published. Delete it instead.' },
  SYNC_OFF: { status: 409, message: 'Sending changes to clients is turned off for this program.' },
  LAST_WEEK: { status: 409, message: 'A program needs at least one week.' },
  NO_TEAM: { status: 409, message: 'Create or join a team first.' },
  ALREADY_IN_TEAM: { status: 409, message: 'You already belong to a team.' },
  TEAM_CREATION_DISABLED: { status: 403, message: 'Gyms are set up by FitSphere. Ask your gym for an invitation.' },
  MEMBER_OF_ANOTHER_GYM: { status: 409, message: 'That person already belongs to a gym. One person can be in one gym only.' },
  INVITEE_IS_ADMIN: { status: 409, message: 'That email belongs to a FitSphere admin and cannot join a gym.' },
  HEAD_COACH_ALREADY_INVITED: { status: 409, message: 'This gym already has a pending head coach invitation. Resend or cancel it first.' },
  HEAD_COACH_TAKEN: { status: 409, message: 'Someone else just became head coach of this gym. Refresh to see who.' },
  COACH_HAS_CLIENTS: { status: 409, message: 'This coach still has active clients. The head coach must move them first.' },
  RATE_LIMITED: { status: 429, message: 'Too many requests. Try again in a minute.' },
  SERVICE_UNAVAILABLE: { status: 503, message: 'Something is not available right now. Try again.' },
  INTERNAL: { status: 500, message: 'Something went wrong.' },
} as const

export type ErrorCode = keyof typeof ERRORS

export class ApiError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    super(code)
    this.code = code
  }

  get status(): number {
    return ERRORS[this.code].status
  }
}
