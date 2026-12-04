import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHarness, only, type Harness } from './harness.ts'

// CW-D-52, migration 0031: the client's side of a workout's thread. This is the contract the FitSphere client app is
// built against (docs/specs/D07.10-thread-client-team-brief.md). Synthetic data only.

type Message = {
  id: string
  from: 'coach' | 'me'
  authorName: string | null
  body: string
  createdAt: string
  editedAt: string | null
  exerciseId: string | null
  clientMessageId: string | null
}
type Reaction = { reaction: string; count: number; mine: boolean; fromCoach: boolean }
type Thread = {
  contract: number
  version: string
  workoutId: string
  coach: { name: string | null } | null
  canPost: boolean
  messages: Message[]
  reactions: { workout: Reaction[]; exercises: Array<{ exerciseId: string; reactions: Reaction[] }> }
}
type Posted = { message: Message; version: string }

describe('client thread (migration 0031)', () => {
  let h: Harness
  let head: { userId: string; gymId: string }
  let neha: string
  let aisha: string
  let dev: string
  let workout: string
  let exercise: string
  let draft: string
  let rest: string
  let old: string
  let devWorkout: string
  let otherExercise: string
  const sent: Array<{ payload: Record<string, unknown>; event: string; topic: string; private: boolean }> = []

  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)
  const read = async (client = aisha, id = workout, after: string | null = null) =>
    only(await q<{ t: Thread }>('select coach.client_conversation_v1($1, $2, $3) as t', [client, id, after])).t
  const version = async (client = aisha) => only(await q<{ v: string }>('select coach.client_conversation_version_v1($1) as v', [client])).v
  const post = async (body: string, extra: { client?: string; id?: string; exercise?: string | null; mid?: string | null } = {}) =>
    only(
      await q<{ p: Posted }>('select coach.client_post_comment_v1($1, $2, $3, $4, $5) as p', [
        extra.client ?? aisha,
        extra.id ?? workout,
        body,
        extra.exercise ?? null,
        extra.mid ?? null,
      ]),
    ).p
  const coachSays = (body: string, visibility: 'client' | 'private' = 'client') =>
    q('insert into coach.activity_comments (gym_id, activity_id, author_user_id, body, visibility) values ($1, $2, $3, $4, $5)', [head.gymId, workout, neha, body, visibility])
  const events = () => sent.map((s) => s.event)
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

  async function addClient(subject: string) {
    const id = await h.seedUser(subject, `${subject}@example.test`)
    await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, id])
    await q('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, neha, id])
    return id
  }
  async function addWorkout(client: string, type: 'workout' | 'rest', daysFromToday: number, published: boolean, title = 'W') {
    return only(
      await q<{ id: string }>(
        `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, published_at)
         values ($1, $2, ((now() at time zone 'Asia/Kolkata')::date + $3::int), $4, $5, 0, ${published ? 'now()' : 'null'}) returning id::text as id`,
        [head.gymId, client, daysFromToday, type, title],
      ),
    ).id
  }
  async function addExercise(activity: string) {
    return only(
      await q<{ id: string }>(
        "insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name, label) values ($1, $2, 0, 'x', 'Bench', 'A') returning id::text as id",
        [head.gymId, activity],
      ),
    ).id
  }

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('t-head', 'head@example.test')
    neha = await h.seedUser('t-neha', 'neha@example.test')
    await q("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, neha])
    await q("insert into coach.member_profiles (user_id, display_name) values ($1, 'Neha')", [neha])
    aisha = await addClient('t-aisha')
    dev = await addClient('t-dev')
    workout = await addWorkout(aisha, 'workout', 0, true, 'Upper A')
    exercise = await addExercise(workout)
    draft = await addWorkout(aisha, 'workout', 1, false, 'Draft')
    rest = await addWorkout(aisha, 'rest', 2, true, 'Rest')
    old = await addWorkout(aisha, 'workout', -121, true, 'Old')
    devWorkout = await addWorkout(dev, 'workout', 0, true, 'Dev upper')
    otherExercise = await addExercise(devWorkout)
    // a stand-in for Supabase Realtime, which the test database does not have
    await q('create schema realtime')
    await q('create table realtime.sent (payload jsonb, event text, topic text, private boolean)')
    await q(`create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
             language sql as $$ insert into realtime.sent values (payload, event, topic, private) $$`)
  }, 120_000)
  afterAll(async () => {
    await h.close()
  })
  const drain = async () => {
    const rows = await q<{ payload: Record<string, unknown>; event: string; topic: string; private: boolean }>('select * from realtime.sent')
    sent.length = 0
    sent.push(...rows)
    await q('delete from realtime.sent')
  }

  describe('reading', () => {
    it('starts empty for a client with a thread they may use', async () => {
      const t = await read()
      expect(t).toMatchObject({ contract: 1, workoutId: workout, canPost: true, coach: { name: 'Neha' }, messages: [] })
      expect(t.version).toBe('0')
      expect(t.reactions.workout.map((r) => r.reaction)).toEqual(['thumbs_up', 'thumbs_down', 'strong', 'fire', 'love', 'celebrate'])
      expect(t.reactions.workout.every((r) => r.count === 0 && !r.mine && !r.fromCoach)).toBe(true)
      expect(t.reactions.exercises).toEqual([])
    })

    it('gives the same empty answer for a draft, a rest day, an old workout, another client\'s workout and an unknown id', async () => {
      const empty = { contract: 1, version: '0', coach: null, canPost: false, messages: [] }
      for (const id of [draft, rest, old, devWorkout, uuid(9)]) {
        expect(await read(aisha, id)).toMatchObject(empty)
      }
    })

    it('shows the coach\'s comment with the coach\'s name, never a private note, oldest first', async () => {
      await coachSays('Great bar speed on sets 1 and 2.')
      await coachSays('Check the shoulder on Thursday.', 'private')
      const t = await read()
      expect(t.messages).toHaveLength(1)
      expect(t.messages[0]).toMatchObject({ from: 'coach', authorName: 'Neha', body: 'Great bar speed on sets 1 and 2.', editedAt: null, exerciseId: null, clientMessageId: null })
      expect(JSON.stringify(t)).not.toContain('shoulder')
      expect(JSON.stringify(t)).not.toContain(neha) // no author id
      expect(JSON.stringify(t)).not.toContain(head.gymId)
    })

    it('gives the empty answer when the client is archived, the link ended, or training is off', async () => {
      const c = await addClient('t-state')
      const w = await addWorkout(c, 'workout', 0, true)
      expect((await read(c, w)).canPost).toBe(true)
      await q('update coach.gym_clients set training_enabled = false where client_user_id = $1', [c])
      expect((await read(c, w)).canPost).toBe(false)
      await q('update coach.gym_clients set training_enabled = true where client_user_id = $1', [c])
      await q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [c])
      expect((await read(c, w)).canPost).toBe(false)
      await q("update coach.client_links set status = 'active', ended_at = null, end_reason = null where client_user_id = $1", [c])
      await q("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [c])
      expect((await read(c, w)).canPost).toBe(false)
    })

    it('has no name for a coach who has left the team', async () => {
      const gone = await h.seedUser('t-gone', 'gone@example.test')
      await q("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, gone])
      await q("insert into coach.member_profiles (user_id, display_name) values ($1, 'Gone Coach')", [gone])
      await q('insert into coach.activity_comments (gym_id, activity_id, author_user_id, body) values ($1, $2, $3, $4)', [head.gymId, workout, gone, 'Bye'])
      expect((await read()).messages.find((m) => m.body === 'Bye')?.authorName).toBe('Gone Coach')
      await q("update coach.gym_members set status = 'deactivated', deactivated_at = now() where user_id = $1", [gone])
      expect((await read()).messages.find((m) => m.body === 'Bye')?.authorName).toBeNull()
      await q('delete from coach.activity_comments where body = $1', ['Bye'])
    })

    it('requires a client and a workout', async () => {
      await expect(q('select coach.client_conversation_v1(null, $1)', [workout])).rejects.toThrow(/required/)
      await expect(q('select coach.client_conversation_v1($1, null)', [aisha])).rejects.toThrow(/required/)
    })
  })

  describe('posting', () => {
    it('stores the reply as the client\'s own, and the coach sees it with the client as author', async () => {
      const made = await post('  Thanks! Can I go up to 65 kg next week?  ', { exercise, mid: uuid(1) })
      expect(made.message).toMatchObject({ from: 'me', authorName: null, body: 'Thanks! Can I go up to 65 kg next week?', exerciseId: exercise, clientMessageId: uuid(1) })
      expect(Number(made.version)).toBeGreaterThan(0)
      const t = await read()
      expect(t.messages.map((m) => m.from)).toEqual(['coach', 'me'])
      expect(t.version).toBe(made.version)
      const row = only(await q<{ author_user_id: string; visibility: string; gym_id: string }>('select author_user_id, visibility, gym_id from coach.activity_comments where id = $1', [made.message.id]))
      expect(row).toEqual({ author_user_id: aisha, visibility: 'client', gym_id: head.gymId })
    })

    it('is not a touchpoint: no audit row is written for a client\'s message', async () => {
      expect(await h.count("select count(*)::int as n from coach.audit_log where action like 'comment.%' or action like 'activity.%'")).toBe(0)
    })

    it('returns the first message for a retry with the same id, and stores it once', async () => {
      const first = await post('Retry me', { mid: uuid(2) })
      const again = await post('Retry me', { mid: uuid(2) })
      expect(again.message.id).toBe(first.message.id)
      expect(await h.count("select count(*)::int as n from coach.activity_comments where body = 'Retry me'")).toBe(1)
    })

    it('refuses the same id on another workout', async () => {
      const w2 = await addWorkout(aisha, 'workout', -1, true)
      await expect(post('Retry me', { mid: uuid(2), id: w2 })).rejects.toThrow(/VALIDATION_FAILED/)
    })

    it('checks the text and the exercise', async () => {
      await expect(post('   ')).rejects.toThrow(/VALIDATION_FAILED/)
      await expect(post('x'.repeat(2001))).rejects.toThrow(/VALIDATION_FAILED/)
      expect((await post('x'.repeat(2000))).message.body).toHaveLength(2000)
      await expect(post('About another client\'s exercise', { exercise: otherExercise })).rejects.toThrow(/VALIDATION_FAILED/)
      await expect(q('select coach.client_post_comment_v1(null, $1, $2)', [workout, 'hi'])).rejects.toThrow(/VALIDATION_FAILED/)
    })

    it('says NOT_FOUND for a draft, a rest day, an old workout and another client\'s workout', async () => {
      for (const id of [draft, rest, old, devWorkout, uuid(9)]) {
        await expect(post('hello', { id })).rejects.toThrow(/NOT_FOUND/)
      }
    })

    it('says NOT_LINKED, ARCHIVED and TRAINING_OFF', async () => {
      const c = await addClient('t-refused')
      const w = await addWorkout(c, 'workout', 0, true)
      await q('update coach.gym_clients set training_enabled = false where client_user_id = $1', [c])
      await expect(post('hello', { client: c, id: w })).rejects.toThrow(/TRAINING_OFF/)
      await q('update coach.gym_clients set training_enabled = true where client_user_id = $1', [c])
      await q("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [c])
      await expect(post('hello', { client: c, id: w })).rejects.toThrow(/ARCHIVED/)
      await q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [c])
      await expect(post('hello', { client: c, id: w })).rejects.toThrow(/NOT_LINKED/)
    })

    it('limits a client to 20 messages an hour, and still answers a retry', async () => {
      const c = await addClient('t-limit')
      const w = await addWorkout(c, 'workout', 0, true)
      for (let i = 0; i < 20; i++) await post(`m${i}`, { client: c, id: w, mid: uuid(100 + i) })
      await expect(post('one too many', { client: c, id: w, mid: uuid(200) })).rejects.toThrow(/RATE_LIMITED/)
      expect((await post('m3', { client: c, id: w, mid: uuid(103) })).message.body).toBe('m3')
      // an hour later the limit is gone
      await q("update coach.activity_comments set created_at = now() - interval '2 hours' where author_user_id = $1", [c])
      expect((await post('fresh', { client: c, id: w, mid: uuid(201) })).message.body).toBe('fresh')
    })
  })

  describe('catching up and the version', () => {
    it('gives only the messages after a given one, and the whole thread for an id it does not know', async () => {
      const w = await addWorkout(aisha, 'workout', 3, true)
      const a = (await post('one', { id: w })).message
      await post('two', { id: w })
      await post('three', { id: w })
      expect((await read(aisha, w, a.id)).messages.map((m) => m.body)).toEqual(['two', 'three'])
      expect((await read(aisha, w, null)).messages.map((m) => m.body)).toEqual(['one', 'two', 'three'])
      expect((await read(aisha, w, uuid(77))).messages.map((m) => m.body)).toEqual(['one', 'two', 'three'])
      expect((await read(aisha, w, exercise)).messages).toHaveLength(3) // an id of another kind of row
    })

    it('is 0 without an active link and rises only for what the client may see', async () => {
      const c = await addClient('t-version')
      const w = await addWorkout(c, 'workout', 0, true)
      expect(await version(c)).toBe('0')
      const base = Number(await version(c))
      await q('insert into coach.activity_comments (gym_id, activity_id, author_user_id, body, visibility) values ($1, $2, $3, $4, $5)', [head.gymId, w, neha, 'private', 'private'])
      expect(Number(await version(c))).toBe(base)
      await q('insert into coach.activity_comments (gym_id, activity_id, author_user_id, body) values ($1, $2, $3, $4)', [head.gymId, w, neha, 'visible'])
      const afterComment = Number(await version(c))
      expect(afterComment).toBe(base + 1)
      await q("insert into coach.activity_reactions (gym_id, activity_id, author_user_id, reaction) values ($1, $2, $3, 'fire')", [head.gymId, w, neha])
      expect(Number(await version(c))).toBe(afterComment + 1)
      await q('delete from coach.activity_comments where body = $1 and activity_id = $2', ['visible', w])
      expect(Number(await version(c))).toBe(afterComment + 2)
      await q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [c])
      expect(await version(c)).toBe('0')
    })

    it('shows the coach\'s reactions on the workout and on an exercise', async () => {
      await q("insert into coach.activity_reactions (gym_id, activity_id, author_user_id, reaction) values ($1, $2, $3, 'thumbs_up')", [head.gymId, workout, neha])
      await q("insert into coach.activity_reactions (gym_id, activity_id, workout_exercise_id, author_user_id, reaction) values ($1, $2, $3, $4, 'fire')", [head.gymId, workout, exercise, neha])
      const t = await read()
      expect(t.reactions.workout.find((r) => r.reaction === 'thumbs_up')).toEqual({ reaction: 'thumbs_up', count: 1, mine: false, fromCoach: true })
      expect(t.reactions.workout.find((r) => r.reaction === 'fire')?.count).toBe(0)
      const ex = only(t.reactions.exercises)
      expect(ex.exerciseId).toBe(exercise)
      expect(ex.reactions.find((r) => r.reaction === 'fire')).toEqual({ reaction: 'fire', count: 1, mine: false, fromCoach: true })
    })
  })

  describe('live events on plan:<client id> (the message itself)', () => {
    it('sends message_added with the message when the coach comments, and nothing for a private note', async () => {
      await drain()
      await coachSays('Live one')
      await coachSays('Secret', 'private')
      await drain()
      const added = sent.filter((s) => s.event === 'message_added')
      expect(added).toHaveLength(1)
      const ev = only(added)
      expect(ev.topic).toBe(`plan:${aisha}`)
      expect(ev.private).toBe(true)
      expect(ev.payload).toMatchObject({ event: 'message_added', workoutId: workout })
      expect(ev.payload.message).toMatchObject({ from: 'coach', authorName: 'Neha', body: 'Live one' })
      expect(typeof ev.payload.version).toBe('string')
      expect(JSON.stringify(sent)).not.toContain('Secret')
    })

    it('sends message_added for the client\'s own reply too, so the phone can match it by clientMessageId', async () => {
      await drain()
      const made = await post('From the phone', { mid: uuid(300) })
      await drain()
      expect(only(sent.filter((s) => s.event === 'message_added')).payload.message).toMatchObject({ id: made.message.id, from: 'me', clientMessageId: uuid(300) })
    })

    it('sends message_removed on a delete and when a message turns private', async () => {
      const a = only(await q<{ id: string }>("insert into coach.activity_comments (gym_id, activity_id, author_user_id, body) values ($1, $2, $3, 'A') returning id::text as id", [head.gymId, workout, neha])).id
      const b = only(await q<{ id: string }>("insert into coach.activity_comments (gym_id, activity_id, author_user_id, body) values ($1, $2, $3, 'B') returning id::text as id", [head.gymId, workout, neha])).id
      await drain()
      await q('delete from coach.activity_comments where id = $1', [a])
      await q("update coach.activity_comments set visibility = 'private' where id = $1", [b])
      await drain()
      expect(sent.filter((s) => s.event === 'message_removed').map((s) => s.payload.messageId).sort()).toEqual([a, b].sort())
    })

    it('sends reactions_changed with the whole reaction state', async () => {
      await drain()
      await q("insert into coach.activity_reactions (gym_id, activity_id, author_user_id, reaction) values ($1, $2, $3, 'love')", [head.gymId, workout, neha])
      await drain()
      const ev = only(sent)
      expect(ev.event).toBe('reactions_changed')
      const reactions = ev.payload.reactions as Thread['reactions']
      expect(reactions.workout.find((r) => r.reaction === 'love')?.count).toBe(1)
    })

    it('sends nothing when a workout is deleted with its comments (the plan\'s own signal covers it)', async () => {
      const w = await addWorkout(aisha, 'workout', 5, true)
      await post('gone soon', { id: w })
      await drain()
      await q('delete from coach.calendar_activities where id = $1', [w])
      await drain()
      expect(events()).not.toContain('message_removed')
    })

    it('never blocks a save when sending fails', async () => {
      await q(`create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
               language plpgsql as $$ begin raise exception 'boom'; end $$`)
      const before = Number(await version())
      await coachSays('Saved anyway')
      expect(Number(await version())).toBe(before + 1)
      expect((await read()).messages.some((m) => m.body === 'Saved anyway')).toBe(true)
    })
  })

  describe('access', () => {
    it('keeps the functions and the counter table away from the API roles', async () => {
      // coach_api exists in the test database (migration 0001); the functions are owner-only
      for (const call of [
        'select coach.client_conversation_v1(gen_random_uuid(), gen_random_uuid())',
        'select coach.client_post_comment_v1(gen_random_uuid(), gen_random_uuid(), \'hi\')',
        'select coach.client_conversation_version_v1(gen_random_uuid())',
      ]) {
        await q('set role coach_api')
        try {
          await expect(h.pglite.query(call)).rejects.toThrow(/permission denied/)
        } finally {
          await q('reset role')
        }
      }
      await q('set role coach_api')
      try {
        await expect(h.pglite.query('select * from coach.client_conversation_versions')).rejects.toThrow(/permission denied/)
      } finally {
        await q('reset role')
      }
    })
  })
  describe('the stub for the client repo CI (client-thread-stub.sql)', () => {
    const STUB_CLIENT = '6b6f0a3e-0000-4000-8000-000000000001'
    const STUB_WORKOUT = '00000000-0000-4000-8000-000000000001'
    const STUB_EXERCISE = '00000000-0000-4000-8000-000000000011'
    const keys = (o: object) => Object.keys(o).sort()

    it('runs alone, can post, read, catch up and retry, and has the same keys as the real answers', async () => {
      const stub = new PGlite()
      try {
        await stub.exec(readFileSync(new URL('./client-thread-stub.sql', import.meta.url), 'utf8'))
        const sq = async <R,>(sql: string, params: unknown[] = []) => (await stub.query<R>(sql, params)).rows
        const stubRead = async (after: string | null = null, workoutId = STUB_WORKOUT) =>
          only(await sq<{ t: Thread }>('select coach.client_conversation_v1($1, $2, $3) as t', [STUB_CLIENT, workoutId, after])).t
        const stubPost = async (body: string, exercise: string | null = null, mid: string | null = null) =>
          only(await sq<{ p: Posted }>('select coach.client_post_comment_v1($1, $2, $3, $4, $5) as p', [STUB_CLIENT, STUB_WORKOUT, body, exercise, mid])).p

        const first = await stubRead()
        expect(first).toMatchObject({ contract: 1, canPost: true, coach: { name: 'Asha' } })
        expect(first.messages.map((m) => m.from)).toEqual(['coach', 'coach'])

        const made = await stubPost('Can I go up to 65 kg?', STUB_EXERCISE, uuid(501))
        expect(made.message).toMatchObject({ from: 'me', authorName: null, exerciseId: STUB_EXERCISE, clientMessageId: uuid(501) })
        expect((await stubPost('Can I go up to 65 kg?', STUB_EXERCISE, uuid(501))).message.id).toBe(made.message.id)
        const lastCoach = first.messages[1] as Message
        expect((await stubRead(lastCoach.id)).messages.map((m) => m.id)).toEqual([made.message.id])
        expect(Number((await stubRead()).version)).toBeGreaterThan(Number(first.version))

        expect(await stubRead(null, uuid(9))).toMatchObject({ version: '0', canPost: false, messages: [] })
        await expect(stub.query('select coach.client_post_comment_v1($1, $2, $3)', [STUB_CLIENT, uuid(9), 'hi'])).rejects.toThrow(/NOT_FOUND/)
        for (const code of ['VALIDATION_FAILED', 'NOT_LINKED', 'ARCHIVED', 'TRAINING_OFF', 'RATE_LIMITED']) {
          await expect(stubPost(`stub:${code}`)).rejects.toThrow(new RegExp(`^${code}$`))
        }

        // the same keys as the real answers
        const real = await read()
        const realPosted = await post('For the key check', { mid: uuid(502) })
        const sample = await stubRead()
        expect(keys(sample)).toEqual(keys(real))
        expect(keys(sample.messages[0] as Message)).toEqual(keys(real.messages[0] as Message))
        expect(keys(sample.messages[sample.messages.length - 1] as Message)).toEqual(keys(realPosted.message))
        expect(keys(sample.reactions)).toEqual(keys(real.reactions))
        expect(keys(sample.reactions.workout[0] as Reaction)).toEqual(keys(real.reactions.workout[0] as Reaction))
        expect(keys(made)).toEqual(keys(realPosted))
        expect(sample.reactions.workout.map((r) => r.reaction)).toEqual(real.reactions.workout.map((r) => r.reaction))
        expect(await sq<{ v: string }>('select coach.client_conversation_version_v1($1) as v', [STUB_CLIENT])).toEqual([{ v: (await stubRead()).version }])
      } finally {
        await stub.close()
      }
    })
  })
})
