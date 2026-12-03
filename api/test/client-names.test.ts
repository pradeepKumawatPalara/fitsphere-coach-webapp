import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// Migration 0027: a client's name for the coach screens falls back to the name the coach typed, then to the email,
// so a client who has not signed up in the FitSphere app is not "Unnamed client".

type Item = { userId: string; name: string | null }

describe('client names', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  const id: Record<string, string> = {}

  async function addClient(key: string, profileName: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    if (profileName !== null)
      await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, profileName])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, userId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [
      head.gymId,
      head.userId,
      userId,
    ])
    id[key] = userId
  }
  async function names() {
    const res = await h.get('/v1/coach/clients?limit=50&sort=name', head.token)
    expect(res.statusCode).toBe(200)
    return new Map(res.json<{ clients: Item[] }>().clients.map((c) => [c.userId, c.name]))
  }

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('n-head', 'head@example.test')
    await addClient('n-own', 'Aisha Khan') // has a profile of their own
    await addClient('n-typed', null) // no profile; the coach typed a name
    await addClient('n-typed-both', 'Own Name') // a profile and a typed name: the client's own wins
    await addClient('n-blank', '   ') // a profile whose name is only spaces
    await addClient('n-none', null) // nothing at all
    for (const [key, first, last] of [
      ['n-typed', 'Aashish', 'Agarwal'],
      ['n-typed-both', 'Typed', 'Name'],
    ] as const)
      await h.pglite.query(
        'insert into coach.client_profiles (gym_id, client_user_id, first_name, last_name) values ($1, $2, $3, $4)',
        [head.gymId, id[key], first, last],
      )
  }, 120_000)
  afterAll(async () => h.close())

  it("uses the client's own profile name first", async () => {
    const n = await names()
    expect(n.get(id['n-own'] as string)).toBe('Aisha Khan')
    expect(n.get(id['n-typed-both'] as string)).toBe('Own Name')
  })

  it('then the first and last name the coach typed', async () => {
    expect((await names()).get(id['n-typed'] as string)).toBe('Aashish Agarwal')
  })

  it('then the email, also when the profile name is only spaces', async () => {
    const n = await names()
    expect(n.get(id['n-none'] as string)).toBe('n-none@example.test')
    expect(n.get(id['n-blank'] as string)).toBe('n-blank@example.test')
  })

  it('lets a search find a client by the name that is shown, email included', async () => {
    const byEmail = await h.get('/v1/coach/clients?q=n-none@example', head.token)
    expect(byEmail.json<{ clients: Item[] }>().clients.map((c) => c.userId)).toEqual([id['n-none']])
    const byTyped = await h.get('/v1/coach/clients?q=agarwal', head.token)
    expect(byTyped.json<{ clients: Item[] }>().clients.map((c) => c.userId)).toEqual([id['n-typed']])
  })

  it('only shows the clients of the gym of the request', async () => {
    const other = await h.seedHeadCoach('n-other', 'other@example.test', 'Other Gym')
    const outsider = await h.seedUser('n-outsider', 'outsider@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [other.gymId, outsider])
    expect((await names()).has(outsider)).toBe(false)
  })
})
