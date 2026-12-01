import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

type Assignable = { total: number; clients: Array<{ userId: string; name: string | null; currentCoachUserId: string | null }> }

describe('assign a client to a coach', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let aisha: string // with Neha
  let rohan: string // with nobody
  let archived: string // archived, with nobody

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(subject: string, name: string, coachUserId: string | null, status: 'active' | 'archived' = 'active') {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query(
      'insert into coach.gym_clients (gym_id, client_user_id, status, archived_at) values ($1, $2, $3, case when $3 = \'archived\' then now() end)',
      [head.gymId, userId, status],
    )
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachUserId, userId])
    return userId
  }
  const assignable = async (coach: string, query = '') => (await h.get(`/v1/coach/coaches/${coach}/assignable-clients${query}`, head.token)).json<Assignable>()
  const assign = (coach: string, client: string, token = head.token) => h.post(`/v1/coach/coaches/${coach}/clients`, { clientUserId: client }, token)

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('a-head', 'head@example.test')
    neha = await addCoach('a-neha', 'neha@example.test')
    arjun = await addCoach('a-arjun', 'arjun@example.test')
    aisha = await addClient('as-1', 'Aisha Khan', neha.userId)
    rohan = await addClient('as-2', 'Rohan Das', null)
    archived = await addClient('as-3', 'Old Client', null, 'archived')
  })
  afterAll(async () => h.close())

  it('lists active clients the coach does not have yet, with who has them now', async () => {
    const forArjun = await assignable(arjun.userId)
    expect(forArjun.clients.map((c) => c.name)).toEqual(['Aisha Khan', 'Rohan Das'])
    expect(forArjun.clients.find((c) => c.userId === aisha)?.currentCoachUserId).toBe(neha.userId)
    expect(forArjun.clients.find((c) => c.userId === rohan)?.currentCoachUserId).toBeNull()
    // not archived clients, and not the coach's own clients
    expect(forArjun.clients.some((c) => c.userId === archived)).toBe(false)
    expect((await assignable(neha.userId)).clients.map((c) => c.name)).toEqual(['Rohan Das'])
    expect((await assignable(arjun.userId, '?q=roh')).clients.map((c) => c.name)).toEqual(['Rohan Das'])
  })

  it('is for the head coach only', async () => {
    expect((await h.get(`/v1/coach/coaches/${arjun.userId}/assignable-clients`, neha.token)).statusCode).toBe(403)
    expect((await assign(arjun.userId, rohan, neha.token)).statusCode).toBe(403)
  })

  it('gives a client with no coach to this coach, and logs it', async () => {
    expect((await assign(arjun.userId, rohan)).statusCode).toBe(200)
    expect(await h.count("select count(*)::int as n from coach.client_links where coach_user_id = $1 and client_user_id = $2 and status = 'active'", [arjun.userId, rohan])).toBe(1)
    expect(await h.count("select count(*)::int as n from coach.audit_log where action = 'client.assign'")).toBe(1)
    expect((await assignable(arjun.userId)).clients.map((c) => c.name)).toEqual(['Aisha Khan'])
  })

  it('moves a client who has another coach: the old coach loses them', async () => {
    expect((await assign(arjun.userId, aisha)).statusCode).toBe(200)
    expect(await h.count("select count(*)::int as n from coach.client_links where coach_user_id = $1 and status = 'active'", [neha.userId])).toBe(0)
    expect(await h.count("select count(*)::int as n from coach.client_links where client_user_id = $1 and status = 'ended' and end_reason = 'reassigned'", [aisha])).toBe(1)
    expect((await assignable(arjun.userId)).total).toBe(0)
  })

  it('refuses a client the coach already has, an archived client, a stranger and a bad id', async () => {
    expect(h.errorCode(await assign(arjun.userId, aisha))).toBe('INVALID_COACH')
    expect(h.errorCode(await assign(arjun.userId, archived))).toBe('NOT_FOUND')
    const stranger = await h.seedUser('a-stranger', 'stranger@example.test')
    expect(h.errorCode(await assign(stranger, rohan))).toBe('INVALID_COACH')
    expect((await h.post(`/v1/coach/coaches/${arjun.userId}/clients`, { clientUserId: 'nope' }, head.token)).statusCode).toBe(400)
  })
})
