// The FitSphere admin's Gyms page API (CW-ADR-052): onboarding, head coach and coach invitations,
// changing the head coach, removing a coach, and the admin-only access rules (SEC-019, SEC-021,
// SEC-022, SEC-024). Acceptance criteria AC-ADM-01 to AC-ADM-25 (section F-12) in docs/ACCEPTANCE_CRITERIA.md.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness, type Reply } from './harness.ts'

let h: Harness
let admin: string

const gymBody = (name: string) => ({ name, phone: '+91 98220 33445', area: 'Baner', city: 'Pune', state: 'Maharashtra', pinCode: '411045' })
const person = (email: string, firstName = 'Priya', lastName = 'Nair') => ({ firstName, lastName, email })

type Onboarded = { gym: { id: string; name: string }; inviteLink?: string; invitation?: { id: string; role: string }; replayed?: boolean }
type GymSummary = { id: string; name: string; status: string; coaches: number; clients: number; headCoach: { userId: string; name: string | null; email: string } | null; invite: { id: string; name: string; email: string } | null }
type List = { gyms: GymSummary[]; total: number; counts: Record<string, number> }
type Detail = {
  gym: GymSummary & { phone: string | null; gstin: string | null; headCoach: { userId: string; phone: string | null; clients: number } | null }
  coaches: Array<{ userId: string; name: string | null; email: string; role: string; clients: number }>
  invitations: Array<{ id: string; role: string; status: string }>
}

const tokenOf = (link: string | undefined) => new URL(link ?? '').searchParams.get('token') ?? ''

async function onboard(name: string, headCoach?: ReturnType<typeof person>, requestKey = randomUUID()) {
  return h.post('/v1/coach/admin/gyms', { requestKey, gym: gymBody(name), ...(headCoach ? { headCoach } : {}) }, admin)
}

async function accept(link: string | undefined, subject: string) {
  return h.post('/v1/coach/invitations/accept', { token: tokenOf(link) }, await h.tokenFor(subject))
}

const detail = async (gymId: string) => (await h.get(`/v1/coach/admin/gyms/${gymId}`, admin)).json<Detail>()
const listed = async (query = '') => (await h.get(`/v1/coach/admin/gyms${query}`, admin)).json<List>()
const code = (res: Reply) => h.errorCode(res)

beforeAll(async () => {
  h = await createHarness()
  admin = (await h.seedAdmin()).token
})
afterAll(async () => h.close())

describe('admin access (AC-ADM-17, AC-ADM-18, AC-ADM-20)', () => {
  it('tells the web app who is the admin, with no team', async () => {
    const me = (await h.get('/v1/coach/me', admin)).json<{ admin: boolean; team: unknown }>()
    expect(me).toMatchObject({ admin: true, team: null })
  })

  it('refuses the admin APIs to signed-out callers, people with no gym, coaches and head coaches', async () => {
    expect((await h.get('/v1/coach/admin/gyms')).statusCode).toBe(401)
    await h.seedUser('s-nobody', 'nobody@example.test')
    expect((await h.get('/v1/coach/admin/gyms', await h.tokenFor('s-nobody'))).statusCode).toBe(403)
    const head = await h.seedHeadCoach('s-head-a', 'head.a@example.test', 'Alpha Gym')
    for (const [method, url] of [
      ['GET', '/v1/coach/admin/gyms'],
      ['POST', '/v1/coach/admin/gyms'],
      ['GET', `/v1/coach/admin/gyms/${head.gymId}`],
      ['PATCH', `/v1/coach/admin/gyms/${head.gymId}`],
      ['POST', `/v1/coach/admin/gyms/${head.gymId}/invitations`],
      ['POST', `/v1/coach/admin/gyms/${head.gymId}/head-coach`],
    ] as const) {
      const res = await h.app.inject({ method, url, payload: {}, headers: { authorization: `Bearer ${head.token}` } })
      expect(res.statusCode, `${method} ${url}`).toBe(403)
    }
  })

  it('keeps the admin out of every gym route', async () => {
    for (const url of ['/v1/coach/team', '/v1/coach/clients', '/v1/coach/coaches', '/v1/coach/programs', '/v1/coach/summary']) {
      const res = await h.get(url, admin)
      expect(res.statusCode, url).toBe(403)
    }
  })

  it('stops a revoked admin at the next request, and allows a second admin', async () => {
    await h.seedUser('s-admin-2', 'second.admin@fitsphere.test')
    await h.pglite.query("insert into coach.platform_admins (email) values ('second.admin@fitsphere.test')")
    const second = await h.tokenFor('s-admin-2')
    expect((await h.get('/v1/coach/admin/gyms', second)).statusCode).toBe(200)
    await h.pglite.query("update coach.platform_admins set revoked_at = now() where email = 'second.admin@fitsphere.test'")
    expect((await h.get('/v1/coach/admin/gyms', second)).statusCode).toBe(403)
  })
})

