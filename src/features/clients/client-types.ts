import type { AvatarTone } from '@/components/user-avatar'

// What a client card or list row needs. This is a view model, not an API type: it is mapped from the
// clients list response (client-mapper.ts) and, when the API client is generated, from that.

/** Colour family of a pill: bad = red, warn = orange, ok = green, review = purple, none = grey. */
export type PillKind = 'bad' | 'warn' | 'ok' | 'review' | 'none'
export type Pill = { kind: PillKind; label: string }

/**
 * A compliance figure. `percent` is null when there is nothing to show: `empty` says why ("no plan"); without it
 * the client is not coached on this at all.
 */
export type Adherence = { percent: number | null; recent: string | null; empty?: string | undefined }

/**
 * Fields marked "null = not calculated yet" come from the compliance module (D04.1, CW-ADR-029, not
 * approved), so the list API does not send them. The UI shows a dash, never a made-up number.
 */
export type ClientCardData = {
  id: string
  name: string
  coachUserId: string | null
  coach: string
  goal: string
  tone: AvatarTone
  /** null = not calculated yet */
  touchpointDone: boolean | null
  /** null = not calculated yet */
  streak: number | null
  status: Pill
  /** null = not calculated yet */
  nextDue: Pill | null
  /** null = not calculated yet */
  diet: Pill | null
  /** null = not calculated yet */
  training: Adherence | null
  /** null = not calculated yet */
  nutrition: Adherence | null
  /** null = no check-in on record */
  lastCheckIn: string | null
  tags: string[]
  /** ISO date the client started with the gym (or the invitation was sent). */
  startedAt?: string | undefined
  /** True for an archived client. */
  archived?: boolean | undefined
  /** The coach's email, for the export only (never shown on the card). */
  coachEmail?: string | undefined
  /** ISO date the client was archived. */
  archivedAt?: string | undefined
  timeZone?: string | undefined
  referredBy?: string | undefined
  /** The longest run of days since joining (null = not calculated). */
  bestStreak?: number | null | undefined
  /** Set for an invited client: a pending invitation, not yet a client. `id` is then the invitation id. */
  invitation?: InvitationInfo | undefined
}

export type InvitationInfo = { email: string; expired: boolean; expiryLabel: string }

/** What the "⋯" menu can do. A missing action is not offered. */
export type ClientActions = {
  /** Head coach only. */
  move?: ((client: ClientCardData) => void) | undefined
  resend?: ((client: ClientCardData) => void) | undefined
  cancel?: ((client: ClientCardData) => void) | undefined
  /** Open the client's page on the Profile and settings tab. */
  profile?: ((client: ClientCardData) => void) | undefined
  /** Open the Edit tags dialog. */
  tags?: ((client: ClientCardData) => void) | undefined
  /** Ask to archive an active client. */
  archive?: ((client: ClientCardData) => void) | undefined
  /** Ask to restore an archived client. */
  restore?: ((client: ClientCardData) => void) | undefined
  /** Open the Coaching services dialog (a client who has joined and is not archived). */
  services?: ((client: ClientCardData) => void) | undefined
  /** Development only, head coach only: accept the invitation as a fake client (CW-ADR-030). */
  simulateAccept?: ((client: ClientCardData) => void) | undefined
}
