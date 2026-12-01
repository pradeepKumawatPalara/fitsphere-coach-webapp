import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// Task D04.4: the sort of the Clients list. "Now" is Fri 27 Nov 2026, 10:30 in Kolkata. Synthetic data only.
const NOW = new Date('2026-11-27T05:00:00Z')

type Item = { userId: string; name: string | null; needs: string[] }
type List = { total: number; clients: Item[] }

describe('sorting the Clients list', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const id: Record<string, string> = {}

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(name: string, coachUserId: string, startedOn: string) {
    const userId = await h.seedUser(`cl-${name}`, `${name.toLowerCase()}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, $3)', [head.gymId, userId, `${startedOn}T00:00:00+05:30`])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachUserId, userId])
    id[name] = userId
  }
  const planned = (name: string, ...days: string[]) =>
    Promise.all(days.map((day) => h.pglite.query("insert into coach.calendar_activities (gym_id, client_user_id, day, type, status) values ($1, $2, $3, 'workout', 'planned')", [head.gymId, id[name], day])))
  const touched = (name: string) =>
    h.pglite.query("insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at) values ($1, $2, 'calendar.workout.edit', 'client', $3, '2026-11-25T04:30:00Z')", [head.gymId, neha.userId, id[name]])
  const list = async (token: string, query = '') => {
    const res = await h.get(`/v1/coach/clients${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<List>()
  }
  const names = (l: List) => l.clients.map((c) => c.name)

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    // started_on rises with the letter, so "newest first" is the reverse of the alphabet
    await addClient('Ava', neha.userId, '2026-11-02') // overdue since 10 Nov (two workouts), a plan, a touchpoint
    await planned('Ava', '2026-11-10', '2026-11-12', '2026-12-20')
    await touched('Ava')
    await addClient('Ben', neha.userId, '2026-11-03') // overdue since 20 Nov
    await planned('Ben', '2026-11-20', '2026-12-20')
    await touched('Ben')
    await addClient('Cara', neha.userId, '2026-11-04') // due tomorrow
    await planned('Cara', '2026-11-28')
    await touched('Cara')
    await addClient('Dev', neha.userId, '2026-11-05') // due today
    await planned('Dev', '2026-11-27')
    await touched('Dev')
    await addClient('Eli', neha.userId, '2026-11-06') // no plan, but touched
    await touched('Eli')
    await addClient('Fay', neha.userId, '2026-11-07') // a plan, but no touchpoint
    await planned('Fay', '2026-12-20')
    await addClient('Gus', neha.userId, '2026-11-08') // nothing to act on
    await planned('Gus', '2026-12-20')
    await touched('Gus')
    await addClient('Hal', arjun.userId, '2026-11-09') // no plan and no touchpoint, another coach's client
  })
  afterAll(async () => h.close())

  it('sorts by name unless told otherwise', async () => {
    expect(names(await list(head.token, '?limit=50'))).toEqual(['Ava', 'Ben', 'Cara', 'Dev', 'Eli', 'Fay', 'Gus', 'Hal'])
  })

  it('sorts newest first, by the day they joined', async () => {
    const l = await list(head.token, '?sort=newest&limit=50')
    expect(names(l)).toEqual(['Hal', 'Gus', 'Fay', 'Eli', 'Dev', 'Cara', 'Ben', 'Ava'])
    expect(l.total).toBe(8)
  })

  it('sorts most urgent first: overdue (oldest first), due soon (soonest first), no plan, no touchpoint, then the rest', async () => {
    const l = await list(head.token, '?sort=urgent&limit=50')
    // Ava (overdue since the 10th) before Ben (the 20th); Dev (today) before Cara (tomorrow); Eli and Hal tie on "no plan" and stay in name order
    expect(names(l)).toEqual(['Ava', 'Ben', 'Dev', 'Cara', 'Eli', 'Hal', 'Fay', 'Gus'])
    expect(l.total).toBe(8)
    const needs = Object.fromEntries(l.clients.map((c) => [c.name ?? '', c.needs]))
    expect(needs.Ava).toEqual(['overdue'])
    expect(needs.Dev).toEqual(['due_soon'])
    expect(needs.Hal).toEqual(['no_plan', 'no_touchpoint'])
    expect(needs.Gus).toEqual([])
  })

  it('pages the urgent order without gaps or repeats', async () => {
    const all = names(await list(head.token, '?sort=urgent&limit=50'))
    const pages = [await list(head.token, '?sort=urgent&limit=3'), await list(head.token, '?sort=urgent&limit=3&offset=3'), await list(head.token, '?sort=urgent&limit=3&offset=6')]
    expect(pages.map(names)).toEqual([all.slice(0, 3), all.slice(3, 6), all.slice(6, 9)])
    expect(pages.every((p) => p.total === 8)).toBe(true)
  })

  it('combines with the needs filter, which keeps the urgent order', async () => {
    expect(names(await list(head.token, '?sort=urgent&needs=no_plan,no_touchpoint&limit=50'))).toEqual(['Eli', 'Hal', 'Fay'])
    expect(names(await list(head.token, '?sort=newest&needs=no_plan,no_touchpoint&limit=50'))).toEqual(['Hal', 'Fay', 'Eli'])
  })

  it('keeps a coach to their own clients in every order', async () => {
    expect(names(await list(neha.token, '?sort=urgent&limit=50'))).toEqual(['Ava', 'Ben', 'Dev', 'Cara', 'Eli', 'Fay', 'Gus'])
    expect(names(await list(arjun.token, '?sort=urgent'))).toEqual(['Hal'])
    expect(names(await list(neha.token, '?sort=newest&limit=50'))).toEqual(['Gus', 'Fay', 'Eli', 'Dev', 'Cara', 'Ben', 'Ava'])
  })

  it('combines with search and the coach filter', async () => {
    expect(names(await list(head.token, `?sort=urgent&coaches=${arjun.userId}`))).toEqual(['Hal'])
    expect(names(await list(head.token, '?sort=urgent&q=e&limit=50'))).toEqual(['Ben', 'Dev', 'Eli']) // "e": Ben, Dev, Eli
  })

  it('does not measure an archived client: "most urgent" is the name order for them', async () => {
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = any($1::uuid[])", [[id.Ben, id.Ava]])
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = any($1::uuid[])", [[id.Ben, id.Ava]])
    expect(names(await list(head.token, '?status=archived&sort=urgent'))).toEqual(['Ava', 'Ben'])
    expect(names(await list(head.token, '?status=archived&sort=newest'))).toEqual(['Ben', 'Ava'])
    expect(names(await list(head.token, '?sort=urgent&limit=50'))).toEqual(['Dev', 'Cara', 'Eli', 'Hal', 'Fay', 'Gus']) // the two overdue clients have left
  })

  it('sorts invited clients by name, or newest invitation first', async () => {
    for (const [first, email] of [['Zed', 'zed@example.test'], ['Amy', 'amy@example.test']] as const) {
      expect((await h.post('/v1/coach/client-invitations', { firstName: first, lastName: 'Invited', email }, head.token)).statusCode).toBe(201)
      await h.pglite.query("update coach.invitations set sent_at = now() + (case when email like 'zed%' then interval '1 hour' else interval '0' end) where email = $1", [email])
    }
    expect(names(await list(head.token, '?status=invited')).map((n) => n?.split(' ')[0])).toEqual(['Amy', 'Zed'])
    expect(names(await list(head.token, '?status=invited&sort=newest')).map((n) => n?.split(' ')[0])).toEqual(['Zed', 'Amy'])
    expect(names(await list(head.token, '?status=invited&sort=urgent')).map((n) => n?.split(' ')[0])).toEqual(['Amy', 'Zed']) // nothing to measure: name order
  })

  it('refuses an order that does not exist', async () => {
    for (const q of ['?sort=oldest', '?sort=', '?sort=URGENT']) expect((await h.get(`/v1/coach/clients${q}`, head.token)).statusCode, q).toBe(400)
    expect((await h.get('/v1/coach/clients?sort=name', head.token)).statusCode).toBe(200)
  })
})
