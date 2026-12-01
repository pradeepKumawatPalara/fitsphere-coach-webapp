import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

type Services = { training: boolean; nutrition: boolean; checkins: boolean; touchpoints: boolean; autonomy: boolean }
const DEFAULTS: Services = { training: true, nutrition: true, checkins: true, touchpoints: true, autonomy: false }

// Task D04.3, slice 4e (AC-CIV-14). Synthetic data only.
describe('a client\'s coaching services', () => {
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
  async function addClient(gymId: string, key: string, coachUserId: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gymId, userId])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
  }
  const url = (key: string) => `/v1/coach/clients/${id[key]}/services`
  const read = async (key: string, token: string) => (await h.get(url(key), token)).json<{ services: Services }>().services
  const change = (key: string, body: object, token: string) => h.patch(url(key), body, token)
  const audit = () => h.pglite.query<{ actor_user_id: string; entity_id: string; before: Services; after: Services }>("select actor_user_id, entity_id, before, after from coach.audit_log where action = 'client.services' order by id")

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    await addClient(head.gymId, 'aisha', neha.userId)
    await addClient(head.gymId, 'rohan', arjun.userId)
    await addClient(head.gymId, 'loner', null)
    await addClient(otherHead.gymId, 'stranger', otherHead.userId)
  })
  afterAll(async () => h.close())

  it('reads the five switches, for the assigned coach and for the head coach', async () => {
    expect(await read('aisha', neha.token)).toEqual(DEFAULTS)
    expect(await read('aisha', head.token)).toEqual(DEFAULTS)
    expect(await read('loner', head.token)).toEqual(DEFAULTS)
  })

  it('changes only the switches that are sent, and says what they are now', async () => {
    const res = await change('aisha', { nutrition: false, autonomy: true }, neha.token)
    expect(res.statusCode).toBe(200)
    const expected = { training: true, nutrition: false, checkins: true, touchpoints: true, autonomy: true }
    expect(res.json<{ services: Services }>().services).toEqual(expected)
    expect(await read('aisha', head.token)).toEqual(expected)
    expect(only((await h.pglite.query<Record<string, boolean>>('select training_enabled, nutrition_enabled, autonomy_enabled from coach.gym_clients where client_user_id = $1', [id.aisha])).rows)).toEqual({
      training_enabled: true,
      nutrition_enabled: false,
      autonomy_enabled: true,
    })
  })

  it('writes one audit row with before and after, and none when nothing changed (AC-CIV-14)', async () => {
    const rows = (await audit()).rows
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ actor_user_id: neha.userId, entity_id: id.aisha, before: DEFAULTS, after: { training: true, nutrition: false, checkins: true, touchpoints: true, autonomy: true } })

    expect((await change('aisha', { nutrition: false }, neha.token)).statusCode).toBe(200)
    expect((await audit()).rows).toHaveLength(1)
    expect((await change('aisha', { nutrition: true }, head.token)).statusCode).toBe(200)
    const after = (await audit()).rows
    expect(after).toHaveLength(2)
    expect(after[1]?.actor_user_id).toBe(head.userId)
  })

  it('lets the head coach change any client of the gym', async () => {
    expect((await change('rohan', { training: false }, head.token)).json<{ services: Services }>().services.training).toBe(false)
    expect((await change('loner', { checkins: false }, head.token)).statusCode).toBe(200)
  })

  it('does not let a coach see or change a client who is not theirs, another gym\'s client or an unassigned one', async () => {
    const before = await read('rohan', head.token)
    expect((await h.get(url('rohan'), neha.token)).statusCode).toBe(404)
    expect((await change('rohan', { training: true }, neha.token)).statusCode).toBe(404)
    expect((await h.get(url('loner'), neha.token)).statusCode).toBe(404)
    expect((await h.get(url('aisha'), otherHead.token)).statusCode).toBe(404)
    expect((await change('aisha', { training: false }, otherHead.token)).statusCode).toBe(404)
    expect((await h.get(url('stranger'), head.token)).statusCode).toBe(404)
    expect(await read('rohan', head.token)).toEqual(before)
  })

  it('answers 404 for an unknown or malformed id, an archived client, and an invitation id', async () => {
    expect((await h.get('/v1/coach/clients/not-an-id/services', head.token)).statusCode).toBe(404)
    expect((await h.get('/v1/coach/clients/6b6f0a3e-0000-4000-8000-000000000001/services', head.token)).statusCode).toBe(404)
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [id.loner])
    expect((await h.get(url('loner'), head.token)).statusCode).toBe(404)
    expect((await change('loner', { training: false }, head.token)).statusCode).toBe(404)
  })

  it('refuses bad input and a missing sign-in', async () => {
    const bad: object[] = [{}, { training: 'yes' }, { surprise: true }, { training: null }, { training: false, extra: 1 }]
    for (const body of bad) expect((await change('aisha', body, neha.token)).statusCode, JSON.stringify(body)).toBe(400)
    expect((await h.get(url('aisha'))).statusCode).toBe(401)
    expect((await h.patch(url('aisha'), { training: false })).statusCode).toBe(401)
    expect((await h.get('/v1/coach/clients/counts', neha.token)).statusCode).toBe(200)
  })
})
