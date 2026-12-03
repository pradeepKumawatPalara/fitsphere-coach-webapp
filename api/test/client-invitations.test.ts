import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

type Invitation = { id: string; email: string; invitedName: string | null; coachUserId: string | null; status: string; sentAt: string; expiresAt: string; resendCount: number; services: Record<string, boolean> }
type Created = { invitation: Invitation; delivery: 'link' | 'none'; inviteLink?: string }
type Invited = { userId: null; invitationId: string; name: string | null; email: string; status: string; coach: { userId: string } | null; tags: unknown[] }

const LINK = 'https://app.example.test/join'
const tokenOf = (c: Created) => new URL(c.inviteLink ?? '').searchParams.get('token')

// Task D04.3, slice 4a (AC-CIV-01 to 09). Synthetic data only.
describe('client invitations', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let gone: string

  async function addCoach(subject: string, email: string, status = 'active') {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query(
      `insert into coach.gym_members (gym_id, user_id, role, status${status === 'deactivated' ? ', deactivated_at' : ''}) values ($1, $2, 'coach', $3${status === 'deactivated' ? ', now()' : ''})`,
      [head.gymId, userId, status],
    )
    return { userId, token: await h.tokenFor(subject) }
  }
  const create = (token: string, body: object) => h.post('/v1/coach/client-invitations', body, token)
  const person = (email: string, extra: object = {}) => ({ firstName: 'Pooja', lastName: 'Verma', email, ...extra })
  const created = async (token: string, email: string, extra: object = {}) => {
    const res = await create(token, person(email, extra))
    expect(res.statusCode, email).toBe(201)
    return res.json<Created>()
  }
  const invited = async (token: string, query = '') => {
    const res = await h.get(`/v1/coach/clients?status=invited${query.replace('?', '&')}`, token)
    if (res.statusCode !== 200) throw new Error(`invited list ${query} answered ${res.statusCode} ${JSON.stringify(res.json())}`)
    return res.json<{ total: number; clients: Invited[] }>()
  }
  const counts = async (token: string) => (await h.get('/v1/coach/clients/counts', token)).json<{ active: number; invited: number; archived: number }>()
  const expire = (id: string) => h.pglite.query("update coach.invitations set expires_at = now() - interval '1 day' where id = $1", [id])

  beforeAll(async () => {
    h = await createHarness({ clientInviteUrl: LINK })
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    gone = (await addCoach('c-gone', 'gone@example.test', 'deactivated')).userId
  })
  afterAll(async () => h.close())

  it('lets a coach invite a client for themselves, with the services chosen and a link (AC-CIV-01)', async () => {
    const res = await created(neha.token, 'pooja@example.test', { services: { training: true, nutrition: false, checkins: true, touchpoints: false, autonomy: true } })
    expect(res.invitation).toMatchObject({
      email: 'pooja@example.test',
      invitedName: 'Pooja Verma',
      coachUserId: neha.userId,
      status: 'pending',
      resendCount: 0,
      services: { training: true, nutrition: false, checkins: true, touchpoints: false, autonomy: true },
    })
    expect(res.delivery).toBe('link')
    expect(res.inviteLink).toMatch(new RegExp(`^${LINK}\\?token=[A-Za-z0-9_-]{20,}$`))
    // the link carries the token, the database only its hash
    expect(await h.count('select count(*)::int as n from coach.invitations where token_hash = $1', [tokenOf(res) ?? ''])).toBe(0)
    expect(await h.count("select count(*)::int as n from coach.audit_log where action = 'client_invitation.create'")).toBe(1)
  })

  it('uses the defaults when no services are sent, and lower-cases the email', async () => {
    const res = await created(neha.token, 'DEFAULTS@Example.Test')
    expect(res.invitation.email).toBe('defaults@example.test')
    expect(res.invitation.services).toEqual({ training: true, nutrition: true, checkins: true, touchpoints: true, autonomy: false })
  })

  it('lets the head coach choose the coach, and refuses a coach who names someone else (AC-CIV-02)', async () => {
    expect((await created(head.token, 'for-arjun@example.test', { coachUserId: arjun.userId })).invitation.coachUserId).toBe(arjun.userId)
    expect((await created(head.token, 'for-self@example.test')).invitation.coachUserId).toBe(head.userId)
    expect((await created(neha.token, 'self-named@example.test', { coachUserId: neha.userId })).invitation.coachUserId).toBe(neha.userId)
    expect((await create(neha.token, person('steal@example.test', { coachUserId: arjun.userId }))).statusCode).toBe(403)
    expect(h.errorCode(await create(head.token, person('gone@example.test', { coachUserId: gone })))).toBe('INVALID_COACH')
    expect(h.errorCode(await create(head.token, person('nobody@example.test', { coachUserId: '6b6f0a3e-0000-4000-8000-000000000001' })))).toBe('INVALID_COACH')
  })

  it('refuses a second pending invitation, and allows one after cancel or expiry (AC-CIV-03)', async () => {
    const first = await created(neha.token, 'twice@example.test')
    expect(h.errorCode(await create(neha.token, person('twice@example.test')))).toBe('ALREADY_INVITED')
    expect(h.errorCode(await create(arjun.token, person('TWICE@example.test')))).toBe('ALREADY_INVITED')

    expect((await h.post(`/v1/coach/client-invitations/${first.invitation.id}/cancel`, {}, neha.token)).statusCode).toBe(200)
    const second = await created(neha.token, 'twice@example.test')
    await expire(second.invitation.id)
    await created(neha.token, 'twice@example.test')
    expect(await h.count("select count(*)::int as n from coach.invitations where email = 'twice@example.test' and status = 'pending'")).toBe(1)
  })

  it('refuses an email that is already a client of the gym, but not one of another gym (AC-CIV-04)', async () => {
    const mine = await h.seedUser('cl-mine', 'already@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, mine])
    expect(h.errorCode(await create(neha.token, person('already@example.test')))).toBe('ALREADY_CLIENT')

    const theirs = await h.seedUser('cl-theirs', 'elsewhere@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [otherHead.gymId, theirs])
    expect((await create(neha.token, person('elsewhere@example.test'))).statusCode).toBe(201)
  })

  it('resends with a new link and a new 7 days, and counts it (AC-CIV-06)', async () => {
    const first = await created(arjun.token, 'resend@example.test')
    await expire(first.invitation.id)
    const sendsBefore = await h.count('select count(*)::int as n from coach.invitation_sends where invitation_id = $1', [first.invitation.id])

    const res = await h.post(`/v1/coach/client-invitations/${first.invitation.id}/resend`, {}, arjun.token)
    expect(res.statusCode).toBe(200)
    const again = res.json<Created>()
    expect(again.invitation).toMatchObject({ status: 'pending', resendCount: 1 })
    expect(new Date(again.invitation.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000)
    expect(tokenOf(again)).not.toBe(tokenOf(first))
    expect(await h.count('select count(*)::int as n from coach.invitation_sends where invitation_id = $1', [first.invitation.id])).toBe(sendsBefore + 1)
    // the head coach may resend any invitation of the gym
    expect((await h.post(`/v1/coach/client-invitations/${first.invitation.id}/resend`, {}, head.token)).statusCode).toBe(200)
  })

  it('lets only the head coach, the assigned coach or the sender act on an invitation, and never across gyms', async () => {
    const mine = await created(neha.token, 'private@example.test')
    const id = mine.invitation.id
    expect((await h.post(`/v1/coach/client-invitations/${id}/resend`, {}, arjun.token)).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/client-invitations/${id}/cancel`, {}, arjun.token)).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/client-invitations/${id}/resend`, {}, otherHead.token)).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/client-invitations/${id}/cancel`, {}, otherHead.token)).statusCode).toBe(404)
    expect((await h.post('/v1/coach/client-invitations/not-an-id/cancel', {}, neha.token)).statusCode).toBe(404)

    expect((await h.post(`/v1/coach/client-invitations/${id}/cancel`, {}, head.token)).statusCode).toBe(200)
    expect(h.errorCode(await h.post(`/v1/coach/client-invitations/${id}/cancel`, {}, head.token))).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.post(`/v1/coach/client-invitations/${id}/resend`, {}, head.token))).toBe('INVITE_INVALID')
    expect(await h.count("select count(*)::int as n from coach.audit_log where action = 'client_invitation.cancel' and entity_id = $1", [id])).toBe(1)
  })

  it('shows invited clients to the coach they belong to, to the head coach, and to no other gym (AC-CIV-07)', async () => {
    const ariaNeha = await created(neha.token, 'list-neha@example.test')
    await created(arjun.token, 'list-arjun@example.test')

    const mine = await invited(neha.token)
    expect(mine.clients.every((c) => c.coach?.userId === neha.userId)).toBe(true)
    expect(mine.clients.map((c) => c.email)).toContain('list-neha@example.test')
    expect(mine.clients.map((c) => c.email)).not.toContain('list-arjun@example.test')

    const all = await invited(head.token, '?limit=50')
    expect(all.clients.map((c) => c.email)).toEqual(expect.arrayContaining(['list-neha@example.test', 'list-arjun@example.test']))
    expect((await invited(otherHead.token)).total).toBe(0)

    const one = only((await invited(head.token, '?q=list-neha')).clients)
    expect(Object.keys(one).sort()).toEqual(['coach', 'email', 'expiresAt', 'goal', 'invitationId', 'lastContactAt', 'name', 'resendCount', 'startedAt', 'status', 'tags', 'userId'])
    expect(one).toMatchObject({ userId: null, invitationId: ariaNeha.invitation.id, name: 'Pooja Verma', status: 'pending' })
  })

  it('shows an invitation that ran out as expired, keeps cancelled ones out, and filters by coach, name and tag', async () => {
    const old = await created(neha.token, 'expired-one@example.test')
    await expire(old.invitation.id)
    const gone2 = await created(neha.token, 'cancelled-one@example.test')
    await h.post(`/v1/coach/client-invitations/${gone2.invitation.id}/cancel`, {}, neha.token)

    const rows = (await invited(neha.token, '?limit=50')).clients
    expect(rows.find((c) => c.email === 'expired-one@example.test')?.status).toBe('expired')
    expect(rows.map((c) => c.email)).not.toContain('cancelled-one@example.test')

    expect((await invited(head.token, `?coaches=${arjun.userId}&limit=50`)).clients.every((c) => c.coach?.userId === arjun.userId)).toBe(true)
    expect((await invited(head.token, '?q=Pooja%20Verma&limit=50')).total).toBeGreaterThan(0)
    expect((await invited(head.token, '?q=%25')).total).toBe(0)
    expect((await invited(head.token, '?tags=6b6f0a3e-0000-4000-8000-000000000001')).total).toBe(0)
  })

  it('pages the invited view', async () => {
    const all = await invited(head.token, '?limit=50')
    const first = await invited(head.token, '?limit=3')
    expect(first.total).toBe(all.total)
    expect(first.clients).toHaveLength(3)
    expect((await invited(head.token, '?limit=3&offset=3')).clients.map((c) => c.invitationId)).toEqual(all.clients.slice(3, 6).map((c) => c.invitationId))
  })

  it('counts active, invited and archived for the caller (AC-CIV-08)', async () => {
    const c = await counts(neha.token)
    expect(c.invited).toBe((await invited(neha.token, '?limit=50')).total)
    expect(c.active).toBe(0)
    expect((await counts(head.token)).invited).toBe((await invited(head.token, '?limit=50')).total)
    // the other gym has exactly one client of its own (added above) and sees nothing of this gym
    expect(await counts(otherHead.token)).toEqual({ active: 1, invited: 0, archived: 0 })

    const kid = await h.seedUser('cl-count', 'count@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, kid])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, neha.userId, kid])
    expect((await counts(neha.token)).active).toBe(1)
    expect((await counts(arjun.token)).active).toBe(0)
    expect((await counts(head.token)).active).toBeGreaterThanOrEqual(1)
  })

})

describe('client invitations without a client link setting', () => {
  let h: Harness
  let head: { token: string }

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head2', 'head2@example.test')
  })
  afterAll(async () => h.close())

  it('creates the invitation but gives no link until the owner decides how clients accept (C-D7)', async () => {
    const res = await h.post('/v1/coach/client-invitations', { firstName: 'A', lastName: 'B', email: 'a@example.test' }, head.token)
    expect(res.statusCode).toBe(201)
    const body = res.json<Created>()
    expect(body.delivery).toBe('none')
    expect(body.inviteLink).toBeUndefined()
    expect(body.invitation.status).toBe('pending')
  })
})

// Each describe builds its own app: the route limit (30 creates a minute per address) is per app.
describe('client invitations: daily limit', () => {
  let h: Harness
  let head: { userId: string; token: string }

  beforeAll(async () => {
    h = await createHarness({ clientInviteUrl: LINK })
    head = await h.seedHeadCoach('c-head3', 'head3@example.test')
  })
  afterAll(async () => h.close())

  it('stops at 20 invitations in 24 hours for one person, resends included (AC-CIV-05)', async () => {
    let first = ''
    for (let i = 0; i < 20; i++) {
      const res = await h.post('/v1/coach/client-invitations', { firstName: 'A', lastName: 'B', email: `bulk${i}@example.test` }, head.token)
      expect(res.statusCode, `invitation ${i}`).toBe(201)
      if (i === 0) first = res.json<Created>().invitation.id
    }
    const next = await h.post('/v1/coach/client-invitations', { firstName: 'A', lastName: 'B', email: 'bulk20@example.test' }, head.token)
    expect(h.errorCode(next)).toBe('INVITE_LIMIT')
    expect(h.errorCode(await h.post(`/v1/coach/client-invitations/${first}/resend`, {}, head.token))).toBe('INVITE_LIMIT')
    expect(await h.count("select count(*)::int as n from coach.invitations where email = 'bulk20@example.test'")).toBe(0)
  })
})

describe('client invitations: bad input', () => {
  let h: Harness
  let head: { token: string }

  beforeAll(async () => {
    h = await createHarness({ clientInviteUrl: LINK })
    head = await h.seedHeadCoach('c-head4', 'head4@example.test')
  })
  afterAll(async () => h.close())

  const create = (body: object) => h.post('/v1/coach/client-invitations', body, head.token)
  const person = (extra: object = {}) => ({ firstName: 'Pooja', lastName: 'Verma', email: 'x@example.test', ...extra })

  it('refuses bad input and a missing sign-in (AC-CIV-09)', async () => {
    const bad: object[] = [
      person({ firstName: '' }),
      person({ lastName: '   ' }),
      person({ email: 'not-an-email' }),
      person({ coachUserId: 'nope' }),
      person({ services: { training: 'yes' } }),
      person({ services: { surprise: true } }),
      person({ extra: 1 }),
      { firstName: 'A', lastName: 'B' },
    ]
    for (const body of bad) expect((await create(body)).statusCode, JSON.stringify(body)).toBe(400)
    expect((await h.post('/v1/coach/client-invitations', person())).statusCode).toBe(401)
    expect((await h.get('/v1/coach/clients/counts')).statusCode).toBe(401)
    expect(await h.count("select count(*)::int as n from coach.invitations where email = 'x@example.test'")).toBe(0)
  })
})
