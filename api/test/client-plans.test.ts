import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { planStatus } from '../src/routes/client-plans.ts'
import { createHarness, only, type Harness } from './harness.ts'

// D08.1 (CW-D-47, Proposed): the plans API, /v1/coach/clients/:clientId/plans. Synthetic data only.
// "Today" in the harness is Fri 27 Nov 2026 (the client's own day, Asia/Kolkata).

const NOW = new Date('2026-11-27T05:00:00Z')

type Plan = {
  id: string
  startDate: string
  endDate: string
  lengthValue: number
  lengthUnit: string
  days: number
  priorities: string[]
  dailyNotes: Record<string, string>
  status: string
}
type List = { today: string; timeZone: string; plans: Plan[] }

const FOUR_WEEKS = {
  startDate: '2026-11-23',
  lengthValue: 4,
  lengthUnit: 'weeks',
  priorities: ['Single-arm push', 'Slow tempo on squats'],
  dailyNotes: { mon: 'Tempo squats 3-1-1', wed: '  ', fri: 'Walk 8,000 steps' },
}

describe('planStatus', () => {
  const p = { start_date: '2026-11-23', end_date: '2026-12-20' }
  it('is current inside the plan, upcoming before it and completed after it', () => {
    expect(planStatus(p, '2026-11-22')).toBe('upcoming')
    expect(planStatus(p, '2026-11-23')).toBe('current')
    expect(planStatus(p, '2026-12-20')).toBe('current')
    expect(planStatus(p, '2026-12-21')).toBe('completed')
  })
})

