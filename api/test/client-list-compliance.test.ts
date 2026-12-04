import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// Task D04.4 with D04.1: compliance on the Clients list, the needs filter and the overview behind the tiles.
// "Now" is Fri 27 Nov 2026, 10:30 in Kolkata. Synthetic data only.
const NOW = new Date('2026-11-27T05:00:00Z')

type Compliance = {
  training: { d7: number | null; d30: number | null; d90: number | null } | null
  nutrition: { d7: number | null; d30: number | null; d90: number | null } | null
  streak: { current: number; best: number } | null
  touchpoints: { thisWeek: number; goal: number; met: boolean | null } | null
  nextDue: { type: string; title: string | null; day: string } | null
  due: { count: number; oldestDay: string | null } | null
  asOf: string
}
type Item = { userId: string; name: string | null; status: string; compliance: Compliance | null; needs: string[] }
type List = { total: number; clients: Item[] }
type Overview = {
  compliance: { both: number | null; training: number | null; nutrition: number | null }
  touchpoints: { met: number; of: number }
  needs: { overdue: number; due_soon: number; no_plan: number; no_touchpoint: number }
}

describe('compliance on the Clients list', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const id: Record<string, string> = {}

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(gymId: string, key: string, name: string, coachUserId: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, '2026-11-01T00:00:00+05:30')", [gymId, userId])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
  }
  const workout = (key: string, day: string, status = 'planned') =>
    h.pglite.query("insert into coach.calendar_activities (gym_id, client_user_id, day, type, status) values ($1, $2, $3, 'workout', $4)", [head.gymId, id[key], day, status])
  const touch = (key: string, actor: string, at: string) =>
    h.pglite.query("insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at) values ($1, $2, 'calendar.workout.edit', 'client', $3, $4)", [head.gymId, actor, id[key], at])
  const list = async (token: string, query = '') => {
    const res = await h.get(`/v1/coach/clients${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<List>()
  }
  const names = (l: List) => l.clients.map((c) => c.name)
  const overview = async (token: string) => (await h.get('/v1/coach/clients/overview', token)).json<Overview>()

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    await addClient(head.gymId, 'aisha', 'Aisha Khan', neha.userId)
    await addClient(head.gymId, 'rohan', 'Rohan Das', neha.userId)
    await addClient(head.gymId, 'kabir', 'Kabir Shah', neha.userId)
    await addClient(head.gymId, 'meera', 'Meera Iyer', arjun.userId)
    await addClient(head.gymId, 'loner', 'Nikhil Jain', null)
    await addClient(head.gymId, 'old', 'Zoya Old', neha.userId)
    await addClient(otherHead.gymId, 'stranger', 'Zed Stranger', otherHead.userId)

    // Aisha: one workout left unmarked (overdue), one done, today's planned (due soon); no coach action this week
    await workout('aisha', '2026-11-24')
    await workout('aisha', '2026-11-25', 'done')
    await workout('aisha', '2026-11-27')
    // Rohan: three done, the next in five days; a coach acted this week; meals logged for 8 days
    for (const day of ['2026-11-24', '2026-11-25', '2026-11-26']) await workout('rohan', day, 'done')
    await workout('rohan', '2026-12-02')
    await touch('rohan', neha.userId, '2026-11-25T04:30:00Z')
    await h.pglite.query(
      "insert into app.meals (user_id, id, day, kcal, protein_g) select $1, gen_random_uuid(), d::date, 600, 30 from generate_series('2026-11-20'::date, '2026-11-27'::date, interval '1 day') d",
      [id.rohan],
    )
    // Kabir: training and touchpoints switched off
    await h.pglite.query('update coach.gym_clients set training_enabled = false, touchpoints_enabled = false where client_user_id = $1', [id.kabir])
    // Meera and Nikhil have no plan at all. Zoya has left.
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [id.old])
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [id.old])
  })
  afterAll(async () => h.close())

  it('gives each active client the summary of the summary endpoint, so the two never disagree', async () => {
    const l = await list(head.token, '?limit=50')
    expect(names(l)).toEqual(['Aisha Khan', 'Kabir Shah', 'Meera Iyer', 'Nikhil Jain', 'Rohan Das'])
    for (const item of l.clients) {
      const single = await h.get(`/v1/coach/clients/${item.userId}/summary`, head.token)
      expect(item.compliance, item.name ?? '').toEqual(single.json())
    }
    const aisha = only(l.clients.filter((c) => c.name === 'Aisha Khan'))
    expect(aisha.compliance).toMatchObject({ training: { d7: 50, d30: 50, d90: 50 }, due: { count: 1, oldestDay: '2026-11-24' }, nextDue: { type: 'workout', day: '2026-11-27' }, asOf: '2026-11-27' })
  })

  it('names the needs of each client, and none for a module that is switched off', async () => {
    const byName: Record<string, string[]> = Object.fromEntries((await list(head.token, '?limit=50')).clients.map((c) => [c.name ?? '', c.needs]))
    expect(byName).toEqual({
      'Aisha Khan': ['overdue', 'due_soon', 'no_touchpoint'],
      'Rohan Das': [],
      'Kabir Shah': [],
      'Meera Iyer': ['no_plan', 'no_touchpoint'],
      'Nikhil Jain': ['no_plan', 'no_touchpoint'],
    })
  })

  it('leaves an archived client unmeasured', async () => {
    const archived = only((await list(head.token, '?status=archived')).clients)
    expect(archived).toMatchObject({ name: 'Zoya Old', compliance: null, needs: [] })
  })

  it('filters by need over the whole gym, then pages the result', async () => {
    const overdue = await list(head.token, '?needs=overdue')
    expect(names(overdue)).toEqual(['Aisha Khan'])
    expect(overdue.total).toBe(1)
    expect(names(await list(head.token, '?needs=no_plan'))).toEqual(['Meera Iyer', 'Nikhil Jain'])
    // any of the chosen needs: the union, in name order, with the full total
    const union = await list(head.token, '?needs=overdue,no_plan&limit=2')
    expect(names(union)).toEqual(['Aisha Khan', 'Meera Iyer'])
    expect(union.total).toBe(3)
    expect(names(await list(head.token, '?needs=overdue,no_plan&limit=2&offset=2'))).toEqual(['Nikhil Jain'])
    expect((await list(head.token, '?needs=overdue,no_plan&offset=3')).clients).toEqual([])
    expect((await list(head.token, '?needs=no_touchpoint')).total).toBe(3)
  })

  it('combines the needs filter with the other filters and with the coach limit', async () => {
    expect(names(await list(head.token, `?needs=no_plan&coaches=${arjun.userId}`))).toEqual(['Meera Iyer'])
    expect(names(await list(head.token, '?needs=no_plan&q=nik'))).toEqual(['Nikhil Jain'])
    expect((await list(head.token, '?needs=overdue&q=nik')).total).toBe(0)
    // a coach is limited to their own clients, whatever the filter
    expect((await list(neha.token, '?needs=no_plan')).total).toBe(0)
    expect(names(await list(arjun.token, '?needs=no_plan'))).toEqual(['Meera Iyer'])
    expect(names(await list(neha.token, '?needs=overdue'))).toEqual(['Aisha Khan'])
    expect((await list(arjun.token, '?needs=overdue')).total).toBe(0)
    expect((await list(otherHead.token, '?needs=no_plan,overdue,no_touchpoint,due_soon')).total).toBe(1) // its own client, never this gym's
  })

  it('has no needs for an archived view, and refuses a need that does not exist', async () => {
    expect((await list(head.token, '?status=archived&needs=overdue')).total).toBe(0)
    expect((await h.get('/v1/coach/clients?needs=bogus', head.token)).statusCode).toBe(400)
    expect((await h.get('/v1/coach/clients?needs=overdue,bogus', head.token)).statusCode).toBe(400)
    expect((await list(head.token, '?needs=')).total).toBe(5) // empty means no filter
  })

  it('works out the overview of the tiles and of the NEEDS filter over every active client', async () => {
    // training d30: Aisha 50, Rohan 100 (the others have none) -> 75; nutrition d30: Rohan 8 of 27 days -> 30, the other four 0 -> 6;
    // both: (50 + 100 + 30 + 0 + 0 + 0 + 0) over 7 figures -> 26. Touchpoints: Kabir is off, so 4 clients, 1 met
    expect(await overview(head.token)).toEqual({
      compliance: { both: 26, training: 75, nutrition: 6 },
      touchpoints: { met: 1, of: 4 },
      needs: { overdue: 1, due_soon: 1, no_plan: 2, no_touchpoint: 3 },
    })
  })

  it('limits the overview to the coach\'s own clients, and never mixes gyms', async () => {
    expect(await overview(neha.token)).toEqual({
      // Aisha, Rohan and Kabir; the archived client is left out. Training (50 + 100) / 2; nutrition (0 + 30 + 0) / 3; both 180 / 5
      compliance: { both: 36, training: 75, nutrition: 10 },
      touchpoints: { met: 1, of: 2 },
      needs: { overdue: 1, due_soon: 1, no_plan: 0, no_touchpoint: 1 },
    })
    expect((await overview(arjun.token)).needs).toEqual({ overdue: 0, due_soon: 0, no_plan: 1, no_touchpoint: 1 })
    expect((await overview(otherHead.token)).needs.no_plan).toBe(1)
    expect((await h.get('/v1/coach/clients/overview')).statusCode).toBe(401)
  })

  it("averages each coach's clients' 30-day figures for the Coaches page (CQ-30, option 1), and gives each client's own", async () => {
    const res = await h.get('/v1/coach/coaches/overview', head.token)
    expect(res.statusCode).toBe(200)
    // Neha: training (50 + 100) / 2 = 75 (Kabir has none and is left out, not counted as 0); nutrition (0 + 30 + 0) / 3 = 10.
    // Arjun: Meera has no plan, so no training figure; nutrition 0. The archived client is not counted.
    // The gym figure is the Dashboard's, over every active client, the one with no coach included: both 26.
    expect(res.json()).toEqual({
      coaches: {
        [neha.userId]: { clients: 3, training: 75, nutrition: 10 },
        [arjun.userId]: { clients: 1, training: null, nutrition: 0 },
      },
      compliance: { both: 26, training: 75, nutrition: 6 },
    })
    expect(res.headers['cache-control']).toBe('private, no-store')
    const mine = await h.get(`/v1/coach/coaches/${neha.userId}/clients?limit=50`, head.token)
    const byName = Object.fromEntries(mine.json<{ clients: Array<{ name: string; training30: number | null; nutrition30: number | null }> }>().clients.map((c) => [c.name, [c.training30, c.nutrition30]]))
    expect(byName).toEqual({ 'Aisha Khan': [50, 0], 'Rohan Das': [100, 30], 'Kabir Shah': [null, 0] })
  })

  it('keeps the Coaches page numbers to the head coach and to the gym', async () => {
    expect((await h.get('/v1/coach/coaches/overview', neha.token)).statusCode).toBe(403)
    expect((await h.get('/v1/coach/coaches/overview')).statusCode).toBe(401)
    // the other gym sees only its own coach and its one client (no plan, no meals): none of Neha's or Arjun's numbers
    expect((await h.get('/v1/coach/coaches/overview', otherHead.token)).json()).toEqual({
      coaches: { [otherHead.userId]: { clients: 1, training: null, nutrition: 0 } },
      compliance: { both: 0, training: null, nutrition: 0 },
    })
  })

  it('has null for compliance when nobody has a figure, and never lets a browser keep it', async () => {
    const empty = await overview(otherHead.token)
    expect(empty.compliance.training).toBeNull()
    expect((await h.app.inject({ method: 'GET', url: '/v1/coach/clients/overview', headers: { authorization: `Bearer ${head.token}` } })).headers['cache-control']).toBe('private, no-store')
  })

  it('uses the same number of queries for a page of 1 as for a page of 9: the batch is not one query per client', async () => {
    for (let i = 0; i < 12; i++) {
      await addClient(head.gymId, `bulk${i}`, `Bulk ${String(i).padStart(2, '0')}`, neha.userId)
      await workout(`bulk${i}`, '2026-11-25', 'done')
    }
    const counted = async (query: string) => {
      let n = 0
      const original = h.pglite.query.bind(h.pglite)
      Object.assign(h.pglite, { query: (...args: Parameters<typeof original>) => { n += 1; return original(...args) } })
      const res = await h.get(`/v1/coach/clients${query}`, head.token)
      Object.assign(h.pglite, { query: original })
      expect(res.statusCode).toBe(200)
      return { n, clients: res.json<List>().clients.length }
    }
    const one = await counted('?limit=1')
    const nine = await counted('?limit=9')
    expect(one.clients).toBe(1)
    expect(nine.clients).toBe(9)
    expect(nine.n).toBe(one.n)
  })
})
