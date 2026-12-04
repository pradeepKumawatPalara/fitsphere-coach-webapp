import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, lastEmail, recordingEmail, tokenFromEmail, type Harness } from './harness.ts'

type CreateBody = { invitation: { id: string; email: string; status: string; invitedName: string }; delivery: string; inviteLink?: string }

const invite = (h: Harness, token: string, email: string, first = 'Priya', last = 'Nair') =>
  h.post('/v1/coach/invitations', { firstName: first, lastName: last, email, role: 'coach' }, token)

describe('coach invitations', () => {
  const mail = recordingEmail()
  let h: Harness
  let head: { userId: string; token: string; gymId: string }

  beforeAll(async () => {
    h = await createHarness({ email: mail.sender })
    head = await h.seedHeadCoach('s-head', 'head@example.test')
  })
  afterAll(async () => h.close())

  it('invites a coach by email and sends the link', async () => {
    const res = await invite(h, head.token, 'Priya.Nair@Example.test')
    expect(res.statusCode).toBe(201)
    const body = res.json<CreateBody>()
    expect(body.invitation).toMatchObject({ email: 'priya.nair@example.test', status: 'pending', invitedName: 'Priya Nair' })
    expect(body.delivery).toBe('email')
    expect(body.inviteLink).toBeUndefined()
    const email = lastEmail(mail.sent)
    expect(email.to).toBe('priya.nair@example.test')
    expect(email.subject).toContain('Iron Gym')
    expect(email.html).toContain('/accept-invite?token=')
    // The token is not stored: only its hash.
    expect(await h.count("select count(*)::int n from coach.invitations where token_hash = $1", [tokenFromEmail(lastEmail(mail.sent))])).toBe(0)
  })

  it('keeps a coach from inviting, and requires a valid body', async () => {
    const coachId = await h.seedUser('s-coach', 'coach@example.test')
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, coachId])
    const coach = await h.tokenFor('s-coach')
    expect((await invite(h, coach, 'x@example.test')).statusCode).toBe(403)
    expect((await h.post('/v1/coach/invitations', { firstName: 'A', lastName: 'B', email: 'not-an-email', role: 'coach' }, head.token)).statusCode).toBe(400)
    expect((await h.post('/v1/coach/invitations', { firstName: 'A', lastName: 'B', email: 'a@example.test', role: 'head_coach' }, head.token)).statusCode).toBe(400)
  })

  it('refuses a person already on the team and an invitation already pending', async () => {
    expect(h.errorCode(await invite(h, head.token, 'coach@example.test'))).toBe('ALREADY_MEMBER')
    expect(h.errorCode(await invite(h, head.token, 'priya.nair@example.test'))).toBe('ALREADY_INVITED')
  })

  it('refuses the 21st invitation in a day, and resends count toward the limit', async () => {
    const used = await h.count('select count(*)::int n from coach.invitation_sends where sent_by_user_id = $1', [head.userId])
    for (let i = used; i < 20; i++) expect((await invite(h, head.token, `bulk${i}@example.test`, 'Bulk', 'Person')).statusCode).toBe(201)
    const refused = await invite(h, head.token, 'one-too-many@example.test')
    expect(refused.statusCode).toBe(429)
    expect(h.errorCode(refused)).toBe('INVITE_LIMIT')
    const pending = h.only((await h.pglite.query<{ id: string }>("select id from coach.invitations where email = 'priya.nair@example.test'")).rows).id
    expect(h.errorCode(await h.post(`/v1/coach/invitations/${pending}/resend`, {}, head.token))).toBe('INVITE_LIMIT')
    // Sends older than a day stop counting.
    await h.pglite.query("update coach.invitation_sends set sent_at = now() - interval '25 hours'")
    expect((await invite(h, head.token, 'one-too-many@example.test')).statusCode).toBe(201)
  })
})

