import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// D04.2 with D04.3: the Coaches page shows each coach's invited clients. Synthetic data only.
type Invited = { invitationId: string; name: string | null; email: string; status: string; sentAt: string; expiresAt: string }
type Reply = { total: number; clients: Invited[] }

describe('GET /v1/coach/coaches/:userId/invited-clients', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const ids: Record<string, string> = {}

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function invite(token: string, first: string, email: string, coachUserId?: string) {
    const res = await h.post('/v1/coach/client-invitations', { firstName: first, lastName: 'Client', email, ...(coachUserId ? { coachUserId } : {}) }, token)
    expect(res.statusCode, email).toBe(201)
    const id = res.json<{ invitation: { id: string } }>().invitation.id
    ids[email] = id
    return id
  }
  const list = async (coach: string, token: string, query = '') => {
    const res = await h.get(`/v1/coach/coaches/${coach}/invited-clients${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<Reply>()
  }

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    await invite(neha.token, 'Pooja', 'pooja@example.test')
    await invite(neha.token, 'Kabir', 'kabir@example.test')
    await invite(head.token, 'Zoya', 'zoya@example.test', arjun.userId) // the head coach invites for Arjun
    await invite(otherHead.token, 'Zed', 'zed@example.test')
  })
  afterAll(async () => h.close())

  it('lists the clients a coach invited who have not joined, newest first', async () => {
    await h.pglite.query("update coach.invitations set sent_at = now() - interval '2 days' where email = 'pooja@example.test'")
    const l = await list(neha.userId, head.token)
    expect(l.total).toBe(2)
    expect(l.clients.map((c) => c.email)).toEqual(['kabir@example.test', 'pooja@example.test'])
    expect(l.clients[0]).toMatchObject({ invitationId: ids['kabir@example.test'], name: 'Kabir Client', status: 'pending' })
    expect(Object.keys(l.clients[0] ?? {}).sort()).toEqual(['email', 'expiresAt', 'invitationId', 'name', 'sentAt', 'status'])
  })

  it('keeps each coach to their own invitations, including those the head coach sent for them', async () => {
    expect((await list(arjun.userId, head.token)).clients.map((c) => c.email)).toEqual(['zoya@example.test'])
    expect((await list(head.userId, head.token)).clients).toEqual([])
  })

  it('shows an invitation that ran out as expired, and leaves out cancelled and accepted ones', async () => {
    await h.pglite.query("update coach.invitations set expires_at = now() - interval '1 day' where email = 'pooja@example.test'")
    await h.post(`/v1/coach/client-invitations/${ids['kabir@example.test']}/cancel`, {}, neha.token)
    const l = await list(neha.userId, head.token)
    expect(l.clients.map((c) => [c.email, c.status])).toEqual([['pooja@example.test', 'expired']])
    await invite(neha.token, 'Ravi', 'ravi@example.test')
    await h.pglite.query("update coach.invitations set status = 'accepted', accepted_at = now() where email = 'ravi@example.test'")
    expect((await list(neha.userId, head.token)).total).toBe(1)
  })

  it('searches by name or email, and treats % and _ as plain text', async () => {
    expect((await list(neha.userId, head.token, '?q=pooj')).total).toBe(1)
    expect((await list(neha.userId, head.token, '?q=example.test')).total).toBe(1)
    expect((await list(neha.userId, head.token, '?q=nobody')).total).toBe(0)
    expect((await list(neha.userId, head.token, '?q=%25')).total).toBe(0)
  })

  it('is for the head coach only, never shows another gym, and refuses an unknown coach', async () => {
    expect((await h.get(`/v1/coach/coaches/${neha.userId}/invited-clients`, neha.token)).statusCode).toBe(403)
    expect((await h.get(`/v1/coach/coaches/${neha.userId}/invited-clients`)).statusCode).toBe(401)
    // the other gym's head coach asking about this gym's coach, and this gym's head coach about the other gym's
    expect((await h.get(`/v1/coach/coaches/${neha.userId}/invited-clients`, otherHead.token)).statusCode).toBe(404)
    expect((await h.get(`/v1/coach/coaches/${otherHead.userId}/invited-clients`, head.token)).statusCode).toBe(404)
    expect((await h.get('/v1/coach/coaches/6b6f0a3e-0000-4000-8000-000000000001/invited-clients', head.token)).statusCode).toBe(404)
    expect((await h.get('/v1/coach/coaches/not-an-id/invited-clients', head.token)).statusCode).toBe(400)
    expect((await h.get(`/v1/coach/coaches/${neha.userId}/invited-clients?q=${'x'.repeat(81)}`, head.token)).statusCode).toBe(400)
  })
})
