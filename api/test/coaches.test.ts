import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

type Coach = { userId: string; role: string; status: string; clientCount: number }

describe('coaches: clients, move, deactivate, hand over', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const clients: string[] = []

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(subject: string, name: string, coachUserId: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id, goal) values ($1, $2, $3)', [head.gymId, userId, 'Lose 5 kg'])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachUserId, userId])
    clients.push(userId)
    return userId
  }
  const coachesOf = async () => (await h.get('/v1/coach/coaches', head.token)).json<{ coaches: Coach[] }>().coaches
  const list = async (coach: string, query = '') =>
    (await h.get(`/v1/coach/coaches/${coach}/clients${query}`, head.token)).json<{ total: number; clients: Array<{ userId: string; name: string | null }> }>()

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    await addClient('cl-1', 'Aisha Khan', neha.userId)
    await addClient('cl-2', 'Rohan Das', neha.userId)
    await addClient('cl-3', 'Meera Iyer', arjun.userId)
  })
  afterAll(async () => h.close())

  it('shows how many clients each coach has', async () => {
    const byId = new Map((await coachesOf()).map((c) => [c.userId, c.clientCount]))
    expect(byId.get(neha.userId)).toBe(2)
    expect(byId.get(arjun.userId)).toBe(1)
    expect(byId.get(head.userId)).toBe(0)
  })

  it('lists a coach\'s clients by name, and searches', async () => {
    expect((await list(neha.userId)).clients.map((c) => c.name)).toEqual(['Aisha Khan', 'Rohan Das'])
    expect((await list(neha.userId, '?q=roh')).clients.map((c) => c.name)).toEqual(['Rohan Das'])
    expect((await list(neha.userId, '?q=%25')).total).toBe(0)
  })

  it('is for the head coach only', async () => {
    expect((await h.get(`/v1/coach/coaches/${neha.userId}/clients`, neha.token)).statusCode).toBe(403)
    expect((await h.post(`/v1/coach/clients/${clients[0]}/move`, { toCoachUserId: arjun.userId }, neha.token)).statusCode).toBe(403)
    expect((await h.post(`/v1/coach/coaches/${arjun.userId}/deactivate`, { allTo: neha.userId }, neha.token)).statusCode).toBe(403)
  })

  it('moves a client: the old coach loses them, the new coach gets them, and it is logged', async () => {
    const [aisha] = clients
    const res = await h.post(`/v1/coach/clients/${aisha}/move`, { toCoachUserId: arjun.userId }, head.token)
    expect(res.statusCode).toBe(200)
    expect((await list(neha.userId)).clients.map((c) => c.name)).toEqual(['Rohan Das'])
    expect((await list(arjun.userId)).clients.map((c) => c.name)).toEqual(['Aisha Khan', 'Meera Iyer'])
    expect(await h.count("select count(*)::int as n from coach.client_links where client_user_id = $1 and status = 'ended' and end_reason = 'reassigned'", [aisha])).toBe(1)
    expect(await h.count("select count(*)::int as n from coach.audit_log where action = 'client.move'")).toBe(1)
  })

  it('refuses to move a client to the same coach, a stranger or a made-up id', async () => {
    const [aisha] = clients
    expect(h.errorCode(await h.post(`/v1/coach/clients/${aisha}/move`, { toCoachUserId: arjun.userId }, head.token))).toBe('INVALID_COACH')
    const stranger = await h.seedUser('stranger', 'stranger@example.test')
    expect(h.errorCode(await h.post(`/v1/coach/clients/${aisha}/move`, { toCoachUserId: stranger }, head.token))).toBe('INVALID_COACH')
    expect((await h.post(`/v1/coach/clients/${aisha}/move`, { toCoachUserId: 'nope' }, head.token)).statusCode).toBe(400)
  })

  it('does not deactivate a coach until every client has a new coach, and changes nothing when it refuses', async () => {
    const res = await h.post(`/v1/coach/coaches/${arjun.userId}/deactivate`, { assignments: [{ clientUserId: clients[0] ?? '', toCoachUserId: neha.userId }] }, head.token)
    expect(h.errorCode(res)).toBe('REASSIGNMENT_REQUIRED')
    expect((await list(arjun.userId)).total).toBe(2)
    expect((await coachesOf()).find((c) => c.userId === arjun.userId)?.status).toBe('active')
  })

  it('deactivates a coach and hands their clients to one coach', async () => {
    const res = await h.post(`/v1/coach/coaches/${arjun.userId}/deactivate`, { allTo: neha.userId }, head.token)
    expect(res.statusCode).toBe(200)
    expect((await list(neha.userId)).total).toBe(3)
    expect((await coachesOf()).some((c) => c.userId === arjun.userId)).toBe(false)
    expect(await h.count("select count(*)::int as n from coach.client_links where end_reason = 'coach_deactivated'")).toBe(2)
  })

  it('never deactivates the head coach, and never hands clients to a deactivated coach', async () => {
    expect(h.errorCode(await h.post(`/v1/coach/coaches/${head.userId}/deactivate`, { allTo: neha.userId }, head.token))).toBe('CANNOT_DEACTIVATE_HEAD')
    const res = await h.post(`/v1/coach/clients/${clients[1]}/move`, { toCoachUserId: arjun.userId }, head.token)
    expect(h.errorCode(res)).toBe('INVALID_COACH')
  })

  it('hands the team over: one head coach at a time, clients stay where they are', async () => {
    const res = await h.post(`/v1/coach/coaches/${neha.userId}/make-head`, {}, head.token)
    expect(res.statusCode).toBe(200)
    const roles = new Map((await h.get('/v1/coach/coaches', neha.token)).json<{ coaches: Coach[] }>().coaches.map((c) => [c.userId, c.role]))
    expect(roles.get(neha.userId)).toBe('head_coach')
    expect(roles.get(head.userId)).toBe('coach')
    // the former head coach can no longer use head-coach screens
    expect((await h.get('/v1/coach/coaches', head.token)).statusCode).toBe(403)
    expect(await h.count("select count(*)::int as n from coach.client_links where status = 'active' and coach_user_id = $1", [neha.userId])).toBe(3)
  })

  it('cannot hand the team over to yourself or to someone outside the team', async () => {
    expect(h.errorCode(await h.post(`/v1/coach/coaches/${neha.userId}/make-head`, {}, neha.token))).toBe('INVALID_COACH')
    const stranger = await h.seedUser('stranger2', 'stranger2@example.test')
    expect(h.errorCode(await h.post(`/v1/coach/coaches/${stranger}/make-head`, {}, neha.token))).toBe('INVALID_COACH')
  })
})
