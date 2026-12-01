import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// D04.2: the Coaches page shows deactivated coaches behind an Active / Deactivated filter. Synthetic data only.
type Coach = { userId: string; role: string; status: string; displayName: string | null; email: string; clientCount: number; deactivatedAt: string | null }
type Reply = { coaches: Coach[]; counts: { active: number; deactivated: number } }

describe('GET /v1/coach/coaches?status=', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let priya: { userId: string; token: string }

  async function addCoach(subject: string, email: string, name: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    await h.pglite.query('insert into coach.member_profiles (user_id, display_name) values ($1, $2)', [userId, name])
    return { userId, token: await h.tokenFor(subject) }
  }
  const list = async (token: string, query = '') => {
    const res = await h.get(`/v1/coach/coaches${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<Reply>()
  }

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test', 'Neha Kapoor')
    arjun = await addCoach('c-arjun', 'arjun@example.test', 'Arjun Rao')
    priya = await addCoach('c-priya', 'priya@example.test', 'Priya Nair')
    const client = await h.seedUser('cl-1', 'cl-1@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, client])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, arjun.userId, client])
    // Arjun leaves: his client goes to Neha, then he is deactivated (the route that does it is tested in coaches.test.ts)
    expect((await h.post(`/v1/coach/coaches/${arjun.userId}/deactivate`, { allTo: neha.userId }, head.token)).statusCode).toBe(200)
  })
  afterAll(async () => h.close())

  it('lists the active team by default, as before, and does not list a deactivated coach', async () => {
    const l = await list(head.token)
    expect(l.coaches.map((c) => c.displayName ?? c.email).sort()).toEqual(['Neha Kapoor', 'Priya Nair', 'head@example.test'].sort())
    expect(l.coaches.every((c) => c.deactivatedAt === null)).toBe(true)
    expect(await list(head.token, '?status=active')).toEqual(l)
  })

  it('lists the deactivated coaches, with the day they left and no clients', async () => {
    const l = await list(head.token, '?status=deactivated')
    expect(l.coaches).toHaveLength(1)
    expect(l.coaches[0]).toMatchObject({ userId: arjun.userId, displayName: 'Arjun Rao', email: 'arjun@example.test', status: 'deactivated', role: 'coach', clientCount: 0 })
    expect(new Date(l.coaches[0]?.deactivatedAt ?? '').getTime()).toBeGreaterThan(Date.now() - 60_000)
  })

  it('says how many there are in each list, from either list', async () => {
    expect((await list(head.token)).counts).toEqual({ active: 3, deactivated: 1 })
    expect((await list(head.token, '?status=deactivated')).counts).toEqual({ active: 3, deactivated: 1 })
  })

  it('shows the most recently deactivated coach first', async () => {
    await h.pglite.query('update coach.gym_members set status = $2, deactivated_at = now() + interval \'1 hour\' where user_id = $1', [priya.userId, 'deactivated'])
    const l = await list(head.token, '?status=deactivated')
    expect(l.coaches.map((c) => c.displayName)).toEqual(['Priya Nair', 'Arjun Rao'])
    expect(l.counts).toEqual({ active: 2, deactivated: 2 })
    expect((await list(head.token)).coaches.map((c) => c.displayName ?? c.email).sort()).toEqual(['Neha Kapoor', 'head@example.test'].sort())
  })

  it('is for the head coach only, and never shows another gym\'s coaches', async () => {
    expect((await h.get('/v1/coach/coaches?status=deactivated', neha.token)).statusCode).toBe(403)
    expect((await h.get('/v1/coach/coaches?status=deactivated')).statusCode).toBe(401)
    const other = await list(otherHead.token, '?status=deactivated')
    expect(other.coaches).toEqual([])
    expect(other.counts).toEqual({ active: 1, deactivated: 0 })
  })

  it('refuses a status that does not exist', async () => {
    for (const q of ['?status=archived', '?status=', '?status=DEACTIVATED']) expect((await h.get(`/v1/coach/coaches${q}`, head.token)).statusCode, q).toBe(400)
  })
})
