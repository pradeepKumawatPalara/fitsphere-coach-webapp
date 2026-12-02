import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// CW-D-43, migration 0022: raising a client's plan version sends one small message on plan:<client id>. The test
// database has no Supabase Realtime, so a stand-in realtime.send records what would be sent. Synthetic data only.

describe('plan change broadcast (CW-D-43)', () => {
  let h: Harness
  let head: { userId: string; gymId: string }
  let clientId: string
  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)

  const publishWorkout = (day: string) =>
    q(
      `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, published_at)
       values ($1, $2, $3::date, 'workout', 'W', 0, now())`,
      [head.gymId, clientId, day],
    )

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('k-head', 'head@example.test')
    clientId = await h.seedUser('k-client', 'client@example.test')
    await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, clientId])
    await q('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, head.userId, clientId])
  }, 120_000)
  afterAll(async () => {
    await h.close()
  })

  it('does nothing, and does not fail the save, where Realtime is not installed', async () => {
    await publishWorkout('2030-01-01')
    expect(only(await q<{ v: string }>('select version::text v from coach.client_plan_versions where client_user_id = $1', [clientId])).v).toBe('1')
  })

  it('sends the new version, and only the version, on the client\'s own channel', async () => {
    await q('create schema realtime')
    await q('create table realtime.sent (payload jsonb, event text, topic text, private boolean)')
    await q(`create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
             language sql as $$ insert into realtime.sent values (payload, event, topic, private) $$`)
    await publishWorkout('2030-01-02')
    const sent = only(await q<{ payload: unknown; event: string; topic: string; private: boolean }>('select * from realtime.sent'))
    expect(sent).toEqual({ payload: { version: '2' }, event: 'plan_changed', topic: `plan:${clientId}`, private: true })
  })

  it('does not send for a draft, which the client cannot see', async () => {
    await q('delete from realtime.sent')
    await q(
      `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, published_at) values ($1, $2, '2030-01-03'::date, 'workout', 'D', 0, null)`,
      [head.gymId, clientId],
    )
    expect(await q('select 1 from realtime.sent')).toHaveLength(0)
  })

  it('never blocks a save when sending fails', async () => {
    const version = async () => only(await q<{ v: string }>('select version::text v from coach.client_plan_versions where client_user_id = $1', [clientId])).v
    const before = Number(await version())
    await q(`create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
             language plpgsql as $$ begin raise exception 'boom'; end $$`)
    await publishWorkout('2030-01-04')
    expect(Number(await version())).toBe(before + 1)
  })

  it('coach.my_plan_topic() gives a signed-in client their own channel, and nothing for anyone else', async () => {
    // a stand-in for Supabase's auth.uid(): the signed-in user's id, taken from a test setting
    await q('create schema if not exists auth')
    await q(`create or replace function auth.uid() returns uuid language sql stable
             as $$ select nullif(current_setting('test.uid', true), '')::uuid $$`)
    const subjectA = '11111111-1111-4111-8111-111111111111'
    const subjectB = '22222222-2222-4222-8222-222222222222'
    const a = await h.seedUser(subjectA, 'a@example.test')
    const b = await h.seedUser(subjectB, 'b@example.test')
    const topic = async (uid: string) => {
      await q(`select set_config('test.uid', $1, false)`, [uid])
      return only(await q<{ t: string | null }>('select coach.my_plan_topic() t')).t
    }
    expect(await topic(subjectA)).toBe(`plan:${a}`)
    expect(await topic(subjectB)).toBe(`plan:${b}`)
    // someone with no app.users row, and nobody signed in
    expect(await topic('33333333-3333-4333-8333-333333333333')).toBeNull()
    expect(await topic('')).toBeNull()
  })
})
