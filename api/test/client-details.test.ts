import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

type Created = { invitation: { id: string } }

// Task D04.3, CW-ADR-032: details a coach can fill when adding a client. Synthetic data only.
const FULL = {
  goal: 'fat_loss',
  referredBy: 'Instagram',
  timeZone: 'Asia/Kolkata',
  profile: {
    dateOfBirth: '1992-04-18',
    sex: 'female',
    heightCm: 165,
    phone: '9876543210',
    address: { line1: '12 Park Street', line2: 'Near the clock tower', city: 'Pune', state: 'Maharashtra', pinCode: '411001' },
  },
  targets: { calories: 1800, protein: 110, carbs: 200, fat: 60, fibre: 25, steps: 9000, weeklyWorkouts: 4, water: 3000, bodyWeightKg: 62.5 },
}

describe('client details on an invitation', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let seq = 0

  const create = (details?: unknown, token = head.token) => {
    seq += 1
    return h.post('/v1/coach/client-invitations', { firstName: 'Anika', lastName: `Rao${"abcdefghij"[seq % 10]}`, email: `anika${seq}@example.test`, ...(details === undefined ? {} : { details }) }, token)
  }
  const created = async (details?: unknown) => {
    const res = await create(details)
    expect(res.statusCode).toBe(201)
    return res.json<Created>().invitation.id
  }
  const stored = async (id: string) => only((await h.pglite.query<{ details: Record<string, unknown> }>('select details from coach.invitations where id = $1', [id])).rows).details

  beforeAll(async () => {
    h = await createHarness({ allowSimulatedAccept: true, installDevSql: true, clientInviteUrl: 'https://app.example.test/join' })
    head = await h.seedHeadCoach('d-head', 'head@example.test')
  })
  afterAll(async () => h.close())

  it('works with no details at all', async () => {
    const id = await created()
    // the name typed on the form is all that is kept when nothing else was given (CW-ADR-048)
    expect(await stored(id)).toEqual({ profile: { firstName: 'Anika', lastName: (expect.stringMatching(/^Rao[a-j]$/) as string) } })
    const blank = await created({ goal: '', referredBy: ' ', profile: { phone: '', address: {} }, targets: {} })
    expect(await stored(blank)).toEqual({ profile: { firstName: 'Anika', lastName: (expect.stringMatching(/^Rao[a-j]$/) as string) } })
  })

  it('keeps every detail that was given, and saves the phone the way the client app does', async () => {
    const id = await created(FULL)
    const name = { firstName: 'Anika', lastName: (expect.stringMatching(/^Rao[a-j]$/) as string) }
    expect(await stored(id)).toEqual({ ...FULL, profile: { ...FULL.profile, ...name, phone: '+919876543210' } })
    const partial = await created({ profile: { heightCm: 180 }, targets: { steps: 8000 } })
    expect(await stored(partial)).toEqual({ profile: { ...name, heightCm: 180 }, targets: { steps: 8000 } })
  })

  it.each([
    ['an unknown goal', { goal: 'bulk' }],
    ['a time zone that does not exist', { timeZone: 'Mars/Olympus' }],
    ['a birth date in the future', { profile: { dateOfBirth: '2999-01-01' } }],
    ['a client under 18', { profile: { dateOfBirth: new Date(Date.now() - 10 * 365.25 * 86_400_000).toISOString().slice(0, 10) } }],
    ['an unknown sex', { profile: { sex: 'unknown' } }],
    ['a height of 20 cm', { profile: { heightCm: 20 } }],
    ['a phone that is not an Indian mobile', { profile: { phone: '12345' } }],
    ['an address without a city', { profile: { address: { line1: '1 Road', state: 'Kerala', pinCode: '682001' } } }],
    ['a PIN code that is not 6 digits', { profile: { address: { line1: '1 Road', city: 'Kochi', state: 'Kerala', pinCode: '1234' } } }],
    ['calories above the limit', { targets: { calories: 20000 } }],
    ['zero weekly workouts', { targets: { weeklyWorkouts: 0 } }],
    ['water below 500 ml', { targets: { water: 100 } }],
    ['an unknown field', { profile: { shoeSize: 9 } }],
  ])('refuses %s', async (_name, details) => {
    const res = await create(details)
    expect(res.statusCode).toBe(400)
    expect(h.errorCode(res)).toBe('VALIDATION_FAILED')
  })

  it('never sends the details back: not when creating, not in the Invited list', async () => {
    const res = await create(FULL)
    expect(res.statusCode).toBe(201)
    expect(res.body).not.toContain('9876543210')
    expect(res.body).not.toContain('1992-04-18')
    expect(res.body).not.toContain('Park Street')
    const list = await h.get('/v1/coach/clients?status=invited', head.token)
    expect(list.statusCode).toBe(200)
    for (const secret of ['9876543210', '1992-04-18', 'Park Street', '411001']) expect(list.body).not.toContain(secret)
  })

  it('writes only the kinds of detail to the audit log, never their values', async () => {
    const id = await created(FULL)
    const row = only((await h.pglite.query<{ after: { details: string[] } }>("select after from coach.audit_log where action = 'client_invitation.create' and entity_id = $1", [id])).rows)
    expect(row.after.details).toEqual(['goal', 'profile', 'referredBy', 'targets', 'timeZone'])
    const all = JSON.stringify((await h.pglite.query('select * from coach.audit_log')).rows)
    for (const secret of ['9876543210', '1992-04-18', 'Park Street']) expect(all).not.toContain(secret)
  })

  it('removes the details when the invitation is cancelled', async () => {
    const id = await created(FULL)
    expect((await h.post(`/v1/coach/client-invitations/${id}/cancel`, {}, head.token)).statusCode).toBe(200)
    expect(await stored(id)).toEqual({})
  })

  it('on acceptance copies goal, referred by and time zone to the client, and removes the profile and targets from the invitation', async () => {
    const id = await created(FULL)
    const res = await h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {}, head.token)
    expect(res.statusCode).toBe(200)
    const userId = res.json<{ client: { userId: string } }>().client.userId

    expect(only((await h.pglite.query<Record<string, unknown>>('select goal, referred_by, time_zone from coach.gym_clients where client_user_id = $1', [userId])).rows)).toEqual({
      goal: 'fat_loss',
      referred_by: 'Instagram',
      time_zone: 'Asia/Kolkata',
    })
    // what stays on the accepted invitation is only the coach-owned part
    expect(await stored(id)).toEqual({ goal: 'fat_loss', referredBy: 'Instagram', timeZone: 'Asia/Kolkata' })
  })

  it('the dev-only simulated accept keeps the suggested profile and targets as the coach rows, and writes none of them into its fake client', async () => {
    const id = await created(FULL)
    const userId = (await h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {}, head.token)).json<{ client: { userId: string } }>().client.userId
    // the profile is the coach's own data, saved on acceptance with the name typed on the form (CW-ADR-048), in the units the client app uses
    const profile = only(
      (await h.pglite.query<Record<string, unknown>>('select first_name, date_of_birth::text as dob, sex, height_cm, phone, address_line1, address_line2, city, state, pin_code, goal from coach.client_profiles where client_user_id = $1', [userId])).rows,
    )
    expect(profile).toEqual({ first_name: 'Anika', dob: '1992-04-18', sex: 'female', height_cm: 165, phone: '9876543210', address_line1: '12 Park Street', address_line2: 'Near the clock tower', city: 'Pune', state: 'Maharashtra', pin_code: '411001', goal: 'fat_loss' })
    expect(only((await h.pglite.query<Record<string, unknown>>('select date_of_birth::text as dob, height_mm, phone from app.profiles where user_id = $1', [userId])).rows)).toEqual({ dob: null, height_mm: null, phone: null })
    // the stand-in writes no targets; they are the coach's rows, saved on acceptance (CW-ADR-046)
    expect((await h.pglite.query('select 1 from app.targets where user_id = $1', [userId])).rows).toHaveLength(0)
    const targets = Object.fromEntries((await h.pglite.query<{ kind: string; value: number }>('select kind, value from coach.client_targets where client_user_id = $1', [userId])).rows.map((r) => [r.kind, r.value]))
    expect(targets).toEqual({ calories: 1800, protein: 110, carbs: 200, fat: 60, fibre: 25, steps: 9000, weekly_workouts: 4, water: 3000, body_weight: 62500 })
  })

  it('a client added with no details still works end to end', async () => {
    const id = await created()
    const res = await h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {}, head.token)
    expect(res.statusCode).toBe(200)
    const userId = res.json<{ client: { userId: string } }>().client.userId
    expect(only((await h.pglite.query<Record<string, unknown>>('select goal, referred_by, time_zone from coach.gym_clients where client_user_id = $1', [userId])).rows)).toEqual({ goal: null, referred_by: null, time_zone: null })
  })
})
