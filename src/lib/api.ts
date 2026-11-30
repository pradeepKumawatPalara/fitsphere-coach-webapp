import { loadEnv } from '@/lib/env'

// The web app talks only to the coach API (CLAUDE.md rule 1). These types are written by hand
// for now; replace them with the generated client (`npm run gen:api`) once the API publishes its
// OpenAPI spec (CW-ADR-024).

export type TeamRole = 'head_coach' | 'coach'
export type Me = {
  user: { id: string; email: string; onboardedAt: string | null }
  team: { id: string; name: string; role: TeamRole } | null
}

export type Summary = {
  clients: number
  /** null for a coach: only the head coach sees the team size. */
  coaches: number | null
  programs: number
  needsAttention: number
  unreadNotifications: number
}

export type Settings = {
  email: string
  displayName: string | null
  theme: 'system' | 'light' | 'dark'
  weightUnit: 'kg' | 'lb'
  timeZone: string
  photoUrl: string | null
}

export type Invitation = {
  id: string
  email: string
  invitedName: string | null
  role: string
  status: 'pending' | 'expired'
  sentAt: string
  expiresAt: string
  resendCount: number
}

/** 'email': sent. 'link' or 'failed': no email went out, so the head coach shares inviteLink. */
export type InviteResult = { invitation: Invitation; delivery: 'email' | 'link' | 'failed'; inviteLink?: string }

export type CoachMember = {
  id: string
  userId: string
  role: TeamRole
  status: 'invited' | 'active'
  displayName: string | null
  email: string
  clientCount: number
}

export type CoachClient = { userId: string; name: string | null; goal: string | null; since: string }

export type MyInvitation = { id: string; teamName: string; role: string; expiresAt: string }

export type NotificationItem = { id: string; kind: string; text: string; createdAt: string; read: boolean }

export class ApiRequestError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

export type GetToken = () => Promise<string | null>

type Options = { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown }

export async function apiFetch<T>(getToken: GetToken, path: string, options: Options = {}): Promise<T> {
  const token = await getToken()
  if (!token) throw new ApiRequestError('AUTH_REQUIRED', 401)
  let response: Response
  try {
    response = await fetch(`${loadEnv().VITE_API_BASE_URL.replace(/\/+$/, '')}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    // The browser could not reach the coach API at all (it is not running, wrong address, or blocked).
    throw new ApiRequestError('NETWORK', 0)
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null
    const code = typeof body?.error?.code === 'string' ? body.error.code : 'SERVICE_UNAVAILABLE'
    throw new ApiRequestError(code, response.status)
  }
  return (await response.json()) as T
}
