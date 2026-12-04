import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isTouchpointAction } from '../src/compliance/touchpoints.ts'
import { createHarness, type Harness } from './harness.ts'

// D07.2: comments, private notes and reactions on one calendar workout (calendar-conversation.ts).

type Comment = { id: string; body: string; visibility: string; mine: boolean; exerciseId: string | null; exerciseName: string | null; author: { fromClient: boolean } | null }
type Conversation = {
  comments: Comment[]
  reactions: Array<{ reaction: string; count: number; mine: boolean }>
  exerciseReactions: Array<{ exerciseId: string; reactions: Array<{ reaction: string; count: number; mine: boolean }> }>
}

describe('calendar conversation', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let aisha: string
  let workout: string
  let rest: string

  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  const url = (id = workout, client = aisha) => `/v1/coach/clients/${client}/calendar/${id}/conversation`
  const read = async (token = neha.token) => (await h.get(url(), token)).json<Conversation>()
  const audits = (action: string) => h.count('select count(*)::int as n from coach.audit_log where action = $1', [action])

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    neha = await addCoach('c-neha')
    arjun = await addCoach('c-arjun')
    aisha = await h.seedUser('c-aisha', 'c-aisha@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, aisha])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, neha.userId, aisha])
    const ids = await h.pglite.query<{ id: string }>(
      `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title) values
         ($1, $2, '2027-06-01', 'workout', 'Upper A'), ($1, $2, '2027-06-02', 'rest', 'Rest day') returning id::text as id`,
      [head.gymId, aisha],
    )
    workout = (ids.rows[0] as { id: string }).id
    rest = (ids.rows[1] as { id: string }).id
  })
  afterAll(async () => h.close())

  it('starts empty, with the six reactions at zero', async () => {
    const res = await h.get(url(), neha.token)
    expect(res.statusCode).toBe(200)
    const body = res.json<Conversation>()
    expect(body.comments).toEqual([])
    expect(body.reactions.map((r) => r.reaction)).toEqual(['thumbs_up', 'thumbs_down', 'strong', 'fire', 'love', 'celebrate'])
    expect(body.reactions.every((r) => r.count === 0 && !r.mine)).toBe(true)
  })

  it('adds a comment the client sees and a private note, in order, marking which are mine', async () => {
    const made = await h.post(`${url()}/comments`, { body: '  Great bar speed  ', visibility: 'client' }, neha.token)
    expect(made.statusCode).toBe(201)
    expect(made.json<{ comment: Comment }>().comment).toMatchObject({ body: 'Great bar speed', visibility: 'client', mine: true })
    await h.post(`${url()}/comments`, { body: 'Watch her shoulder', visibility: 'private' }, neha.token)
    const mine = await read()
    expect(mine.comments.map((c) => [c.body, c.visibility])).toEqual([
      ['Great bar speed', 'client'],
      ['Watch her shoulder', 'private'],
    ])
    // the head coach reads the same thread; none of it is "mine" for them
    const theirs = (await h.get(url(), head.token)).json<Conversation>()
    expect(theirs.comments).toHaveLength(2)
    expect(theirs.comments.every((c) => !c.mine)).toBe(true)
  })

  it('counts a comment and a reaction as touchpoints but not a private note, and never stores the text', async () => {
    expect(isTouchpointAction('comment.add')).toBe(true)
    expect(isTouchpointAction('reaction.add')).toBe(true)
    expect(isTouchpointAction('activity.note.add')).toBe(false)
    expect(isTouchpointAction('activity.comment.remove')).toBe(false)
    expect(await audits('comment.add')).toBe(1)
    expect(await audits('activity.note.add')).toBe(1)
    const all = JSON.stringify((await h.pglite.query('select after from coach.audit_log')).rows)
    expect(all).not.toContain('bar speed')
    expect(all).not.toContain('shoulder')
  })

  it('toggles a reaction on and off and counts it as a touchpoint only when added', async () => {
    const on = await h.post(`${url()}/reactions`, { reaction: 'fire' }, neha.token)
    expect(on.statusCode).toBe(200)
    expect(on.json<Conversation>().reactions.find((r) => r.reaction === 'fire')).toMatchObject({ count: 1, mine: true })
    await h.post(`${url()}/reactions`, { reaction: 'fire' }, head.token)
    expect((await read()).reactions.find((r) => r.reaction === 'fire')).toMatchObject({ count: 2, mine: true })
    const off = await h.post(`${url()}/reactions`, { reaction: 'fire' }, neha.token)
    expect(off.json<Conversation>().reactions.find((r) => r.reaction === 'fire')).toMatchObject({ count: 1, mine: false })
    expect(await audits('reaction.add')).toBe(2)
    expect((await h.post(`${url()}/reactions`, { reaction: 'nope' }, neha.token)).statusCode).toBe(400)
  })

  it('tags a comment with an exercise of the workout, shows its name, and refuses an exercise of another workout', async () => {
    const mk = async (activity: string, name: string) =>
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name, label) values ($1, $2, 5, 'x', $3, 'A') returning id::text as id",
          [head.gymId, activity, name],
        )
      ).rows[0]?.id as string
    const mine = await mk(workout, 'Back squat')
    const other = await mk(rest, 'Deadlift')
    const made = await h.post(`${url()}/comments`, { body: 'How did the last set feel?', visibility: 'client', exerciseId: mine }, neha.token)
    expect(made.statusCode).toBe(201)
    expect(made.json<{ comment: { exerciseId: string; exerciseName: string } }>().comment).toMatchObject({ exerciseId: mine, exerciseName: 'Back squat' })
    const listed = (await read()).comments.find((c) => c.body === 'How did the last set feel?')
    expect(listed).toMatchObject({ exerciseId: mine, exerciseName: 'Back squat' })
    // a comment without a tag has none
    expect((await read()).comments.find((c) => c.exerciseId === null)).toBeDefined()
    expect((await h.post(`${url()}/comments`, { body: 'x', visibility: 'client', exerciseId: other }, neha.token)).statusCode).toBe(404)
    expect((await h.post(`${url()}/comments`, { body: 'x', visibility: 'client', exerciseId: 'nope' }, neha.token)).statusCode).toBe(400)
  })

  it('reacts to one exercise, keeps it apart from the workout reactions, and refuses an exercise of another workout', async () => {
    const mk = async (activity: string) =>
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name, label) values ($1, $2, 0, 'x', 'Bench', 'A') returning id::text as id",
          [head.gymId, activity],
        )
      ).rows[0]?.id as string
    const mine = await mk(workout)
    const other = await mk(rest)
    const before = (await read()).reactions.find((r) => r.reaction === 'love')?.count
    const on = await h.post(`${url()}/reactions`, { reaction: 'love', exerciseId: mine }, neha.token)
    expect(on.statusCode).toBe(200)
    const body = on.json<Conversation>()
    expect(body.exerciseReactions).toHaveLength(1)
    expect(body.exerciseReactions[0]?.exerciseId).toBe(mine)
    expect(body.exerciseReactions[0]?.reactions.find((r) => r.reaction === 'love')).toMatchObject({ count: 1, mine: true })
    // the workout's own reactions did not move
    expect(body.reactions.find((r) => r.reaction === 'love')?.count).toBe(before)
    // the same call again takes it off, and the exercise drops out of the list
    const off = await h.post(`${url()}/reactions`, { reaction: 'love', exerciseId: mine }, neha.token)
    expect(off.json<Conversation>().exerciseReactions).toEqual([])
    // an exercise that belongs to another workout is not found, and a bad id is refused
    expect((await h.post(`${url()}/reactions`, { reaction: 'love', exerciseId: other }, neha.token)).statusCode).toBe(404)
    expect((await h.post(`${url()}/reactions`, { reaction: 'love', exerciseId: 'nope' }, neha.token)).statusCode).toBe(400)
  })

  it('lets the author or the head coach delete a comment, and nobody else', async () => {
    const made = (await h.post(`${url()}/comments`, { body: 'Temp', visibility: 'client' }, neha.token)).json<{ comment: Comment }>().comment
    const del = (token: string) => h.del(`${url()}/comments/${made.id}`, token)
    expect((await del(arjun.token)).statusCode).toBe(404) // another coach cannot even reach this client
    expect((await del(neha.token)).statusCode).toBe(204)
    const second = (await h.post(`${url()}/comments`, { body: 'Temp 2', visibility: 'client' }, neha.token)).json<{ comment: Comment }>().comment
    expect((await h.del(`${url()}/comments/${second.id}`, head.token)).statusCode).toBe(204)
    expect((await h.del(`${url()}/comments/${second.id}`, neha.token)).statusCode).toBe(404)
  })

  it('refuses empty or too long text and a rest day, and answers 404 for another coach or a bad id', async () => {
    const send = (payload: object, id = workout, token = neha.token) => h.post(`${url(id)}/comments`, payload, token)
    expect((await send({ body: '   ', visibility: 'client' })).statusCode).toBe(400)
    expect((await send({ body: 'x'.repeat(2001), visibility: 'client' })).statusCode).toBe(400)
    expect((await send({ body: 'hi', visibility: 'everyone' })).statusCode).toBe(400)
    expect((await send({ body: 'hi', visibility: 'client' }, rest)).statusCode).toBe(404)
    expect((await send({ body: 'hi', visibility: 'client' }, workout, arjun.token)).statusCode).toBe(404)
    expect((await h.get(url('not-an-id'), neha.token)).statusCode).toBe(404)
  })

  it('keeps an archived client read-only', async () => {
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [aisha])
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [aisha])
    expect((await h.get(url(), neha.token)).statusCode).toBe(200)
    const res = await h.post(`${url()}/comments`, { body: 'hi', visibility: 'client' }, neha.token)
    expect(res.statusCode).toBe(409)
    expect(h.errorCode(res)).toBe('CLIENT_ARCHIVED')
    expect((await h.post(`${url()}/reactions`, { reaction: 'love' }, neha.token)).statusCode).toBe(409)
  })
})
