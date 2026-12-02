import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { foodsOf } from '../src/routes/dashboard-feed.ts'
import { createHarness, type Harness } from './harness.ts'

// Task D09.3 slice S3 (meals): the Dashboard's Live feed (spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md
// 5.3 and 7.2, AC-DSH-13 and 15 to 18). "Now" is Wed 2 Dec 2026, 10:30 in Kolkata. Synthetic data only.
const NOW = new Date('2026-12-02T05:00:00Z')
const FEED = '/v1/coach/dashboard/feed'

type Item = {
  id: string
  kind: 'meal'
  at: string
  client: { userId: string; name: string | null }
  day: string
  mealType: string | null
  foods: Array<{ name: string; grams: number | null }>
  kcal: number | null
  proteinG: number | null
  dayTotals: { kcal: number; proteinG: number; kcalTarget: number | null; proteinTarget: number | null } | null
}
type Page = { items: Item[]; nextCursor: string | null }
type Person = { userId: string; token: string }

describe('Dashboard live feed (meals)', () => {
  let h: Harness
  let head: Person & { gymId: string }
  let otherHead: Person & { gymId: string }
  let neha: Person
  let arjun: Person
  const id: Record<string, string> = {}

  async function addCoach(subject: string, email: string): Promise<Person> {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(gymId: string, key: string, name: string, coachUserId: string) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gymId, userId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
  }
  const meal = (key: string, day: string, mealType: string, at: string, kcal: number, protein: number, items: unknown = [{ name: 'Dal rice', grams: 250 }]) =>
    h.pglite.query(
      'insert into app.meals (user_id, id, day, meal_type, items, kcal, protein_g, recorded_at) values ($1, gen_random_uuid(), $2, $3, $4::jsonb, $5, $6, $7)',
      [id[key], day, mealType, JSON.stringify(items), kcal, protein, at],
    )
  const feed = async (token: string, query = '') => {
    const res = await h.get(`${FEED}${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<Page>()
  }
  const who = (p: Page) => p.items.map((i) => `${i.client.name}:${i.mealType}`)

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('f-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('f-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('f-neha', 'neha@example.test')
    arjun = await addCoach('f-arjun', 'arjun@example.test')
    await addClient(head.gymId, 'meera', 'Meera Iyer', neha.userId)
    await addClient(head.gymId, 'rohan', 'Rohan Sharma', arjun.userId)
    await addClient(head.gymId, 'sana', 'Sana Ali', neha.userId)
    await addClient(otherHead.gymId, 'zoya', 'Zoya Other', otherHead.userId)

    await h.pglite.query("insert into app.targets (user_id, kind, day, value) values ($1, 'calories', '2026-11-01', 1600), ($1, 'protein', '2026-11-01', 110)", [id.meera])
    await meal('meera', '2026-12-02', 'breakfast', '2026-12-02T03:00:00Z', 480, 24)
    await meal('meera', '2026-12-02', 'lunch', '2026-12-02T04:30:00Z', 640, 38, [{ name: 'Paneer tikka bowl', grams: 300 }, { name: 'Roti' }, 'not an item'])
    await meal('rohan', '2026-12-01', 'dinner', '2026-12-01T14:30:00Z', 560, 34)
    await meal('rohan', '2026-11-24', 'dinner', '2026-11-24T14:30:00Z', 560, 34) // 8 days ago: outside the feed
    await meal('zoya', '2026-12-02', 'lunch', '2026-12-02T04:00:00Z', 500, 30) // another gym
    await meal('sana', '2026-12-02', 'snack', '2026-12-02T02:00:00Z', 200, 8)
    await h.pglite.query('update coach.gym_clients set nutrition_enabled = false where client_user_id = $1', [id.sana]) // nutrition off
  })
  afterAll(async () => {
    await h.close()
  })

  it('lists the last 7 days of logged meals, newest first, with food, macros and the day against targets (AC-DSH-13, 14)', async () => {
    const p = await feed(head.token)
    expect(who(p)).toEqual(['Meera Iyer:lunch', 'Meera Iyer:breakfast', 'Rohan Sharma:dinner'])
    expect(p.nextCursor).toBeNull()
    const lunch = p.items[0]
    expect(lunch).toMatchObject({
      kind: 'meal',
      at: '2026-12-02T04:30:00.000Z',
      client: { userId: id.meera, name: 'Meera Iyer' },
      day: '2026-12-02',
      kcal: 640,
      proteinG: 38,
      foods: [
        { name: 'Paneer tikka bowl', grams: 300 },
        { name: 'Roti', grams: null },
      ],
      dayTotals: { kcal: 1120, proteinG: 62, kcalTarget: 1600, proteinTarget: 110 },
    })
    // no targets set: the totals come without them
    expect(p.items[2]?.dayTotals).toEqual({ kcal: 560, proteinG: 34, kcalTarget: null, proteinTarget: null })
  })

  it("shows a coach only their own clients, the head coach the coach chosen under Showing, and never another gym's (AC-DSH-17)", async () => {
    expect(who(await feed(neha.token))).toEqual(['Meera Iyer:lunch', 'Meera Iyer:breakfast'])
    expect(who(await feed(arjun.token))).toEqual(['Rohan Sharma:dinner'])
    expect(who(await feed(head.token, `?coaches=${arjun.userId}`))).toEqual(['Rohan Sharma:dinner'])
    // a coach naming another coach gets nobody, as on the Clients list
    expect(who(await feed(neha.token, `?coaches=${arjun.userId}`))).toEqual([])
    expect(who(await feed(otherHead.token))).toEqual(['Zoya Other:lunch'])
  })

  it('narrows by the header search, and an empty result is an empty list (AC-DSH-15)', async () => {
    expect(who(await feed(head.token, '?q=rohan'))).toEqual(['Rohan Sharma:dinner'])
    expect((await feed(head.token, '?q=nobody')).items).toEqual([])
  })

  it('leaves out clients with nutrition switched off (AC-DSH-18)', async () => {
    expect(who(await feed(neha.token)).some((w) => w.startsWith('Sana'))).toBe(false)
  })

  it('pages with a cursor, without repeating or skipping when a new meal arrives between pages (AC-DSH-16)', async () => {
    const first = await feed(head.token, '?limit=2')
    expect(who(first)).toEqual(['Meera Iyer:lunch', 'Meera Iyer:breakfast'])
    expect(first.nextCursor).not.toBeNull()
    await meal('rohan', '2026-12-02', 'snack', '2026-12-02T04:50:00Z', 150, 5) // newer than everything
    const second = await feed(head.token, `?limit=2&cursor=${first.nextCursor ?? ''}`)
    expect(who(second)).toEqual(['Rohan Sharma:dinner'])
    expect(second.nextCursor).toBeNull()
    expect(who(await feed(head.token))[0]).toBe('Rohan Sharma:snack')
  })

  it('refuses a broken cursor, a bad coach id and a limit out of range', async () => {
    for (const q of ['?cursor=not-a-cursor', '?coaches=abc', '?limit=0', '?limit=51']) {
      expect((await h.get(`${FEED}${q}`, head.token)).statusCode, q).toBe(400)
    }
  })

  it('is never cached', async () => {
    expect((await h.get(FEED, head.token)).headers['cache-control']).toBe('private, no-store')
  })

  it('reads food items however the client app shaped them', () => {
    expect(foodsOf(null)).toEqual([])
    expect(foodsOf({ name: 'x' })).toEqual([])
    expect(foodsOf([{ name: '  Poha ' }, { grams: 10 }, { name: 'Tea', grams: Number.NaN }])).toEqual([
      { name: 'Poha', grams: null },
      { name: 'Tea', grams: null },
    ])
    expect(foodsOf(Array.from({ length: 12 }, (_, i) => ({ name: `f${i}` })))).toHaveLength(10)
  })
})