describe('onboarding (AC-ADM-01 to AC-ADM-04)', () => {
  let iron: Onboarded
  let peak: Onboarded

  it('onboards two gyms, each with its own head coach invitation and link', async () => {
    const a = await onboard('Iron Gym', person('rahul@example.test', 'Rahul', 'Mehra'))
    const b = await onboard('Peak Gym', person('priya@example.test'))
    expect([a.statusCode, b.statusCode]).toEqual([201, 201])
    iron = a.json<Onboarded>()
    peak = b.json<Onboarded>()
    expect(iron.invitation?.role).toBe('head_coach')
    expect(iron.inviteLink).not.toBe(peak.inviteLink)
    const gyms = (await listed('?status=pending')).gyms
    expect(gyms.map((g) => [g.name, g.invite?.email])).toEqual(
      expect.arrayContaining([
        ['Iron Gym', 'rahul@example.test'],
        ['Peak Gym', 'priya@example.test'],
      ]),
    )
  })

  it('saves a gym with no head coach when asked to', async () => {
    const res = await onboard('Pulse Fitness')
    expect(res.statusCode).toBe(201)
    expect(res.json<Onboarded>().inviteLink).toBeUndefined()
    const gym = (await detail(res.json<Onboarded>().gym.id)).gym
    expect(gym.status).toBe('none')
  })

  it('makes one gym when the same request is sent twice', async () => {
    const key = randomUUID()
    const first = await onboard('Retry Gym', undefined, key)
    const second = await onboard('Retry Gym', undefined, key)
    expect(first.statusCode).toBe(201)
    expect(second.statusCode).toBe(200)
    expect(second.json<Onboarded>()).toMatchObject({ gym: { id: first.json<Onboarded>().gym.id }, replayed: true })
    expect(await h.count("select count(*)::int n from coach.gyms where name = 'Retry Gym'")).toBe(1)
  })

  it('warns about a duplicate gym name but saves it', async () => {
    const check = await h.get('/v1/coach/admin/gyms/name-check?name=iron%20gym', admin)
    expect(check.json()).toEqual({ taken: true })
    expect((await onboard('Iron Gym')).statusCode).toBe(201)
  })

  it('refuses missing or wrong gym details', async () => {
    const bad = [
      { ...gymBody('X'), pinCode: '41104' },
      { ...gymBody('X'), city: '' },
      { ...gymBody('X'), phone: '98220' },
      { ...gymBody('X'), gstin: 'nope' },
      { ...gymBody('X'), extra: true },
    ]
    for (const gym of bad) expect((await h.post('/v1/coach/admin/gyms', { requestKey: randomUUID(), gym }, admin)).statusCode).toBe(400)
  })

  it('stores the optional details and edits them', async () => {
    const res = await h.post(
      '/v1/coach/admin/gyms',
      { requestKey: randomUUID(), gym: { ...gymBody('Zen Strength'), email: 'HI@ZEN.IN', gstin: '27aabci1234f1z5' }, headCoach: { ...person('neha@example.test', 'Neha', 'Kapoor'), phone: '+91 98450 44002' } },
      admin,
    )
    const id = res.json<Onboarded>().gym.id
    expect((await detail(id)).gym).toMatchObject({ phone: '+91 98220 33445', gstin: '27AABCI1234F1Z5' })
    expect((await h.patch(`/v1/coach/admin/gyms/${id}`, { phone: '+91 98450 22334', gstin: '' }, admin)).statusCode).toBe(200)
    expect((await detail(id)).gym).toMatchObject({ phone: '+91 98450 22334', gstin: null })
    expect((await h.patch(`/v1/coach/admin/gyms/${id}`, { pinCode: '1' }, admin)).statusCode).toBe(400)
    expect(await h.count("select count(*)::int n from coach.audit_log where action = 'admin.gym.update' and gym_id = $1", [id])).toBe(1)
  })

  it('lets the head coach join the right gym with the right role (AC-ADM-09)', async () => {
    const preview = await h.get(`/v1/coach/invitations/preview?token=${tokenOf(iron.inviteLink)}`)
    expect(preview.json()).toMatchObject({ gymName: 'Iron Gym', invitedName: 'Rahul Mehra', role: 'head_coach' })
    await h.seedUser('s-rahul', 'rahul@example.test')
    const joined = await accept(iron.inviteLink, 's-rahul')
    expect(joined.json()).toEqual({ team: { id: iron.gym.id, name: 'Iron Gym', role: 'head_coach' } })
    expect((await detail(iron.gym.id)).gym.status).toBe('active')
    expect((await detail(peak.gym.id)).gym.status).toBe('pending')
  })

  it('gives another account using the link the same answer as a bad link (AC-ADM-11)', async () => {
    await h.seedUser('s-intruder', 'intruder@example.test')
    const res = await accept(peak.inviteLink, 's-intruder')
    expect(code(res)).toBe('INVITE_INVALID')
  })
})

