import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

type Created = { invitation: { id: string } }
type Client = { userId: string; name: string | null; status: string; coach: { userId: string } | null }

const SERVICES = { training: true, nutrition: false, checkins: true, touchpoints: false, autonomy: true }
const SIM_EMAIL = '%@seed.fitsphere.test'

// Task D04.3, slice 4d (AC-CIV-10 to 12). Synthetic data only.
describe('accepting a client invitation (simulated)', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let seq = 0

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function invite(token: string, extra: object = {}) {
    seq += 1
    const res = await h.post('/v1/coach/client-invitations', { firstName: 'Pooja', lastName: `Verma${"abcdefghij"[seq % 10]}`, email: `pooja${seq}@example.test`, services: SERVICES, ...extra }, token)
    expect(res.statusCode).toBe(201)
    return res.json<Created>().invitation.id
  }
  const simulate = (id: string, token = head.token) => h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {}, token)
  const simUsers = () => h.count('select count(*)::int as n from app.users where email like $1', [SIM_EMAIL])
  const status = async (id: string) => only((await h.pglite.query<{ status: string }>('select status from coach.invitations where id = $1', [id])).rows).status

  /** Calls the database function the way the API does: as the restricted role, scoped to one gym. */
  async function accept(gymId: string, invitationId: string, userId: string) {
    await h.pglite.exec('begin')
    try {
      await h.pglite.exec('set local role coach_api')
      await h.pglite.query("select set_config('coach.gym_id', $1, true)", [gymId])
      const result = await h.pglite.query<{ o: string }>('select coach.accept_client_invitation($1, $2) as o', [invitationId, userId])
      await h.pglite.exec('commit')
      return only(result.rows).o
    } catch (error) {
      await h.pglite.exec('rollback')
      throw error
    }
  }

  beforeAll(async () => {
    h = await createHarness({ allowSimulatedAccept: true, installDevSql: true, clientInviteUrl: 'https://app.example.test/join' })
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
  })
  afterAll(async () => h.close())

  it('turns an invited client into an active client of the invited coach, with the services as invited (AC-CIV-10)', async () => {
    const id = await invite(neha.token)
    const res = await simulate(id)
    expect(res.statusCode).toBe(200)
    const userId = res.json<{ client: { userId: string } }>().client.userId

    const row = only((await h.pglite.query<Record<string, unknown>>('select * from coach.gym_clients where client_user_id = $1', [userId])).rows)
    expect(row).toMatchObject({ gym_id: head.gymId, status: 'active', training_enabled: true, nutrition_enabled: false, checkins_enabled: true, touchpoints_enabled: false, autonomy_enabled: true })
    const link = only((await h.pglite.query<Record<string, unknown>>('select * from coach.client_links where client_user_id = $1', [userId])).rows)
    expect(link).toMatchObject({ coach_user_id: neha.userId, status: 'active', invitation_id: id })
    expect(only((await h.pglite.query<Record<string, unknown>>('select status, accepted_user_id from coach.invitations where id = $1', [id])).rows)).toMatchObject({ status: 'accepted', accepted_user_id: userId })
    expect(only((await h.pglite.query<Record<string, unknown>>("select actor_user_id, entity_id from coach.audit_log where action = 'client_invitation.accept'")).rows)).toMatchObject({ actor_user_id: userId, entity_id: id })

    // the fake account is marked as fake and has no login
    const fake = only((await h.pglite.query<{ email: string; auth_subject: string; name: string }>('select u.email, u.auth_subject, p.name from app.users u join app.profiles p on p.user_id = u.id where u.id = $1', [userId])).rows)
    expect(fake.email).toMatch(/^sim-[0-9a-f]{8}@seed\.fitsphere\.test$/)
    expect(fake.auth_subject).toMatch(/^seed:sim-/)
    expect(fake.name).toMatch(/^Pooja Verma/)
  })

  it('moves the client from Invited to Active in the lists and the counts', async () => {
    const before = (await h.get('/v1/coach/clients/counts', neha.token)).json<{ active: number; invited: number }>()
    const id = await invite(neha.token)
    expect((await h.get('/v1/coach/clients/counts', neha.token)).json<{ invited: number }>().invited).toBe(before.invited + 1)
    const userId = (await simulate(id)).json<{ client: { userId: string } }>().client.userId

    const after = (await h.get('/v1/coach/clients/counts', neha.token)).json<{ active: number; invited: number }>()
    expect(after).toEqual({ ...after, active: before.active + 1, invited: before.invited })
    const active = (await h.get('/v1/coach/clients?limit=50', neha.token)).json<{ clients: Client[] }>().clients
    expect(active.find((c) => c.userId === userId)).toMatchObject({ coach: { userId: neha.userId }, status: 'active' })
    const invited = (await h.get('/v1/coach/clients?status=invited&limit=50', neha.token)).json<{ clients: Array<{ invitationId: string }> }>().clients
    expect(invited.map((c) => c.invitationId)).not.toContain(id)
  })

  it('refuses an invitation that was already accepted, cancelled or has run out, and changes nothing (AC-CIV-11)', async () => {
    const accepted = await invite(neha.token)
    await simulate(accepted)
    const users = await simUsers()
    expect(h.errorCode(await simulate(accepted))).toBe('INVITE_INVALID')

    const cancelled = await invite(neha.token)
    await h.post(`/v1/coach/client-invitations/${cancelled}/cancel`, {}, neha.token)
    expect(h.errorCode(await simulate(cancelled))).toBe('INVITE_INVALID')

    const old = await invite(neha.token)
    await h.pglite.query("update coach.invitations set expires_at = now() - interval '1 day' where id = $1", [old])
    const res = await simulate(old)
    expect(res.statusCode).toBe(410)
    expect(h.errorCode(res)).toBe('INVITE_EXPIRED')
    expect(await status(old)).toBe('pending')

    // none of the refused attempts left a fake account behind
    expect(await simUsers()).toBe(users)
  })

  it('refuses when the invited coach is no longer active, and rolls the fake account back', async () => {
    const leaving = await addCoach('c-leaving', 'leaving@example.test')
    const id = await invite(leaving.token)
    await h.pglite.query("update coach.gym_members set status = 'deactivated', deactivated_at = now() where user_id = $1", [leaving.userId])
    const users = await simUsers()
    expect(h.errorCode(await simulate(id))).toBe('INVALID_COACH')
    expect(await status(id)).toBe('pending')
    expect(await simUsers()).toBe(users)
  })

  it('is for the head coach only, never across gyms, and needs a sign-in', async () => {
    const id = await invite(neha.token)
    expect((await simulate(id, neha.token)).statusCode).toBe(403)
    expect((await simulate(id, otherHead.token)).statusCode).toBe(404)
    expect((await simulate('not-an-id')).statusCode).toBe(404)
    expect((await simulate('6b6f0a3e-0000-4000-8000-000000000001')).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {})).statusCode).toBe(401)
    expect(await status(id)).toBe('pending')
  })

  describe('the database function', () => {
    it('answers with a word for every case, and never crosses gyms', async () => {
      const id = await invite(neha.token)
      const person = await h.seedUser('direct-1', 'direct-1@example.test')
      expect(await accept(head.gymId, '6b6f0a3e-0000-4000-8000-000000000001', person)).toBe('not_found')
      // another gym's request cannot see this gym's invitation
      expect(await accept(otherHead.gymId, id, person)).toBe('not_found')

      await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, person])
      expect(await accept(head.gymId, id, person)).toBe('already_client')
      expect(await status(id)).toBe('pending')

      const other = await h.seedUser('direct-2', 'direct-2@example.test')
      expect(await accept(head.gymId, id, other)).toBe('accepted')
      expect(await accept(head.gymId, id, await h.seedUser('direct-3', 'direct-3@example.test'))).toBe('not_pending')
    })

    it('gives the client the tags named on the invitation', async () => {
      const id = await invite(neha.token)
      const tagId = only((await h.pglite.query<{ id: string }>("insert into coach.client_tags (gym_id, name) values ($1, 'Fat loss') returning id", [head.gymId])).rows).id
      await h.pglite.query("update coach.invitations set tags = array['FAT LOSS', 'Not a tag'] where id = $1", [id])
      const person = await h.seedUser('direct-tags', 'direct-tags@example.test')
      expect(await accept(head.gymId, id, person)).toBe('accepted')
      expect(await h.count('select count(*)::int as n from coach.client_tag_links where client_user_id = $1 and tag_id = $2', [person, tagId])).toBe(1)
      expect(await h.count('select count(*)::int as n from coach.client_tag_links where client_user_id = $1', [person])).toBe(1)
    })

    it('refuses an invitation whose coach was never set, or has expired', async () => {
      const noCoach = await invite(neha.token)
      await h.pglite.query('update coach.invitations set coach_user_id = null where id = $1', [noCoach])
      expect(await accept(head.gymId, noCoach, await h.seedUser('direct-4', 'direct-4@example.test'))).toBe('coach_unavailable')

      const old = await invite(neha.token)
      await h.pglite.query("update coach.invitations set status = 'expired' where id = $1", [old])
      expect(await accept(head.gymId, old, await h.seedUser('direct-5', 'direct-5@example.test'))).toBe('expired')
    })
  })
})

