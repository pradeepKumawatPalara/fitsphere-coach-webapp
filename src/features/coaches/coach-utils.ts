import type { CoachMember } from '@/lib/api'

export const coachName = (c: Pick<CoachMember, 'displayName' | 'email'>) => c.displayName ?? c.email

/** Coaches who can take clients: active, and not the one who is giving them up. */
export const receivers = (coaches: CoachMember[], exceptUserId: string) => coaches.filter((c) => c.status === 'active' && c.userId !== exceptUserId)
