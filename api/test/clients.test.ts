import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

type Client = { userId: string; name: string | null; goal: string | null; status: string; coach: { userId: string; email: string } | null; tags: Array<{ id: string; name: string }> }
type List = { total: number; clients: Client[] }

// Task D04.4, API part. Synthetic data only. Compliance fields are deliberately absent (CW-ADR-029).
describe('GET /v1/coach/clients', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let otherHead: { userId: string; token: string; gymId: string }
  const id: Record<string, string> = {}
  let fatLoss = ''
  let knee = ''

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(gymId: string, key: string, name: string, coachUserId: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id, goal) values ($1, $2, $3)', [gymId, userId, `Goal of ${name}`])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
    return userId
  }
  async function tag(gymId: string, name: string, ...clientKeys: string[]) {
    const tagId = only((await h.pglite.query<{ id: string }>('insert into coach.client_tags (gym_id, name) values ($1, $2) returning id', [gymId, name])).rows).id
    for (const k of clientKeys) await h.pglite.query('insert into coach.client_tag_links (gym_id, client_user_id, tag_id) values ($1, $2, $3)', [gymId, id[k], tagId])
    return tagId
  }
  const list = async (token: string, query = '') => (await h.get(`/v1/coach/clients${query}`, token)).json<List>()
  const names = (l: List) => l.clients.map((c) => c.name)

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    await addClient(head.gymId, 'aisha', 'Aisha Khan', neha.userId)
    await addClient(head.gymId, 'rohan', 'Rohan Das', neha.userId)
    await addClient(head.gymId, 'meera', 'Meera Iyer', arjun.userId)
    await addClient(head.gymId, 'nikhil', 'Nikhil Jain', null)
    await addClient(otherHead.gymId, 'stranger', 'Zed Stranger', otherHead.userId)
    fatLoss = await tag(head.gymId, 'Fat loss', 'aisha', 'meera')
    knee = await tag(head.gymId, 'Knee injury', 'rohan')
  })
  afterAll(async () => h.close())

  it('gives the head coach every active client in the gym, by name, with coach and tags', async () => {
    const l = await list(head.token)
    expect(l.total).toBe(4)
    expect(names(l)).toEqual(['Aisha Khan', 'Meera Iyer', 'Nikhil Jain', 'Rohan Das'])
    const aisha = only(l.clients.filter((c) => c.name === 'Aisha Khan'))
    expect(aisha).toMatchObject({ userId: id.aisha, goal: 'Goal of Aisha Khan', status: 'active', coach: { userId: neha.userId, email: 'neha@example.test' } })
    expect(aisha.tags.map((t) => t.name)).toEqual(['Fat loss'])
    expect(only(l.clients.filter((c) => c.name === 'Nikhil Jain')).coach).toBeNull()
  })

  it('gives a coach only their own clients, and never another gym\'s', async () => {
    expect(names(await list(neha.token))).toEqual(['Aisha Khan', 'Rohan Das'])
    expect(names(await list(arjun.token))).toEqual(['Meera Iyer'])
    // a coach cannot widen the view by asking for another coach's clients
    expect((await list(neha.token, `?coaches=${arjun.userId}`)).total).toBe(0)
    expect(names(await list(otherHead.token))).toEqual(['Zed Stranger'])
    expect((await list(head.token)).clients.some((c) => c.userId === id.stranger)).toBe(false)
  })

  it('searches names and tags, and treats % and _ as plain text', async () => {
    expect(names(await list(head.token, '?q=roh'))).toEqual(['Rohan Das'])
    expect(names(await list(head.token, '?q=fat'))).toEqual(['Aisha Khan', 'Meera Iyer'])
    expect((await list(head.token, '?q=%25')).total).toBe(0)
    expect((await list(head.token, '?q=_')).total).toBe(0)
  })

  it('filters by coach and by tag', async () => {
    expect(names(await list(head.token, `?coaches=${arjun.userId},${neha.userId}`))).toEqual(['Aisha Khan', 'Meera Iyer', 'Rohan Das'])
    expect(names(await list(head.token, `?tags=${knee}`))).toEqual(['Rohan Das'])
    expect(names(await list(head.token, `?tags=${fatLoss},${knee}`))).toEqual(['Aisha Khan', 'Meera Iyer', 'Rohan Das'])
    expect(names(await list(head.token, `?coaches=${neha.userId}&tags=${fatLoss}`))).toEqual(['Aisha Khan'])
  })

  it('lists the tags of the gym with how many of the caller clients have each', async () => {
    const tagsOf = async (token: string) => (await h.get('/v1/coach/tags', token)).json<{ tags: Array<{ id: string; name: string; clientCount: number }> }>().tags.map((t) => [t.name, t.clientCount])
    expect(await tagsOf(head.token)).toEqual([['Fat loss', 2], ['Knee injury', 1]])
    expect(await tagsOf(neha.token)).toEqual([['Fat loss', 1], ['Knee injury', 1]])
    expect(await tagsOf(arjun.token)).toEqual([['Fat loss', 1], ['Knee injury', 0]])
    expect(await tagsOf(otherHead.token)).toEqual([])
    expect((await h.get('/v1/coach/tags')).statusCode).toBe(401)
  })

  it('pages 9 at a time by default and says the full total', async () => {
    const first = await list(head.token, '?limit=2')
    expect(first.total).toBe(4)
    expect(names(first)).toEqual(['Aisha Khan', 'Meera Iyer'])
    expect(names(await list(head.token, '?limit=2&offset=2'))).toEqual(['Nikhil Jain', 'Rohan Das'])
    expect((await list(head.token, '?offset=4')).clients).toEqual([])
    expect((await list(head.token)).clients).toHaveLength(4)
  })

  it('shows archived clients under the coach who had them, and only to that coach and the head coach', async () => {
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [id.rohan])
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [id.rohan])
    expect(names(await list(head.token))).not.toContain('Rohan Das')
    const archived = await list(head.token, '?status=archived')
    expect(names(archived)).toEqual(['Rohan Das'])
    expect(archived.clients[0]?.coach?.userId).toBe(neha.userId)
    expect(names(await list(neha.token, '?status=archived'))).toEqual(['Rohan Das'])
    expect((await list(arjun.token, '?status=archived')).total).toBe(0)
  })

  it('refuses bad input, and needs a sign-in', async () => {
    for (const q of ['?limit=0', '?limit=51', '?offset=-1', '?status=pending','?coaches=nope', '?tags=1,2', `?q=${'x'.repeat(81)}`]) {
      expect((await h.get(`/v1/coach/clients${q}`, head.token)).statusCode, q).toBe(400)
    }
    expect((await h.get('/v1/coach/clients')).statusCode).toBe(401)
  })

  it('carries the compliance summary and the needs of each active client (detail: client-list-compliance.test.ts)', async () => {
    const c = only((await list(head.token, '?limit=1')).clients)
    expect(Object.keys(c).sort()).toEqual(['archivedAt', 'coach', 'compliance', 'goal', 'lastContactAt', 'name', 'needs', 'referredBy', 'startedAt', 'status', 'tags', 'timeZone', 'userId'])
    // the latest coach touchpoint: an ISO time, or null when the coach has not acted on the client yet
    const last: unknown = (c as Record<string, unknown>).lastContactAt
    expect(last === null || (typeof last === 'string' && !Number.isNaN(Date.parse(last)))).toBe(true)
  })
})
