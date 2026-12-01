import type { ClientCompliance, ClientListItem, InvitedClientItem, NeedKey } from '@/lib/api'
import { toCardData } from './client-mapper'

const NOW = new Date('2026-11-30T10:00:00Z').getTime()
const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()

const client: ClientListItem = {
  userId: 'c1',
  name: 'Aisha Khan',
  goal: null,
  status: 'active',
  startedAt: iso(NOW - 40 * DAY),
  coach: { userId: 'u2', displayName: null, email: 'neha@example.test' },
  tags: [{ id: 't1', name: 'Fat loss' }],
  compliance: null,
  needs: [],
}
const invited = (over: Partial<InvitedClientItem> = {}): InvitedClientItem => ({
  userId: null,
  invitationId: 'i1',
  name: 'Pooja Verma',
  email: 'pooja@example.test',
  goal: null,
  status: 'pending',
  startedAt: iso(NOW - 2 * DAY),
  expiresAt: iso(NOW + 5 * DAY),
  resendCount: 0,
  coach: null,
  tags: [],
  ...over,
})

describe('toCardData', () => {
  it('maps a client the server sent no numbers for, and leaves everything compliance based as not calculated', () => {
    const card = toCardData(client, NOW)
    expect(card).toMatchObject({ id: 'c1', name: 'Aisha Khan', coach: 'neha@example.test', coachUserId: 'u2', goal: 'No goal set', status: { label: 'Active' }, tags: ['Fat loss'] })
    expect(card.invitation).toBeUndefined()
    for (const field of ['touchpointDone', 'streak', 'nextDue', 'diet', 'training', 'nutrition', 'lastCheckIn'] as const) expect(card[field], field).toBeNull()
  })

  it('names archived clients and clients without a name or coach', () => {
    expect(toCardData({ ...client, status: 'archived' }, NOW).status.label).toBe('Archived')
    const bare = toCardData({ ...client, name: null, coach: null }, NOW)
    expect(bare).toMatchObject({ name: 'Unnamed client', coach: 'No coach yet', coachUserId: null })
  })

  it('maps an invited client under the invitation id, with when it was sent and when it ends', () => {
    const card = toCardData(invited(), NOW)
    expect(card).toMatchObject({ id: 'i1', name: 'Pooja Verma', coach: 'No coach yet', status: { kind: 'review', label: 'Invited · sent 2 days ago' } })
    expect(card.invitation).toEqual({ email: 'pooja@example.test', expired: false, expiryLabel: 'Expires 5 Dec' })
    expect(card.tags).toEqual([])
  })

  it('words the sent time for today and yesterday, and an expired invitation', () => {
    expect(toCardData(invited({ startedAt: iso(NOW - 3_600_000) }), NOW).status.label).toBe('Invited · sent today')
    expect(toCardData(invited({ startedAt: iso(NOW - DAY) }), NOW).status.label).toBe('Invited · sent 1 day ago')
    const expired = toCardData(invited({ status: 'expired', expiresAt: iso(NOW - 2 * DAY) }), NOW)
    expect(expired.status).toEqual({ kind: 'warn', label: 'Invite expired' })
    expect(expired.invitation).toMatchObject({ expired: true, expiryLabel: 'Expired 28 Nov' })
  })

  it('falls back to the email when an invitation has no name', () => {
    expect(toCardData(invited({ name: null }), NOW).name).toBe('pooja@example.test')
  })

  describe('compliance', () => {
    const base: ClientCompliance = {
      training: { d7: 60, d30: 72, d90: 68 },
      nutrition: { d7: null, d30: 40, d90: 55 },
      streak: { current: 4, best: 9 },
      touchpoints: { thisWeek: 2, goal: 2, met: true },
      nextDue: { type: 'workout', title: 'Upper A', day: '2026-11-30' },
      due: { count: 0, oldestDay: null },
      asOf: '2026-11-27',
    }
    const row = (compliance: ClientCompliance | null, needs: NeedKey[] = []): ClientListItem => ({ ...client, compliance, needs })

    it('shows the 30-day percentage with the 7 and 90 day figures, the streak and the ring', () => {
      const card = toCardData(row(base), NOW)
      expect(card.training).toEqual({ percent: 72, recent: '60 · 68', empty: 'no plan' })
      expect(card.nutrition).toEqual({ percent: 40, recent: '— · 55', empty: 'nothing counted yet' })
      expect(card.streak).toBe(4)
      expect(card.touchpointDone).toBe(true)
      expect(card.status).toEqual({ kind: 'ok', label: 'On track' })
      expect(card.nextDue).toEqual({ kind: 'ok', label: 'Next: Mon 30' })
    })

    it('says "not coached" for a switched-off module, and keeps a null figure apart from 0', () => {
      // with training off the server sends no streak and no workout as next due
      const card = toCardData(row({ ...base, training: null, nutrition: { d7: null, d30: null, d90: null }, streak: null, touchpoints: null, nextDue: null, due: null }), NOW)
      expect(card.training).toEqual({ percent: null, recent: null }) // no "empty": the client is not coached on training
      expect(card.nutrition).toMatchObject({ percent: null, empty: 'nothing counted yet' })
      expect(card.streak).toBeNull()
      expect(card.touchpointDone).toBeNull()
      expect(card.status).toEqual({ kind: 'none', label: 'Active' }) // nothing measured, so no "On track"
      expect(card.nextDue).toBeNull() // not measured on training
      expect(toCardData(row({ ...base, training: { d7: 0, d30: 0, d90: 0 } }), NOW).training?.percent).toBe(0)
    })

    it('puts the most urgent need in the status pill, in order', () => {
      const overdue = { ...base, due: { count: 2, oldestDay: '2026-11-16' } }
      expect(toCardData(row(overdue, ['no_touchpoint', 'overdue', 'due_soon']), NOW).status).toEqual({ kind: 'bad', label: 'Training overdue · 11 days' })
      expect(toCardData(row({ ...overdue, due: { count: 1, oldestDay: '2026-11-26' } }, ['overdue']), NOW).status.label).toBe('Training overdue · 1 day')
      const soon = (day: string) => toCardData(row({ ...base, nextDue: { type: 'workout', title: null, day } }, ['due_soon', 'no_touchpoint']), NOW).status
      expect(soon('2026-11-27')).toEqual({ kind: 'warn', label: 'Training due today' })
      expect(soon('2026-11-28').label).toBe('Training due tomorrow')
      expect(soon('2026-11-29').label).toBe('Training due in 2 days')
      expect(toCardData(row(base, ['no_plan', 'no_touchpoint']), NOW).status).toEqual({ kind: 'none', label: 'No training plan' })
      expect(toCardData(row(base, ['no_touchpoint']), NOW).status).toEqual({ kind: 'warn', label: 'No touchpoint this week' })
    })

    it('words the next due as overdue, today, tomorrow or a weekday, and "No training plan" when nothing is planned', () => {
      const next = (c: Partial<ClientCompliance>) => toCardData(row({ ...base, ...c }), NOW).nextDue
      expect(next({ due: { count: 1, oldestDay: '2026-11-24' } })).toEqual({ kind: 'bad', label: 'Overdue · 24 Nov' })
      expect(next({ nextDue: { type: 'workout', title: null, day: '2026-11-27' } })).toEqual({ kind: 'warn', label: 'Next: Today' })
      expect(next({ nextDue: { type: 'meal', title: 'Lunch', day: '2026-11-28' } })).toEqual({ kind: 'warn', label: 'Next: Tomorrow' })
      expect(next({ nextDue: { type: 'workout', title: null, day: '2026-12-05' } })).toEqual({ kind: 'ok', label: 'Next: Sat 5' })
      expect(next({ nextDue: null })).toEqual({ kind: 'none', label: 'No training plan' })
    })

    it('turns the ring on when the goal is met, or, with no goal, when anything was done', () => {
      const ring = (tp: ClientCompliance['touchpoints']) => toCardData(row({ ...base, touchpoints: tp }), NOW).touchpointDone
      expect(ring({ thisWeek: 1, goal: 2, met: false })).toBe(false)
      expect(ring({ thisWeek: 0, goal: 0, met: null })).toBe(false)
      expect(ring({ thisWeek: 3, goal: 0, met: null })).toBe(true)
    })

    it('does not measure an archived client', () => {
      const card = toCardData({ ...row(null), status: 'archived' }, NOW)
      expect(card).toMatchObject({ status: { label: 'Archived' }, training: null, archived: true })
    })
  })
})
