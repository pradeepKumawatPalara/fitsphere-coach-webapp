import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// CW-ADR-045 (Proposed): a coach reads and changes one client's profile details and daily targets. Synthetic data only.

const DETAILS = {
  goal: 'strength',
  profile: { dateOfBirth: '1990-01-02', sex: 'male', heightCm: 178, phone: '9123456789', address: { line1: '5 Lake Road', city: 'Kochi', state: 'Kerala', pinCode: '682001' } },
  targets: { calories: 2400, protein: 150, weeklyWorkouts: 5, bodyWeightKg: 80 },
}
type Details = { details: { email: string; profile: Record<string, unknown>; targets: Record<string, number | null>; currentWeightKg: number | null } }

describe('client profile details and targets', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let client: string // Neha's
  let seq = 0

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(coach: { userId: string; token: string }, details: object = DETAILS) {
    seq += 1
    const res = await h.post('/v1/coach/clients', { firstName: 'Kabir', lastName: `Shah${seq}`, email: `kabir${seq}@seed.fitsphere.test`, details }, coach.token)
    expect(res.statusCode).toBe(201)
    return res.json<{ client: { userId: string } }>().client.userId
  }
  const url = (id: string) => `/v1/coach/clients/${id}/details`
  const audit = (action: string) => h.pglite.query<{ after: unknown }>('select after from coach.audit_log where action = $1 order by id', [action]).then((r) => r.rows)

  beforeAll(async () => {
    h = await createHarness({ allowSimulatedAccept: true, installDevSql: true })
    head = await h.seedHeadCoach('p-head', 'head@example.test')
    neha = await addCoach('p-neha', 'neha@example.test')
    arjun = await addCoach('p-arjun', 'arjun@example.test')
    client = await addClient(neha)
  })
  afterAll(async () => h.close())

  describe('reading', () => {
    it('gives the details the coach typed when adding the client, in the units the screen uses', async () => {
      const res = await h.get(url(client), neha.token)
      expect(res.statusCode).toBe(200)
      const { details } = res.json<Details>()
      expect(details.email).toMatch(/^kabir\d+@seed\.fitsphere\.test$/)
      expect(details.profile).toEqual({
        dateOfBirth: '1990-01-02',
        sex: 'male',
        heightCm: 178,
        phone: '+919123456789',
        address: { line1: '5 Lake Road', line2: null, city: 'Kochi', state: 'Kerala', pinCode: '682001' },
      })
      expect(details.targets).toMatchObject({ calories: 2400, protein: 150, weeklyWorkouts: 5, bodyWeightKg: 80, carbs: null, water: null })
      expect(details.currentWeightKg).toBeNull()
    })

    it('shows the latest weigh-in, the coach\'s value of a target, and the client\'s own value for a kind the coach never set', async () => {
      await h.pglite.query("insert into app.weigh_ins (user_id, day, weight_grams) values ($1, '2026-11-01', 81250), ($1, '2026-11-20', 79500)", [client])
      // the client's own later value for calories does not hide the coach's; carbs was never set by the coach
      await h.pglite.query("insert into app.targets (user_id, kind, day, value) values ($1, 'calories', '2026-12-31', 2300), ($1, 'carbs', '2026-12-31', 250)", [client])
      const { details } = (await h.get(url(client), neha.token)).json<Details>()
      expect(details.currentWeightKg).toBe(79.5)
      expect(details.targets.calories).toBe(2400)
      expect(details.targets.carbs).toBe(250)
      await h.pglite.query("delete from app.targets where user_id = $1 and day = '2026-12-31'", [client])
    })

    it('lets the head coach read any client of the gym, and refuses another coach with the same 404', async () => {
      expect((await h.get(url(client), head.token)).statusCode).toBe(200)
      const other = await h.get(url(client), arjun.token)
      expect(other.statusCode).toBe(404)
      expect((await h.get(url('00000000-0000-4000-8000-000000000000'), neha.token)).statusCode).toBe(404)
      expect((await h.get(url('not-an-id'), neha.token)).statusCode).toBe(404)
      expect((await h.get(url(client))).statusCode).toBe(401)
    })

    it('writes an audit entry for each read and never keeps a value in it', async () => {
      const before = (await audit('client.details.read')).length
      await h.get(url(client), neha.token)
      const rows = await audit('client.details.read')
      expect(rows.length).toBe(before + 1)
      expect(JSON.stringify(rows)).not.toContain('9123456789')
    })
  })

  describe('changing', () => {
    it('changes only the fields given and records which kinds, not the values', async () => {
      const res = await h.patch(url(client), { profile: { phone: '9876543210', heightCm: 180 }, targets: { water: 3000, bodyWeightKg: 78.5 } }, neha.token)
      expect(res.statusCode).toBe(200)
      expect(res.json<{ saved: string[] }>().saved).toEqual(['profile', 'targets'])
      const { details } = (await h.get(url(client), neha.token)).json<Details>()
      expect(details.profile).toMatchObject({ phone: '+919876543210', heightCm: 180, sex: 'male', dateOfBirth: '1990-01-02' })
      expect(details.targets).toMatchObject({ water: 3000, bodyWeightKg: 78.5, calories: 2400 })
      const rows = await audit('client.details')
      expect(rows.at(-1)?.after).toEqual({ kinds: ['profile', 'targets'] })
      expect(JSON.stringify(rows)).not.toContain('9876543210')
    })

    it('sets a changed target again on the same day without a second row, and records the coach who set it (CW-ADR-046)', async () => {
      await h.patch(url(client), { targets: { calories: 2000 } }, neha.token)
      await h.patch(url(client), { targets: { calories: 2100 } }, neha.token)
      const rows = (await h.pglite.query<{ n: number; value: number; set_by_user_id: string }>("select count(*)::int as n, max(value) as value, max(set_by_user_id::text) as set_by_user_id from coach.client_targets where client_user_id = $1 and kind = 'calories' and day = (now() at time zone 'Asia/Kolkata')::date", [client])).rows
      expect(rows[0]).toEqual({ n: 1, value: 2100, set_by_user_id: neha.userId })
    })

    it('never writes the client app\'s own targets table: a coach\'s target is saved only in coach.client_targets', async () => {
      const before = (await h.pglite.query<{ n: number }>('select count(*)::int n from app.targets where user_id = $1', [client])).rows[0]?.n
      expect((await h.patch(url(client), { targets: { steps: 12000, bodyWeightKg: 77.25 } }, neha.token)).statusCode).toBe(200)
      expect((await h.pglite.query<{ n: number }>('select count(*)::int n from app.targets where user_id = $1', [client])).rows[0]?.n).toBe(before)
      const stored = (await h.pglite.query<{ kind: string; value: number }>("select kind, value from coach.client_targets where client_user_id = $1 and kind in ('steps', 'body_weight')", [client])).rows
      expect(Object.fromEntries(stored.map((r) => [r.kind, r.value]))).toEqual({ steps: 12000, body_weight: 77250 })
    })

    it('lists each target\'s history, newest first, with who set it', async () => {
      const { details } = (await h.get(url(client), neha.token)).json<Details & { details: { targetHistory: Array<{ kind: string; day: string; value: number; setAt: string; setBy: string }> } }>()
      const calories = details.targetHistory.filter((t) => t.kind === 'calories')
      expect(calories[0]).toMatchObject({ value: 2100 })
      expect(calories[0]?.setBy).not.toBe('client')
      expect(details.targetHistory.find((t) => t.kind === 'bodyWeightKg')?.value).toBe(77.25)
      expect(Date.parse(calories[0]?.setAt ?? '')).not.toBeNaN()
    })

    it('changes a whole address, and refuses a part of one', async () => {
      const ok = await h.patch(url(client), { profile: { address: { line1: '9 Hill Street', city: 'Pune', state: 'Maharashtra', pinCode: '411001' } } }, neha.token)
      expect(ok.statusCode).toBe(200)
      expect((await h.get(url(client), neha.token)).json<Details>().details.profile.address).toMatchObject({ city: 'Pune', pinCode: '411001' })
      expect((await h.patch(url(client), { profile: { address: { city: 'Delhi' } } }, neha.token)).statusCode).toBe(400)
    })

    it('refuses values outside the client app limits, unknown fields and an empty change', async () => {
      const bad = (payload: object) => h.patch(url(client), payload, neha.token)
      expect((await bad({ profile: { dateOfBirth: '2020-01-01' } })).statusCode).toBe(400) // under 18
      expect((await bad({ profile: { phone: '12345' } })).statusCode).toBe(400)
      expect((await bad({ profile: { heightCm: 20 } })).statusCode).toBe(400)
      expect((await bad({ targets: { weeklyWorkouts: 20 } })).statusCode).toBe(400)
      expect((await bad({ targets: { water: 100 } })).statusCode).toBe(400)
      expect((await bad({ profile: { name: 'New Name' } })).statusCode).toBe(400) // name and email are the client's own
      expect((await bad({ email: 'x@example.test' })).statusCode).toBe(400)
      expect((await bad({})).statusCode).toBe(400)
      expect((await bad({ profile: {} })).statusCode).toBe(400)
    })

    it('refuses a coach who does not have the client, and an archived client, with the same 404', async () => {
      expect((await h.patch(url(client), { targets: { steps: 9000 } }, arjun.token)).statusCode).toBe(404)
      const gone = await addClient(neha)
      expect((await h.post(`/v1/coach/clients/${gone}/archive`, {}, neha.token)).statusCode).toBeLessThan(300)
      expect((await h.patch(url(gone), { targets: { steps: 9000 } }, neha.token)).statusCode).toBe(404)
      expect((await h.get(url(gone), neha.token)).statusCode).toBe(404)
    })
  })

  describe('where the client repo function is not there', () => {
    it('saves targets without the stand-in, and answers 503 DETAILS_UNAVAILABLE for the profile part (production today)', async () => {
      const off = await createHarness({})
      try {
        const owner = await off.seedHeadCoach('off-head', 'off@example.test')
        const id = await off.seedUser('off-client', 'off-client@example.test')
        await off.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [id, 'Off Client'])
        await off.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [owner.gymId, id])
        await off.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [owner.gymId, owner.userId, id])
        const targets = await off.patch(`/v1/coach/clients/${id}/details`, { targets: { steps: 9000 } }, owner.token)
        expect(targets.statusCode).toBe(200)
        const res = await off.patch(`/v1/coach/clients/${id}/details`, { profile: { heightCm: 170 }, targets: { steps: 9500 } }, owner.token)
        expect(res.statusCode).toBe(503)
        expect(off.errorCode(res)).toBe('DETAILS_UNAVAILABLE')
        // nothing of the refused request was saved, not even its targets
        expect((await off.pglite.query<{ value: number }>("select value from coach.client_targets where client_user_id = $1 and kind = 'steps'", [id])).rows[0]?.value).toBe(9000)
        // reading still works: it needs only the view
        expect((await off.get(`/v1/coach/clients/${id}/details`, owner.token)).statusCode).toBe(200)
      } finally {
        await off.close()
      }
    })
  })
})