describe('accepting an invitation', () => {
  const mail = recordingEmail()
  let h: Harness
  let head: { userId: string; token: string; gymId: string }

  beforeAll(async () => {
    h = await createHarness({ email: mail.sender })
    head = await h.seedHeadCoach('s-head', 'head@example.test')
  })
  afterAll(async () => h.close())

  async function inviteAndGetToken(email: string) {
    const res = await invite(h, head.token, email)
    expect(res.statusCode).toBe(201)
    return { id: res.json<CreateBody>().invitation.id, linkToken: tokenFromEmail(lastEmail(mail.sent)) }
  }

  it('previews a valid link without signing in: gym, name, email and role only', async () => {
    const { linkToken } = await inviteAndGetToken('preview@example.test')
    const res = await h.get(`/v1/coach/invitations/preview?token=${linkToken}`)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ gymName: 'Iron Gym', invitedName: 'Priya Nair', email: 'preview@example.test', role: 'coach' })
    expect(res.body).not.toContain(linkToken)
  })

  it('gives the same answer to an unknown, malformed, used, cancelled or expired link as accepting does', async () => {
    expect(h.errorCode(await h.get(`/v1/coach/invitations/preview?token=${'x'.repeat(43)}`))).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.get('/v1/coach/invitations/preview?token=short'))).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.get('/v1/coach/invitations/preview'))).toBe('INVITE_INVALID')

    const used = await inviteAndGetToken('used-preview@example.test')
    await h.seedUser('s-used-preview', 'used-preview@example.test')
    expect((await h.post('/v1/coach/invitations/accept', { token: used.linkToken }, await h.tokenFor('s-used-preview'))).statusCode).toBe(200)
    expect(h.errorCode(await h.get(`/v1/coach/invitations/preview?token=${used.linkToken}`))).toBe('INVITE_INVALID')

    const cancelled = await inviteAndGetToken('cancelled-preview@example.test')
    await h.post(`/v1/coach/invitations/${cancelled.id}/cancel`, {}, head.token)
    expect(h.errorCode(await h.get(`/v1/coach/invitations/preview?token=${cancelled.linkToken}`))).toBe('INVITE_INVALID')

    const late = await inviteAndGetToken('late-preview@example.test')
    await h.pglite.query("update coach.invitations set expires_at = now() - interval '1 minute' where id = $1", [late.id])
    const expired = await h.get(`/v1/coach/invitations/preview?token=${late.linkToken}`)
    expect(expired.statusCode).toBe(410)
    expect(h.errorCode(expired)).toBe('INVITE_EXPIRED')
  })

  it('lets the invited person join the team as a coach by the link', async () => {
    const { linkToken } = await inviteAndGetToken('priya@example.test')
    const priyaId = await h.seedUser('s-priya', 'priya@example.test')
    const token = await h.tokenFor('s-priya')
    const res = await h.post('/v1/coach/invitations/accept', { token: linkToken }, token)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ team: { id: head.gymId, name: 'Iron Gym', role: 'coach' } })
    expect(await h.count("select count(*)::int n from coach.gym_members where user_id = $1 and role = 'coach' and status = 'active'", [priyaId])).toBe(1)
    expect(await h.count("select count(*)::int n from coach.invitations where email = 'priya@example.test' and status = 'accepted'")).toBe(1)
    // the name from the invitation becomes the coach's name
    const me = await h.get('/v1/coach/settings', token)
    expect(me.json<{ displayName: string }>().displayName).toBe('Priya Nair')
    // the head coach now sees her
    const team = (await h.get('/v1/coach/coaches', head.token)).json<{ coaches: Array<{ email: string; displayName: string | null; role: string }> }>().coaches
    expect(team.find((c) => c.email === 'priya@example.test')).toMatchObject({ role: 'coach', displayName: 'Priya Nair' })
    // the link works only once
    expect(h.errorCode(await h.post('/v1/coach/invitations/accept', { token: linkToken }, token))).toBe('INVITE_INVALID')
  })

  it('treats an account with a different email like an unknown invitation', async () => {
    const { linkToken } = await inviteAndGetToken('right-person@example.test')
    await h.seedUser('s-wrong', 'wrong-person@example.test')
    const res = await h.post('/v1/coach/invitations/accept', { token: linkToken }, await h.tokenFor('s-wrong'))
    expect(res.statusCode).toBe(400)
    expect(h.errorCode(res)).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.post('/v1/coach/invitations/accept', { token: 'x'.repeat(43) }, await h.tokenFor('s-wrong')))).toBe('INVITE_INVALID')
  })

  it('refuses an expired invitation, and a resend makes it usable again', async () => {
    const { id, linkToken } = await inviteAndGetToken('late@example.test')
    await h.seedUser('s-late', 'late@example.test')
    const token = await h.tokenFor('s-late')
    await h.pglite.query("update coach.invitations set expires_at = now() - interval '1 minute' where id = $1", [id])
    const refused = await h.post('/v1/coach/invitations/accept', { token: linkToken }, token)
    expect(refused.statusCode).toBe(410)
    expect(h.errorCode(refused)).toBe('INVITE_EXPIRED')
    expect(await h.count("select count(*)::int n from coach.gym_members where user_id = (select id from app.users where email = 'late@example.test')")).toBe(0)

    const listed = (await h.get('/v1/coach/invitations', head.token)).json<{ invitations: Array<{ id: string; status: string }> }>().invitations
    expect(listed.find((i) => i.id === id)?.status).toBe('expired')

    expect((await h.post(`/v1/coach/invitations/${id}/resend`, {}, head.token)).statusCode).toBe(200)
    const fresh = tokenFromEmail(lastEmail(mail.sent))
    expect(fresh).not.toBe(linkToken)
    // the old link no longer works, the new one does
    expect(h.errorCode(await h.post('/v1/coach/invitations/accept', { token: linkToken }, token))).toBe('INVITE_INVALID')
    expect((await h.post('/v1/coach/invitations/accept', { token: fresh }, token)).statusCode).toBe(200)
  })

  it('refuses a cancelled invitation', async () => {
    const { id, linkToken } = await inviteAndGetToken('cancelled@example.test')
    await h.seedUser('s-cancelled', 'cancelled@example.test')
    expect((await h.post(`/v1/coach/invitations/${id}/cancel`, {}, head.token)).statusCode).toBe(200)
    expect(h.errorCode(await h.post('/v1/coach/invitations/accept', { token: linkToken }, await h.tokenFor('s-cancelled')))).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.post(`/v1/coach/invitations/${id}/cancel`, {}, head.token))).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.post(`/v1/coach/invitations/${id}/resend`, {}, head.token))).toBe('INVITE_INVALID')
  })

  it('shows the in-app pending invitation and accepts it by id', async () => {
    const { id } = await inviteAndGetToken('inapp@example.test')
    await h.seedUser('s-inapp', 'inapp@example.test')
    const token = await h.tokenFor('s-inapp')
    const mine = (await h.get('/v1/coach/invitations/mine', token)).json<{ invitations: Array<{ id: string; teamName: string }> }>().invitations
    expect(mine).toEqual([expect.objectContaining({ id, teamName: 'Iron Gym' })])
    // somebody else sees none
    await h.seedUser('s-nosy', 'nosy@example.test')
    expect((await h.get('/v1/coach/invitations/mine', await h.tokenFor('s-nosy'))).json<{ invitations: unknown[] }>().invitations).toHaveLength(0)
    expect((await h.post('/v1/coach/invitations/accept', { invitationId: id }, await h.tokenFor('s-nosy'))).statusCode).toBe(400)
    expect((await h.post('/v1/coach/invitations/accept', { invitationId: id }, token)).statusCode).toBe(200)
    expect((await h.get('/v1/coach/invitations/mine', token)).json<{ invitations: unknown[] }>().invitations).toHaveLength(0)
  })

  it('refuses at once to invite someone who already has a team (CW-ADR-052, AC-6)', async () => {
    await h.seedHeadCoach('s-other-head', 'otherhead@example.test', 'Other Gym')
    const res = await invite(h, head.token, 'otherhead@example.test')
    expect(res.statusCode).toBe(409)
    expect(h.errorCode(res)).toBe('MEMBER_OF_ANOTHER_GYM')
  })

  it('keeps someone who joined another team after being invited from joining this one too', async () => {
    const { linkToken } = await inviteAndGetToken('joined.elsewhere@example.test')
    await h.seedHeadCoach('s-elsewhere', 'joined.elsewhere@example.test', 'Late Gym')
    const res = await h.post('/v1/coach/invitations/accept', { token: linkToken }, await h.tokenFor('s-elsewhere'))
    expect(h.errorCode(res)).toBe('ALREADY_IN_TEAM')
  })

  it('keeps one team from seeing or cancelling another team\'s invitations', async () => {
    const { id } = await inviteAndGetToken('guarded@example.test')
    const other = await h.seedHeadCoach('s-rival', 'rival@example.test', 'Rival Gym')
    expect(h.errorCode(await h.post(`/v1/coach/invitations/${id}/cancel`, {}, other.token))).toBe('INVITE_INVALID')
    expect(h.errorCode(await h.post(`/v1/coach/invitations/${id}/resend`, {}, other.token))).toBe('NOT_FOUND')
    const theirs = (await h.get('/v1/coach/invitations', other.token)).json<{ invitations: unknown[] }>().invitations
    expect(theirs).toHaveLength(0)
  })
})