describe('the simulated accept is off unless asked for (AC-CIV-12)', () => {
  it('does not exist without the setting: the address answers 404', async () => {
    const h = await createHarness({ installDevSql: true })
    const head = await h.seedHeadCoach('c-off', 'off@example.test')
    const created = await h.post('/v1/coach/client-invitations', { firstName: 'A', lastName: 'B', email: 'a@example.test' }, head.token)
    const id = created.json<Created>().invitation.id
    expect((await h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {}, head.token)).statusCode).toBe(404)
    expect(await h.count("select count(*)::int as n from coach.gym_clients")).toBe(0)
    await h.close()
  })

  it('answers "not available" when the setting is on but the dev function was never installed', async () => {
    const h = await createHarness({ allowSimulatedAccept: true })
    const head = await h.seedHeadCoach('c-nofn', 'nofn@example.test')
    const created = await h.post('/v1/coach/client-invitations', { firstName: 'A', lastName: 'B', email: 'a@example.test' }, head.token)
    const id = created.json<Created>().invitation.id
    const res = await h.post(`/v1/coach/client-invitations/${id}/simulate-accept`, {}, head.token)
    expect(res.statusCode).toBe(503)
    expect(h.errorCode(res)).toBe('SERVICE_UNAVAILABLE')
    expect(only((await h.pglite.query<{ status: string }>('select status from coach.invitations where id = $1', [id])).rows).status).toBe('pending')
    await h.close()
  })

  it('is not part of the migrations: a database made only from them has no fake-account function', async () => {
    const h = await createHarness()
    expect(await h.count("select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'coach_dev'")).toBe(0)
    await h.close()
  })
})
