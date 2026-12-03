import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

type Added = { client: { userId: string } }
type ListedClient = { userId: string; name: string | null; status: string; coach: { userId: string } | null }

// Task D04.3, CW-ADR-033: adding a client makes them active at once, with no invitation. Synthetic data only.
const DETAILS = {
  goal: 'strength',
  referredBy: 'Friend',
  timeZone: 'Asia/Kolkata',
  profile: { dateOfBirth: '1990-01-02', sex: 'male', heightCm: 178, phone: '9123456789', address: { line1: '5 Lake Road', city: 'Kochi', state: 'Kerala', pinCode: '682001' } },
  targets: { calories: 2400, protein: 150, weeklyWorkouts: 5, bodyWeightKg: 80 },
}

describe('adding a client directly', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let seq = 0

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  const email = (name: string) => `${name}@seed.fitsphere.test`
  const add = (body: object = {}, token = head.token) => {
    seq += 1
    return h.post('/v1/coach/clients', { firstName: 'Kabir', lastName: `Shah${"abcdefghij"[seq % 10]}`, email: email(`kabir${seq}`), ...body }, token)
  }
  const added = async (body: object = {}, token = head.token) => {
    const res = await add(body, token)
    expect(res.statusCode).toBe(201)
    return res.json<Added>().client.userId
  }
  const row = async (sql: string, params: unknown[]) => only((await h.pglite.query<Record<string, unknown>>(sql, params)).rows)

  beforeAll(async () => {
    h = await createHarness({ allowSimulatedAccept: true, installDevSql: true })
    head = await h.seedHeadCoach('a-head', 'head@example.test')
    neha = await addCoach('a-neha', 'neha@example.test')
  })
  afterAll(async () => h.close())

  it('makes the client active at once, with the coach link, the services and the coaching details', async () => {
    const userId = await added({ services: { training: true, nutrition: false, checkins: true, touchpoints: false, autonomy: true }, details: DETAILS })
    expect(await row('select status, goal, referred_by, time_zone, training_enabled, nutrition_enabled, autonomy_enabled from coach.gym_clients where client_user_id = $1', [userId])).toEqual({
      status: 'active',
      goal: 'strength',
      referred_by: 'Friend',
      time_zone: 'Asia/Kolkata',
      training_enabled: true,
      nutrition_enabled: false,
      autonomy_enabled: true,
    })
    expect(await row('select coach_user_id, status, invitation_id from coach.client_links where client_user_id = $1', [userId])).toEqual({ coach_user_id: head.userId, status: 'active', invitation_id: null })
    // no invitation was made
    expect(await h.count("select count(*)::int n from coach.invitations where kind = 'client'")).toBe(0)

    const listed = (await h.get('/v1/coach/clients?status=active', head.token)).json<{ clients: ListedClient[] }>().clients
    expect(listed.find((c) => c.userId === userId)).toMatchObject({ status: 'active', coach: { userId: head.userId } })
  })

  it('puts the profile on the client own user and the starting targets in the coach table', async () => {
    const userId = await added({ details: DETAILS })
    // the profile the coach typed is the coach's own data (CW-ADR-048), saved per gym with the name; nothing else goes into the client app's profile
    expect(await row('select first_name, last_name, date_of_birth::text as dob, sex, height_cm, phone, address_line1, city, pin_code, goal from coach.client_profiles where client_user_id = $1', [userId])).toMatchObject({
      first_name: 'Kabir',
      dob: '1990-01-02',
      sex: 'male',
      height_cm: 178,
      phone: '9123456789',
      address_line1: '5 Lake Road',
      city: 'Kochi',
      pin_code: '682001',
      goal: 'strength',
    })
    expect(await row('select date_of_birth::text as dob, height_mm, phone from app.profiles where user_id = $1', [userId])).toEqual({ dob: null, height_mm: null, phone: null })
    // the starting targets are the coach's: saved in coach.client_targets, never written into the client app's own table (CW-ADR-046)
    expect((await h.pglite.query('select 1 from app.targets where user_id = $1', [userId])).rows).toHaveLength(0)
    const targets = Object.fromEntries((await h.pglite.query<{ kind: string; value: number }>('select kind, value from coach.client_targets where client_user_id = $1', [userId])).rows.map((r) => [r.kind, r.value]))
    expect(targets).toEqual({ calories: 2400, protein: 150, weekly_workouts: 5, body_weight: 80000 })
    // the coach tables hold no copy of the personal details
    expect(JSON.stringify((await h.pglite.query('select * from coach.gym_clients where client_user_id = $1', [userId])).rows)).not.toContain('Lake Road')
  })

  it('works with nothing but a name and an email, and lower-cases the email', async () => {
    const res = await h.post('/v1/coach/clients', { firstName: 'Zoya', lastName: 'Ali', email: 'ZOYA.ALI@seed.fitsphere.test' }, head.token)
    expect(res.statusCode).toBe(201)
    const userId = res.json<Added>().client.userId
    expect(await row('select goal, referred_by, time_zone from coach.gym_clients where client_user_id = $1', [userId])).toEqual({ goal: null, referred_by: null, time_zone: null })
    expect(await row('select email from app.users where id = $1', [userId])).toEqual({ email: 'zoya.ali@seed.fitsphere.test' })
  })

  it('lets a coach add for themselves only, and the head coach choose the coach', async () => {
    const own = await added({}, neha.token)
    expect(await row("select coach_user_id from coach.client_links where client_user_id = $1 and status = 'active'", [own])).toEqual({ coach_user_id: neha.userId })
    expect((await add({ coachUserId: head.userId }, neha.token)).statusCode).toBe(403)
    const chosen = await added({ coachUserId: neha.userId })
    expect(await row("select coach_user_id from coach.client_links where client_user_id = $1 and status = 'active'", [chosen])).toEqual({ coach_user_id: neha.userId })
    const stranger = await h.seedUser('a-stranger', 'stranger@example.test')
    const refused = await add({ coachUserId: stranger })
    expect(h.errorCode(refused)).toBe('INVALID_COACH')
  })

  it('refuses the same email twice inside one gym, even when two coaches add it at the same moment', async () => {
    const mail = email('twice')
    expect((await add({ email: mail })).statusCode).toBe(201)
    const again = await add({ email: mail.toUpperCase() })
    expect(again.statusCode).toBe(409)
    expect(h.errorCode(again)).toBe('ALREADY_CLIENT')

    const racing = email('racing')
    const results = await Promise.all([add({ email: racing }), add({ email: racing }, neha.token)])
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409])
    expect(await h.count('select count(*)::int n from coach.gym_clients c join app.users u on u.id = c.client_user_id where u.email = $1', [racing])).toBe(1)
  })

  it('lets the same email be a client in another gym, as the same person, without touching their profile', async () => {
    const mail = email('shared-person')
    const first = await added({ email: mail, details: DETAILS })
    const other = await h.seedHeadCoach('a-other', 'other@example.test', 'Other Gym')
    const res = await h.post('/v1/coach/clients', { firstName: 'Changed', lastName: 'Name', email: mail, details: { profile: { heightCm: 150 } } }, other.token)
    expect(res.statusCode).toBe(201)
    expect(res.json<Added>().client.userId).toBe(first)
    // each gym keeps its own coach's details for the same person; the client app's own profile is not touched
    expect(await row('select height_cm from coach.client_profiles where client_user_id = $1 and gym_id = $2', [first, other.gymId])).toEqual({ height_cm: 150 })
    expect(await row('select height_cm from coach.client_profiles where client_user_id = $1 and gym_id <> $2', [first, other.gymId])).toEqual({ height_cm: 178 })
    expect(await row('select height_mm from app.profiles where user_id = $1', [first])).toEqual({ height_mm: null })
    expect(await h.count('select count(*)::int n from coach.gym_clients where client_user_id = $1', [first])).toBe(2)
    // and each gym sees only its own client
    expect((await h.get('/v1/coach/clients?status=active', other.token)).json<{ clients: ListedClient[] }>().clients.map((c) => c.userId)).toEqual([first])
  })

  it('refuses an email that already has a pending invitation in the gym', async () => {
    const mail = email('invited-first')
    const invited = await h.post('/v1/coach/client-invitations', { firstName: 'Pia', lastName: 'Rao', email: mail }, head.token)
    expect(invited.statusCode).toBe(201)
    expect(h.errorCode(await add({ email: mail }))).toBe('ALREADY_INVITED')
  })

  it('takes any email address, not only the seed ones', async () => {
    const res = await add({ email: 'Real.Person@gmail.com' })
    expect(res.statusCode).toBe(201)
    expect(await row('select email from app.users where email = $1', ['real.person@gmail.com'])).toEqual({ email: 'real.person@gmail.com' })
  })

  it('refuses bad details and a missing sign-in, and creates nothing', async () => {
    const before = await h.count('select count(*)::int n from app.users')
    expect(h.errorCode(await add({ details: { profile: { phone: '12345' } } }))).toBe('VALIDATION_FAILED')
    expect(h.errorCode(await add({ details: { goal: 'bulk' } }))).toBe('VALIDATION_FAILED')
    expect(h.errorCode(await add({ firstName: '' }))).toBe('VALIDATION_FAILED')
    expect((await h.post('/v1/coach/clients', { firstName: 'A', lastName: 'B', email: email('nosignin') })).statusCode).toBe(401)
    expect(await h.count('select count(*)::int n from app.users')).toBe(before)
  })

  it('never sends the details back, and the audit log records only the kinds of detail', async () => {
    const res = await add({ details: DETAILS })
    expect(res.statusCode).toBe(201)
    for (const secret of ['9123456789', '1990-01-02', 'Lake Road', '682001']) expect(res.body).not.toContain(secret)
    const list = await h.get('/v1/coach/clients?status=active', head.token)
    for (const secret of ['9123456789', '1990-01-02', 'Lake Road', '682001']) expect(list.body).not.toContain(secret)
    const audit = JSON.stringify((await h.pglite.query("select after from coach.audit_log where action = 'client.add'")).rows)
    for (const secret of ['9123456789', '1990-01-02', 'Lake Road']) expect(audit).not.toContain(secret)
    expect(audit).toContain('"details"')
  })
})