describe('the public link preview', () => {
  it('is rate limited, so it cannot be used to guess links', async () => {
    const h = await createHarness({ email: null })
    const codes: number[] = []
    for (let i = 0; i < 32; i++) codes.push((await h.get(`/v1/coach/invitations/preview?token=${'a'.repeat(20 + (i % 5))}`)).statusCode)
    await h.close()
    expect(codes.slice(0, 30).every((c) => c === 400)).toBe(true)
    expect(codes[31]).toBe(429)
  })
})

describe('delivery without or with a failing email service', () => {
  it('hands the head coach the link when no email service is set up', async () => {
    const h = await createHarness({ email: null })
    const head = await h.seedHeadCoach('s-head', 'head@example.test')
    const body = (await invite(h, head.token, 'nolink@example.test')).json<CreateBody>()
    expect(body.delivery).toBe('link')
    expect(body.inviteLink).toMatch(/^https:\/\/coach\.example\.test\/accept-invite\?token=[A-Za-z0-9_-]{40,}$/)
    await h.close()
  })

  it('keeps the invitation and hands over the link when sending fails', async () => {
    const h = await createHarness({ email: recordingEmail({ failWith: true }).sender })
    const head = await h.seedHeadCoach('s-head', 'head@example.test')
    const res = await invite(h, head.token, 'failing@example.test')
    expect(res.statusCode).toBe(201)
    expect(res.json<CreateBody>()).toMatchObject({ delivery: 'failed' })
    expect(res.json<CreateBody>().inviteLink).toContain('/accept-invite?token=')
    await h.close()
  })
})