describe('one head coach per gym, one gym per person (AC-ADM-05 to AC-ADM-08)', () => {
  let gymId: string
  let link: string | undefined

  beforeAll(async () => {
    const res = (await onboard('Core Studio', person('vikram@example.test', 'Vikram', 'Rao'))).json<Onboarded>()
    gymId = res.gym.id
    link = res.inviteLink
  })

  it('refuses a second pending head coach invitation, and allows one after a cancel', async () => {
    const second = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations`, { role: 'head_coach', ...person('other@example.test') }, admin)
    expect(code(second)).toBe('HEAD_COACH_ALREADY_INVITED')
    const pending = (await detail(gymId)).invitations.find((i) => i.role === 'head_coach')
    expect((await h.post(`/v1/coach/admin/gyms/${gymId}/invitations/${pending?.id}/cancel`, {}, admin)).statusCode).toBe(200)
    expect((await detail(gymId)).gym.status).toBe('none')
    await h.seedUser('s-vikram', 'vikram@example.test')
    expect(code(await accept(link, 's-vikram'))).toBe('INVITE_INVALID')
    const again = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations`, { role: 'head_coach', ...person('vikram@example.test', 'Vikram', 'Rao') }, admin)
    expect(again.statusCode).toBe(201)
    link = again.json<Onboarded>().inviteLink
  })

  it('refuses an email that belongs to a gym, has a head coach invitation elsewhere, or is an admin', async () => {
    const asHead = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations`, { role: 'coach', ...person('rahul@example.test') }, admin)
    expect(code(asHead)).toBe('MEMBER_OF_ANOTHER_GYM')
    expect(code(await onboard('Another', person('rahul@example.test')))).toBe('MEMBER_OF_ANOTHER_GYM')
    expect(code(await onboard('Another', person('priya@example.test')))).toBe('MEMBER_OF_ANOTHER_GYM')
    expect(code(await onboard('Another', person('admin@fitsphere.test')))).toBe('INVITEE_IS_ADMIN')
    // A head coach inviting someone from another gym is refused at once too, not only on accept.
    const rahul = await h.tokenFor('s-rahul')
    const res = await h.post('/v1/coach/invitations', { role: 'coach', ...person('head.a@example.test') }, rahul)
    expect(code(res)).toBe('MEMBER_OF_ANOTHER_GYM')
    expect(await h.count("select count(*)::int n from coach.gyms where name = 'Another'")).toBe(0)
  })

  it('shows an expired invitation, refuses it, and a resend makes a new link (AC-ADM-12)', async () => {
    await h.pglite.query("update coach.invitations set expires_at = now() - interval '1 minute' where email = 'vikram@example.test' and status = 'pending'")
    expect((await detail(gymId)).gym.status).toBe('expired')
    expect(code(await accept(link, 's-vikram'))).toBe('INVITE_EXPIRED')
    const id = (await detail(gymId)).invitations.find((i) => i.role === 'head_coach')?.id
    const resent = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations/${id}/resend`, {}, admin)
    expect(resent.statusCode).toBe(200)
    expect(code(await accept(link, 's-vikram'))).toBe('INVITE_INVALID')
    const fresh = resent.json<{ inviteLink: string }>().inviteLink
    expect((await accept(fresh, 's-vikram')).json()).toMatchObject({ team: { id: gymId, role: 'head_coach' } })
  })

  it('refuses a person in a gym an invitation to another, until the admin removes them (AC-ADM-08)', async () => {
    const other = (await onboard('Second Home')).json<Onboarded>().gym.id
    const inviteVikram = await h.post(`/v1/coach/admin/gyms/${other}/invitations`, { role: 'coach', ...person('vikram@example.test') }, admin)
    expect(code(inviteVikram)).toBe('MEMBER_OF_ANOTHER_GYM')

    // A coach with no clients: the admin removes them, and they are free to join another gym.
    const coach = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations`, { role: 'coach', ...person('tarun@example.test', 'Tarun', 'Jain') }, admin)
    const tarunId = await h.seedUser('s-tarun', 'tarun@example.test')
    expect((await accept(coach.json<Onboarded>().inviteLink, 's-tarun')).json()).toMatchObject({ team: { role: 'coach' } })
    expect((await h.post(`/v1/coach/admin/gyms/${gymId}/coaches/${tarunId}/remove`, {}, admin)).statusCode).toBe(200)
    const moved = await h.post(`/v1/coach/admin/gyms/${other}/invitations`, { role: 'coach', ...person('tarun@example.test') }, admin)
    expect(moved.statusCode).toBe(201)
    expect((await accept(moved.json<Onboarded>().inviteLink, 's-tarun')).json()).toMatchObject({ team: { id: other, role: 'coach' } })
  })
})

describe('changing the head coach (AC-ADM-14, AC-ADM-15, AC-ADM-16, AC-ADM-21)', () => {
  let gymId: string
  let headId: string
  let coachId: string

  beforeAll(async () => {
    const res = (await onboard('Swap Gym', person('old.head@example.test', 'Old', 'Head'))).json<Onboarded>()
    gymId = res.gym.id
    headId = await h.seedUser('s-old-head', 'old.head@example.test')
    await accept(res.inviteLink, 's-old-head')
    const coach = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations`, { role: 'coach', ...person('amit@example.test', 'Amit', 'Shah') }, admin)
    coachId = await h.seedUser('s-amit', 'amit@example.test')
    await accept(coach.json<Onboarded>().inviteLink, 's-amit')
    // The old head coach looks after one client; that client must stay theirs.
    const clientId = await h.seedUser('c-1', 'client.one@example.test')
    await h.pglite.query("insert into app.profiles (user_id, name) values ($1, 'Secret Client')", [clientId])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gymId, clientId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, headId, clientId])
  })

  it('shows client counts only, never client names (AC-ADM-19)', async () => {
    const res = await h.get(`/v1/coach/admin/gyms/${gymId}`, admin)
    const body = res.json<Detail>()
    expect(body.gym.clients).toBe(1)
    expect(body.coaches.find((c) => c.userId === headId)?.clients).toBe(1)
    expect(res.body).not.toContain('Secret Client')
    expect((await h.get('/v1/coach/admin/gyms?q=swap', admin)).body).not.toContain('Secret Client')
  })

  it('refuses to remove a head coach or a coach with clients, and to promote a stranger', async () => {
    expect(code(await h.post(`/v1/coach/admin/gyms/${gymId}/coaches/${headId}/remove`, {}, admin))).toBe('CANNOT_DEACTIVATE_HEAD')
    const stranger = await h.seedUser('s-stranger', 'stranger@example.test')
    expect(code(await h.post(`/v1/coach/admin/gyms/${gymId}/head-coach`, { userId: stranger }, admin))).toBe('INVALID_COACH')
  })

  it('promotes a coach; the old head coach becomes a coach and keeps their client', async () => {
    expect((await h.post(`/v1/coach/admin/gyms/${gymId}/head-coach`, { userId: coachId }, admin)).statusCode).toBe(200)
    const roles = await h.pglite.query<{ user_id: string; role: string }>('select user_id, role from coach.gym_members where gym_id = $1 order by role', [gymId])
    expect(roles.rows).toEqual(expect.arrayContaining([{ user_id: coachId, role: 'head_coach' }, { user_id: headId, role: 'coach' }]))
    expect(await h.count("select count(*)::int n from coach.client_links where coach_user_id = $1 and status = 'active'", [headId])).toBe(1)
    expect(await h.count("select count(*)::int n from coach.audit_log where gym_id = $1 and action = 'admin.head_coach.promote'", [gymId])).toBe(1)
    expect(code(await h.post(`/v1/coach/admin/gyms/${gymId}/coaches/${headId}/remove`, {}, admin))).toBe('COACH_HAS_CLIENTS')
  })

  it('replaces the head coach with a new person when they accept', async () => {
    const res = await h.post(`/v1/coach/admin/gyms/${gymId}/invitations`, { role: 'head_coach', ...person('kabir@example.test', 'Kabir', 'Shah') }, admin)
    expect(res.statusCode).toBe(201)
    // Until then, the current head coach stays; their own invitations list does not show the admin's head coach invitation.
    const amit = await h.tokenFor('s-amit')
    const theirs = (await h.get('/v1/coach/invitations', amit)).json<{ invitations: Array<{ role: string }> }>().invitations
    expect(theirs.every((i) => i.role === 'coach')).toBe(true)
    expect((await detail(gymId)).gym).toMatchObject({ status: 'active', headCoach: { userId: coachId }, invite: { email: 'kabir@example.test' } })

    const kabirId = await h.seedUser('s-kabir', 'kabir@example.test')
    expect((await accept(res.json<Onboarded>().inviteLink, 's-kabir')).json()).toMatchObject({ team: { role: 'head_coach' } })
    const heads = await h.pglite.query<{ user_id: string }>("select user_id from coach.gym_members where gym_id = $1 and role = 'head_coach' and status <> 'deactivated'", [gymId])
    expect(heads.rows).toEqual([{ user_id: kabirId }])
    expect((await detail(gymId)).coaches.find((c) => c.userId === coachId)?.role).toBe('coach')
  })

  it("still lets the head coach hand over the team without the admin", async () => {
    const kabir = await h.tokenFor('s-kabir')
    expect((await h.post(`/v1/coach/coaches/${coachId}/make-head`, {}, kabir)).statusCode).toBe(200)
  })

  it('writes every admin action to the gym audit log (SEC-024)', async () => {
    const actions = await h.pglite.query<{ action: string }>("select distinct action from coach.audit_log where gym_id = $1 and action like 'admin.%' order by action", [gymId])
    expect(actions.rows.map((r) => r.action)).toEqual(['admin.gym.create', 'admin.head_coach.promote', 'admin.invitation.create'])
  })
})