describe('adding a client without the development stand-in', () => {
  it('answers "not switched on yet" and creates nothing when the setting is off (production today)', async () => {
    const h = await createHarness({ installDevSql: true })
    const head = await h.seedHeadCoach('p-head', 'head@example.test')
    const before = await h.count('select count(*)::int n from app.users')
    const res = await h.post('/v1/coach/clients', { firstName: 'A', lastName: 'B', email: 'a@seed.fitsphere.test' }, head.token)
    expect(res.statusCode).toBe(503)
    expect(h.errorCode(res)).toBe('ADD_CLIENT_UNAVAILABLE')
    expect(await h.count('select count(*)::int n from app.users')).toBe(before)
    await h.close()
  })

  it('answers the same when the setting is on but the stand-in was never installed', async () => {
    const h = await createHarness({ allowSimulatedAccept: true })
    const head = await h.seedHeadCoach('q-head', 'head@example.test')
    const res = await h.post('/v1/coach/clients', { firstName: 'A', lastName: 'B', email: 'a@seed.fitsphere.test' }, head.token)
    expect(h.errorCode(res)).toBe('ADD_CLIENT_UNAVAILABLE')
    expect(await h.count('select count(*)::int n from coach.gym_clients')).toBe(0)
    await h.close()
  })
})