describe('client plans', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const client: Record<string, string> = {}
  const base = (key: string) => `/v1/coach/clients/${client[key]}/plans`
  const count = async (sql: string, params: unknown[] = []) => Number(only((await h.pglite.query<{ n: string }>(sql, params)).rows).n)

  async function addClient(gymId: string, key: string, coachUserId: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, '2026-11-01T00:00:00+05:30')", [gymId, userId])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    client[key] = userId
  }
  async function create(key: string, body: object, token = neha.token) {
    const res = await h.post(base(key), body, token)
    expect(res.statusCode).toBe(201)
    return res.json<{ plan: Plan }>().plan
  }

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('p-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('p-other', 'other@example.test', 'Other Gym')
    for (const [key, email, who] of [['p-neha', 'neha@example.test', 'neha'], ['p-arjun', 'arjun@example.test', 'arjun']] as const) {
      const userId = await h.seedUser(key, email)
      await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
      const coach = { userId, token: await h.tokenFor(key) }
      if (who === 'neha') neha = coach
      else arjun = coach
    }
    await addClient(head.gymId, 'aisha', neha.userId)
    await addClient(head.gymId, 'rohan', arjun.userId)
    await addClient(head.gymId, 'meera', neha.userId)
    await addClient(otherHead.gymId, 'stranger', otherHead.userId)
  }, 120_000)
  afterAll(async () => {
    await h.close()
  })

  it('adds a plan, works the end day out from the length and keeps only the notes that have text', async () => {
    const plan = await create('aisha', FOUR_WEEKS)
    expect(plan).toMatchObject({
      startDate: '2026-11-23',
      endDate: '2026-12-20',
      lengthValue: 4,
      lengthUnit: 'weeks',
      days: 28,
      priorities: ['Single-arm push', 'Slow tempo on squats'],
      dailyNotes: { mon: 'Tempo squats 3-1-1', fri: 'Walk 8,000 steps' },
      status: 'current',
    })
    expect(plan.dailyNotes).not.toHaveProperty('wed')
    expect(await count("select count(*) as n from coach.audit_log where action = 'plan.create' and entity_id = $1", [client.aisha])).toBe(1)
  })

  it('lists the plans newest first with their status in the client\'s own today', async () => {
    await create('rohan', { startDate: '2026-10-05', lengthValue: 14, lengthUnit: 'days' }, head.token)
    await create('rohan', { startDate: '2026-12-07', lengthValue: 1, lengthUnit: 'weeks', priorities: ['Deload'] }, head.token)
    await create('rohan', { startDate: '2026-11-20', lengthValue: 10, lengthUnit: 'days' }, head.token)
    const res = await h.get(base('rohan'), head.token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    const list = res.json<List>()
    expect(list.today).toBe('2026-11-27')
    expect(list.timeZone).toBe('Asia/Kolkata')
    expect(list.plans.map((p) => [p.startDate, p.endDate, p.status])).toEqual([
      ['2026-12-07', '2026-12-13', 'upcoming'],
      ['2026-11-20', '2026-11-29', 'current'],
      ['2026-10-05', '2026-10-18', 'completed'],
    ])
  })

  it('refuses a plan that overlaps another one, on add and on change, and says so', async () => {
    // aisha's first plan runs 23 Nov to 20 Dec; this one follows it (21 Dec to 3 Jan)
    const res = await h.post(base('aisha'), { startDate: '2026-12-21', lengthValue: 2, lengthUnit: 'weeks' }, neha.token)
    expect(res.statusCode).toBe(201)
    const clash = await h.post(base('aisha'), { startDate: '2026-12-20', lengthValue: 3, lengthUnit: 'days' }, neha.token)
    expect(clash.statusCode).toBe(409)
    expect(clash.json()).toEqual({ error: { code: 'PLAN_OVERLAP', message: 'These dates overlap another plan.' } })
    // a plan that is changed so that it runs into its neighbour
    const second = res.json<{ plan: Plan }>().plan
    const patch = await h.patch(`${base('aisha')}/${second.id}`, { startDate: '2026-12-10' }, neha.token)
    expect(patch.statusCode).toBe(409)
    expect(await count('select count(*) as n from coach.client_plans where client_user_id = $1', [client.aisha])).toBe(2)
    // (the third, on 4 Jan, is added just below)
    // the day after the last one is free
    expect((await h.post(base('aisha'), { startDate: '2027-01-04', lengthValue: 1, lengthUnit: 'days' }, neha.token)).statusCode).toBe(201)
  })

  it('changes a plan: the length, the dates, the priorities and the daily notes, each on their own', async () => {
    const plan = await create('meera', { startDate: '2026-11-30', lengthValue: 2, lengthUnit: 'weeks', priorities: ['A'], dailyNotes: { tue: 'x' } })
    const longer = await h.patch(`${base('meera')}/${plan.id}`, { lengthValue: 3 }, neha.token)
    expect(longer.statusCode).toBe(200)
    expect(longer.json<{ plan: Plan }>().plan).toMatchObject({ startDate: '2026-11-30', endDate: '2026-12-20', days: 21, priorities: ['A'], dailyNotes: { tue: 'x' } })
    const days = await h.patch(`${base('meera')}/${plan.id}`, { lengthValue: 10, lengthUnit: 'days', priorities: ['B', 'C'] }, neha.token)
    expect(days.json<{ plan: Plan }>().plan).toMatchObject({ endDate: '2026-12-09', lengthUnit: 'days', priorities: ['B', 'C'], dailyNotes: { tue: 'x' } })
    const notes = await h.patch(`${base('meera')}/${plan.id}`, { dailyNotes: { thu: 'Mobility' } }, neha.token)
    expect(notes.json<{ plan: Plan }>().plan.dailyNotes).toEqual({ thu: 'Mobility' })
    const moved = await h.patch(`${base('meera')}/${plan.id}`, { startDate: '2026-12-07' }, neha.token)
    expect(moved.json<{ plan: Plan }>().plan).toMatchObject({ startDate: '2026-12-07', endDate: '2026-12-16' })
    expect(await count("select count(*) as n from coach.audit_log where action = 'plan.update' and entity_id = $1", [client.meera])).toBe(4)
  })

  it('deletes a plan', async () => {
    const plan = await create('meera', { startDate: '2027-02-01', lengthValue: 1, lengthUnit: 'weeks' })
    expect((await h.del(`${base('meera')}/${plan.id}`, neha.token)).statusCode).toBe(204)
    expect((await h.del(`${base('meera')}/${plan.id}`, neha.token)).statusCode).toBe(404)
    expect(await count('select count(*) as n from coach.client_plans where id = $1', [plan.id])).toBe(0)
  })

  it('checks the details: the length limit, the shape and unknown fields', async () => {
    const bad = (body: object) => h.post(base('rohan'), body, head.token)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 366, lengthUnit: 'days' })).statusCode).toBe(400)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 53, lengthUnit: 'weeks' })).statusCode).toBe(400)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 0, lengthUnit: 'days' })).statusCode).toBe(400)
    expect((await bad({ startDate: 'tomorrow', lengthValue: 1, lengthUnit: 'days' })).statusCode).toBe(400)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 1, lengthUnit: 'months' })).statusCode).toBe(400)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 1, lengthUnit: 'days', priorities: [''] })).statusCode).toBe(400)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 1, lengthUnit: 'days', dailyNotes: { someday: 'x' } })).statusCode).toBe(400)
    expect((await bad({ startDate: '2027-03-01', lengthValue: 1, lengthUnit: 'days', endDate: '2027-03-09' })).statusCode).toBe(400)
    const any = (await h.get(base('rohan'), head.token)).json<List>().plans[0] as Plan
    expect((await h.patch(`${base('rohan')}/${any.id}`, {}, head.token)).statusCode).toBe(400)
    // 52 weeks is the longest in weeks (364 days)
    expect((await bad({ startDate: '2028-01-03', lengthValue: 52, lengthUnit: 'weeks' })).statusCode).toBe(201)
  })

  it('gives the head coach any client of the gym, a coach only their own, and others the same 404', async () => {
    expect((await h.get(base('rohan'), head.token)).statusCode).toBe(200)
    expect((await h.get(base('rohan'), neha.token)).statusCode).toBe(404) // arjun's client
    expect((await h.post(base('rohan'), { startDate: '2029-01-01', lengthValue: 1, lengthUnit: 'days' }, neha.token)).statusCode).toBe(404)
    const planOfRohan = (await h.get(base('rohan'), head.token)).json<List>().plans[0] as Plan
    expect((await h.patch(`${base('rohan')}/${planOfRohan.id}`, { priorities: ['x'] }, neha.token)).statusCode).toBe(404)
    expect((await h.del(`${base('rohan')}/${planOfRohan.id}`, neha.token)).statusCode).toBe(404)
    // another gym's client, a plan of another client and a wrong id
    expect((await h.get(base('stranger'), head.token)).statusCode).toBe(404)
    const planOfAisha = (await h.get(base('aisha'), head.token)).json<List>().plans[0] as Plan
    expect((await h.patch(`${base('rohan')}/${planOfAisha.id}`, { priorities: ['x'] }, head.token)).statusCode).toBe(404)
    expect((await h.get('/v1/coach/clients/not-an-id/plans', head.token)).statusCode).toBe(404)
    expect((await h.del(`${base('rohan')}/not-an-id`, head.token)).statusCode).toBe(404)
  })

  it('keeps an archived client\'s plans read-only', async () => {
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [client.meera])
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [client.meera])
    expect((await h.get(base('meera'), head.token)).statusCode).toBe(200)
    const created = await h.post(base('meera'), { startDate: '2027-06-01', lengthValue: 1, lengthUnit: 'days' }, head.token)
    expect(created.statusCode).toBe(409)
    expect(created.json<{ error: { code: string } }>().error.code).toBe('CLIENT_ARCHIVED')
    const any = (await h.get(base('meera'), head.token)).json<List>().plans[0] as Plan
    expect((await h.patch(`${base('meera')}/${any.id}`, { priorities: ['x'] }, head.token)).statusCode).toBe(409)
    expect((await h.del(`${base('meera')}/${any.id}`, head.token)).statusCode).toBe(409)
  })
})
