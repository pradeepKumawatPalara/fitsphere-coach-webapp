import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, WEB_ORIGIN, type Harness } from './harness.ts'

// CW-D-53: the coach web app's live thread stream (api/src/routes/calendar-thread-events.ts). It carries only a hint that a
// thread changed, never message text. Timings are shrunk for the test. Synthetic data only.

describe('thread events (server-sent events)', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let aisha: string
  let workout: string

  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  const events = (body: string) =>
    body
      .split('\n\n')
      .map((block) => block.trim())
      .filter((block) => /^event: /m.test(block))
      .map((block) => {
        const name = /^event: (.+)$/m.exec(block)?.[1] ?? ''
        const data = /^data: (.+)$/m.exec(block)?.[1]
        return { name, data: data ? (JSON.parse(data) as Record<string, string>) : {} }
      })
  const stream = (token: string, client = aisha) => h.app.inject({ method: 'GET', url: `/v1/coach/clients/${client}/thread-events`, headers: { authorization: `Bearer ${token}`, origin: WEB_ORIGIN } })
  const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const conv = `/v1/coach/clients/${'{c}'}/calendar/`
  const url = (id = workout) => `${conv.replace('{c}', aisha)}${id}/conversation`

  beforeAll(async () => {
    h = await createHarness({ threadStream: { pollMs: 30, heartbeatMs: 50, maxMs: 900, maxPerUser: 2 } })
    head = await h.seedHeadCoach('s-head', 'head@example.test')
    neha = await addCoach('s-neha')
    arjun = await addCoach('s-arjun')
    aisha = await h.seedUser('s-aisha', 's-aisha@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, aisha])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, neha.userId, aisha])
    const made = await h.pglite.query<{ id: string }>(
      `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, published_at) values ($1, $2, '2027-06-01', 'workout', 'Upper A', now()) returning id::text as id`,
      [head.gymId, aisha],
    )
    workout = (made.rows[0] as { id: string }).id
  }, 120_000)
  afterAll(async () => h.close())

  it('needs a signed-in coach, and gives another coach\'s client the same 404 as an unknown one', async () => {
    expect((await h.get(`/v1/coach/clients/${aisha}/thread-events`)).statusCode).toBe(401)
    const other = await stream(arjun.token)
    const unknown = await stream(arjun.token, '00000000-0000-4000-8000-000000000999')
    expect(other.statusCode).toBe(404)
    expect(unknown.statusCode).toBe(404)
    expect(other.json()).toEqual(unknown.json())
    expect((await stream(neha.token, 'not-a-uuid')).statusCode).toBe(404)
  })

  it('opens with ready, ends itself with reconnect, sends heartbeats and keeps the CORS header', async () => {
    const res = await stream(neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/event-stream')
    expect(res.headers['cache-control']).toContain('no-cache')
    expect(res.headers['access-control-allow-origin']).toBe(WEB_ORIGIN)
    const names = events(res.body).map((e) => e.name)
    expect(names[0]).toBe('ready')
    expect(names[names.length - 1]).toBe('reconnect')
    expect(res.body).toContain(': heartbeat')
  })

  it('says changed for a comment, a private note, a reaction and a deletion, and never carries the text', async () => {
    const running = stream(neha.token)
    await later(200)
    const made = await h.post(`${url()}/comments`, { body: 'Visible to the client', visibility: 'client' }, neha.token)
    expect(made.statusCode).toBe(201)
    await later(120)
    await h.post(`${url()}/comments`, { body: 'Secret coach note', visibility: 'private' }, neha.token)
    await later(120)
    expect((await h.post(`${url()}/reactions`, { reaction: 'fire' }, neha.token)).statusCode).toBe(200)
    await later(120)
    const commentId = made.json<{ comment: { id: string } }>().comment.id
    expect((await h.del(`${url()}/comments/${commentId}`, neha.token)).statusCode).toBe(204)
    const res = await running
    const list = events(res.body)
    expect(list[0]?.name).toBe('ready')
    const changed = list.filter((e) => e.name === 'changed')
    expect(changed.length).toBeGreaterThanOrEqual(4)
    const seqs = changed.map((e) => Number(e.data.seq))
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b)) // only ever up
    expect(new Set(seqs).size).toBe(seqs.length)
    expect(res.body).not.toContain('Visible to the client')
    expect(res.body).not.toContain('Secret coach note')
  })

  it('shows the head coach any client, and stays quiet while nothing changes', async () => {
    const res = await stream(head.token)
    expect(res.statusCode).toBe(200)
    expect(events(res.body).map((e) => e.name)).toEqual(['ready', 'reconnect'])
  })

  it('closes the stream when the coach loses the client', async () => {
    const running = stream(neha.token)
    await later(200)
    await h.pglite.query('update coach.client_links set coach_user_id = $1 where client_user_id = $2', [arjun.userId, aisha])
    const res = await running
    const names = events(res.body).map((e) => e.name)
    expect(names).toContain('closed')
    expect(names).not.toContain('reconnect')
    await h.pglite.query('update coach.client_links set coach_user_id = $1 where client_user_id = $2', [neha.userId, aisha])
  })

  it('allows only a few streams at a time for one person', async () => {
    const a = stream(neha.token)
    const b = stream(neha.token)
    await later(150)
    const third = await stream(neha.token)
    expect(third.statusCode).toBe(429)
    expect(third.json<{ error: { code: string } }>().error.code).toBe('RATE_LIMITED')
    await Promise.all([a, b])
    // once they have ended, a new one is allowed
    expect((await stream(neha.token)).statusCode).toBe(200)
  })
})
