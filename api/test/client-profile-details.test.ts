import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHarness, type Harness } from './harness.ts'

// CW-ADR-045, CW-ADR-046 and CW-ADR-048 (Proposed): a coach reads and changes one client's profile details and daily
// targets, saved in the coach's own tables (coach.client_profiles, coach.client_targets). Synthetic data only.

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
    const res = await h.post('/v1/coach/clients', { firstName: 'Kabir', lastName: `Shah${"abcdefghij"[seq % 10]}`, email: `kabir${seq}@seed.fitsphere.test`, details }, coach.token)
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
        firstName: 'Kabir',
        lastName: (expect.stringMatching(/^Shah[a-j]$/) as string),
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

  describe('profile details (CW-ADR-048)', () => {
    it('saves the profile in the coach own table, with no client-repo function, and never writes the client app profile', async () => {
      const off = await createHarness({})
      try {
        const owner = await off.seedHeadCoach('off-head', 'off@example.test')
        const id = await off.seedUser('off-client', 'off-client@example.test')
        await off.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [id, 'Off Client'])
        await off.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [owner.gymId, id])
        await off.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [owner.gymId, owner.userId, id])
        const res = await off.patch(`/v1/coach/clients/${id}/details`, { profile: { heightCm: 170, firstName: 'Offa' }, targets: { steps: 9500 } }, owner.token)
        expect(res.statusCode).toBe(200)
        expect((await off.pglite.query<{ height_cm: number; first_name: string }>('select height_cm, first_name from coach.client_profiles where client_user_id = $1', [id])).rows[0]).toEqual({ height_cm: 170, first_name: 'Offa' })
        expect((await off.pglite.query<{ height_mm: number | null }>('select height_mm from app.profiles where user_id = $1', [id])).rows[0]?.height_mm).toBeNull()
        const read = await off.get(`/v1/coach/clients/${id}/details`, owner.token)
        expect(read.json<Details>().details.profile).toMatchObject({ firstName: 'Offa', heightCm: 170 })
      } finally {
        await off.close()
      }
    })

    it('shows the coach value first and the client own value for a detail the coach left empty', async () => {
      const mine = await addClient(neha, { profile: { heightCm: 171 } })
      await h.pglite.query("update app.profiles set sex = 'female', date_of_birth = '1991-05-05', height_mm = 1600 where user_id = $1", [mine])
      const { profile } = (await h.get(url(mine), neha.token)).json<Details>().details
      expect(profile).toMatchObject({ heightCm: 171, sex: 'female', dateOfBirth: '1991-05-05' })
    })

    it('changes the name and merges the rest, and a blank keeps what is saved', async () => {
      const id = await addClient(neha)
      expect((await h.patch(url(id), { profile: { firstName: 'Kabeer', lastName: "D'Souza-Rao" } }, neha.token)).statusCode).toBe(200)
      expect((await h.patch(url(id), { profile: { heightCm: 181, phone: '' } }, neha.token)).statusCode).toBe(200)
      const { profile } = (await h.get(url(id), neha.token)).json<Details>().details
      expect(profile).toMatchObject({ firstName: 'Kabeer', lastName: "D'Souza-Rao", heightCm: 181, phone: '+919123456789', sex: 'male' })
    })

    it('refuses what the client app would drop: a PIN starting with 0, a short line 1, digits in a name or a city, a name that is too long', async () => {
      const bad = (profile: object) => h.patch(url(client), { profile }, neha.token)
      const whole = { line1: '5 Lake Road', city: 'Kochi', state: 'Kerala', pinCode: '682001' }
      expect((await bad({ address: { ...whole, pinCode: '012345' } })).statusCode).toBe(400)
      expect((await bad({ address: { ...whole, line1: 'ab' } })).statusCode).toBe(400)
      expect((await bad({ address: { ...whole, city: 'K0chi' } })).statusCode).toBe(400)
      expect((await bad({ address: { ...whole, state: 'K' } })).statusCode).toBe(400)
      expect((await bad({ firstName: 'Kabir2' })).statusCode).toBe(400)
      expect((await bad({ firstName: 'A'.repeat(40), lastName: 'B'.repeat(40) })).statusCode).toBe(400)
      expect((await bad({ firstName: '<b>' })).statusCode).toBe(400)
    })

    it('raises the client plan version once when a detail changes, and not when the same details are saved again', async () => {
      const id = await addClient(neha)
      const v = async () => (await h.pglite.query<{ v: string }>('select coach.client_plan_version_v1($1) v', [id])).rows[0]?.v ?? ''
      const n = (t: string) => t.split(',').reduce((sum, part) => sum + Number(part.split(':')[1]), 0)
      const before = n(await v())
      await h.patch(url(id), { profile: { heightCm: 166 } }, neha.token)
      expect(n(await v()) - before).toBe(1)
      await h.patch(url(id), { profile: { heightCm: 166 } }, neha.token)
      expect(n(await v()) - before).toBe(1)
    })

    it('gives the client app the contract answer through coach.client_profile_v1, without the email', async () => {
      const id = await addClient(neha)
      const answer = (await h.pglite.query<{ a: Record<string, unknown> }>('select coach.client_profile_v1($1) a', [id])).rows[0]?.a
      expect(answer).toMatchObject({ coach: { name: null }, profile: { firstName: 'Kabir', dateOfBirth: '1990-01-02', sex: 'male', heightCm: 178, phone: '9123456789', goal: 'strength', address: { line1: '5 Lake Road', city: 'Kochi', state: 'Kerala', pinCode: '682001' } } })
      expect(JSON.stringify(answer)).not.toContain('@')
      expect((answer?.profile as Record<string, unknown>).address).not.toHaveProperty('line2')
      const none = (await h.pglite.query<{ a: unknown }>('select coach.client_profile_v1($1) a', ['00000000-0000-4000-8000-000000000000'])).rows[0]?.a
      expect(none).toEqual({ version: '0', coach: null, profile: null })
    })

    it('has a stub (coach-profile-contract-stub.sql) that runs alone and has the same keys as the real answer', async () => {
      const stub = new PGlite()
      try {
        await stub.exec(readFileSync(new URL('./coach-profile-contract-stub.sql', import.meta.url), 'utf8'))
        type Answer = { version: string; coach: object; profile: { address: object } & Record<string, unknown> }
        const sample = (await stub.query<{ a: Answer }>("select coach.client_profile_v1('6b6f0a3e-0000-4000-8000-000000000001') as a")).rows[0]?.a
        const id = await addClient(neha, { ...DETAILS, profile: { ...DETAILS.profile, address: { ...DETAILS.profile.address, line2: 'Near the lake' } } })
        await h.pglite.query("insert into coach.member_profiles (user_id, display_name) values ($1, 'Neha') on conflict (user_id) do update set display_name = 'Neha'", [neha.userId])
        const real = (await h.pglite.query<{ a: Answer }>('select coach.client_profile_v1($1) a', [id])).rows[0]?.a
        const keys = (o: object | undefined) => Object.keys(o ?? {}).sort()
        expect(keys(sample)).toEqual(keys(real))
        expect(keys(sample?.coach)).toEqual(keys(real?.coach))
        expect(keys(sample?.profile)).toEqual(keys(real?.profile))
        expect(keys(sample?.profile.address)).toEqual(keys(real?.profile.address))
        expect((await stub.query<{ v: string }>("select coach.client_plan_version_v1('6b6f0a3e-0000-4000-8000-000000000001') as v")).rows[0]?.v).toBe(sample?.version)
      } finally {
        await stub.close()
      }
    })
  })
})