describe('the Gyms list', () => {
  it('counts, filters, searches and pages every gym, including ones made before this change (AC-ADM-24)', async () => {
    // A gym made the old way (no details, head coach added directly) still shows, as Active.
    const oldGym = (await h.pglite.query<{ id: string }>("insert into coach.gyms (name) values ('Legacy Gym') returning id")).rows[0]?.id
    const oldHead = await h.seedUser('s-legacy', 'legacy@example.test')
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'head_coach')", [oldGym, oldHead])
    const all = await listed('?limit=100')
    expect(all.total).toBe(all.counts.all)
    expect(all.counts.all).toBe(all.counts.active + all.counts.pending + all.counts.expired + all.counts.none)
    expect(all.gyms.find((g) => g.name === 'Legacy Gym')).toMatchObject({ status: 'active', headCoach: { email: 'legacy@example.test' } })
    expect((await listed('?q=legacy')).gyms.map((g) => g.name)).toEqual(['Legacy Gym'])
    expect((await listed('?status=none')).gyms.every((g) => g.status === 'none')).toBe(true)
    const page = await listed('?limit=2&offset=0&sort=name')
    expect(page.gyms).toHaveLength(2)
    expect(page.total).toBe(all.total)
    expect((await h.get('/v1/coach/admin/gyms?status=bogus', admin)).statusCode).toBe(400)
  })

  it('answers not found for a gym that does not exist', async () => {
    expect((await h.get(`/v1/coach/admin/gyms/${randomUUID()}`, admin)).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/admin/gyms/${randomUUID()}/invitations`, { role: 'coach', ...person('n@example.test') }, admin)).statusCode).toBe(404)
  })
})
