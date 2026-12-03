import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// CW-D-49, migration 0028: a client finishing a workout or logging a meal puts one row in the assigned coach's bell.
// Missed workouts do not notify. Synthetic data only.

type Note = { recipient_user_id: string; kind: string; text: string; client_user_id: string; activity_id: string | null }

describe('notifications on client activity (CW-D-49)', () => {
  let h: Harness
  let head: { userId: string; gymId: string; token: string }
  let coachId: string
  let clientId: string
  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)
  const notes = () => q<Note>('select recipient_user_id, kind, text, client_user_id, activity_id from coach.notifications order by created_at, text')
  const clear = () => q('delete from coach.notifications')

  const addWorkout = async (title: string | null, opts: { published?: boolean } = {}) =>
    only(
      await q<{ id: string }>(
        `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, published_at)
         values ($1, $2, '2030-01-01'::date, 'workout', $3, 0, ${opts.published === false ? 'null' : 'now()'}) returning id`,
        [head.gymId, clientId, title],
      ),
    ).id
  const finish = (id: string) => q("update coach.calendar_activities set status = 'done' where id = $1", [id])
  const logMeal = (mealType: string | null = 'Lunch') =>
    q('insert into app.meals (user_id, id, day, meal_type, items, kcal) values ($1, gen_random_uuid(), $2::date, $3, $4::jsonb, 500)', [
      clientId,
      '2030-01-01',
      mealType,
      JSON.stringify([{ name: 'Dal', grams: 200 }]),
    ])

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('n-head', 'head@example.test')
    coachId = await h.seedUser('n-coach', 'coach@example.test')
    await q("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, coachId])
    clientId = await h.seedUser('n-client', 'client@example.test')
    await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, clientId])
    await q('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachId, clientId])
    await q("insert into app.profiles (user_id, name) values ($1, 'Rohan Test')", [clientId])
  }, 120_000)
  afterAll(async () => {
    await h.close()
  })

  it('tells the assigned coach, not the head coach, when a workout is finished', async () => {
    const id = await addWorkout('Push day')
    await finish(id)
    expect(await notes()).toEqual([
      { recipient_user_id: coachId, kind: 'workout_finished', text: 'Rohan Test finished Push day', client_user_id: clientId, activity_id: id },
    ])
  })

  it('sends one notification for one finish, even if the row is updated again', async () => {
    await clear()
    const id = await addWorkout('Pull day')
    await finish(id)
    await finish(id)
    await q("update coach.calendar_activities set status = 'planned' where id = $1", [id])
    await finish(id)
    expect(await notes()).toHaveLength(2) // the second finish, after being set back, is a real second finish
    await clear()
  })

  it('stays quiet for a draft, a missed workout, a rest day, and a deleted workout', async () => {
    await clear()
    await finish(await addWorkout('Draft', { published: false }))
    const missed = await addWorkout('Missed')
    await q("update coach.calendar_activities set status = 'missed' where id = $1", [missed])
    const rest = only(
      await q<{ id: string }>(
        `insert into coach.calendar_activities (gym_id, client_user_id, day, type, position) values ($1, $2, '2030-01-02'::date, 'rest', 0) returning id`,
        [head.gymId, clientId],
      ),
    ).id
    await finish(rest)
    const gone = await addWorkout('Gone')
    await q('update coach.calendar_activities set deleted_at = now() where id = $1', [gone])
    await finish(gone)
    expect(await notes()).toHaveLength(0)
  })

  it('uses "a workout" for an untitled workout, and falls back to the coach-typed name, then the email', async () => {
    await clear()
    await finish(await addWorkout(null))
    expect(only(await notes()).text).toBe('Rohan Test finished a workout')

    await q('delete from app.profiles where user_id = $1', [clientId])
    await clear()
    await finish(await addWorkout('A'))
    expect(only(await notes()).text).toBe('client@example.test finished A')

    await q('insert into coach.client_profiles (gym_id, client_user_id, first_name, last_name) values ($1, $2, $3, $4)', [head.gymId, clientId, 'Asha', 'Rao'])
    await clear()
    await finish(await addWorkout('B'))
    expect(only(await notes()).text).toBe('Asha Rao finished B')
    await q('delete from coach.client_profiles where client_user_id = $1', [clientId])
    await q("insert into app.profiles (user_id, name) values ($1, 'Rohan Test')", [clientId])
  })

  it('tells the coach once for each new meal, with the meal type and nothing about the food', async () => {
    await clear()
    await logMeal('Lunch')
    await logMeal(null)
    const list = await notes()
    expect(list.map((n) => [n.kind, n.text, n.recipient_user_id, n.activity_id])).toEqual([
      ['meal_logged', 'Rohan Test logged a lunch', coachId, null],
      ['meal_logged', 'Rohan Test logged a meal', coachId, null],
    ])
    expect(JSON.stringify(list)).not.toMatch(/Dal|500/)
  })

  it('stays quiet for a deleted meal row', async () => {
    await clear()
    await q('insert into app.meals (user_id, id, day, deleted_at) values ($1, gen_random_uuid(), $2::date, now())', [clientId, '2030-01-01'])
    expect(await notes()).toHaveLength(0)
  })

  it('respects the coaching services: no workout note with training off, no meal note with nutrition off', async () => {
    await clear()
    await q('update coach.gym_clients set training_enabled = false where client_user_id = $1', [clientId])
    await finish(await addWorkout('Off'))
    await logMeal()
    expect(await notes()).toHaveLength(1) // only the meal
    await clear()
    await q('update coach.gym_clients set training_enabled = true, nutrition_enabled = false where client_user_id = $1', [clientId])
    await finish(await addWorkout('On'))
    await logMeal()
    expect((await notes()).map((n) => n.kind)).toEqual(['workout_finished'])
    await q('update coach.gym_clients set nutrition_enabled = true where client_user_id = $1', [clientId])
  })

  it('stays quiet when the client has no active coach or is archived', async () => {
    await clear()
    await q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'removed' where client_user_id = $1", [clientId])
    await finish(await addWorkout('No coach'))
    await logMeal()
    expect(await notes()).toHaveLength(0)

    await q("insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)", [head.gymId, coachId, clientId])
    await q("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [clientId])
    await finish(await addWorkout('Archived'))
    await logMeal()
    expect(await notes()).toHaveLength(0)
    await q("update coach.gym_clients set status = 'active', archived_at = null where client_user_id = $1", [clientId])
  })

  it('never fails the client\'s save when writing the notification fails', async () => {
    await clear()
    await q('alter table coach.notifications add constraint test_block check (false) not valid')
    await logMeal()
    await finish(await addWorkout('Blocked'))
    await q('alter table coach.notifications drop constraint test_block')
    expect(only(await q<{ n: string }>('select count(*)::text n from app.meals where user_id = $1', [clientId])).n).toMatch(/^\d+$/)
    expect(await notes()).toHaveLength(0)
  })

  it('a bulk writer can switch notifications off for its own transaction (the dummy-data seed)', async () => {
    await clear()
    await q('begin')
    await q("select set_config('coach.skip_notifications', 'on', true)")
    await logMeal()
    await finish(await addWorkout('Seeded'))
    await q('commit')
    expect(await notes()).toHaveLength(0)
    await logMeal() // the setting ended with that transaction
    expect(await notes()).toHaveLength(1)
  })

  it('the coach sees it in the bell, and the head coach does not see the coach\'s', async () => {
    await clear()
    await finish(await addWorkout('Bell'))
    const coachToken = await h.tokenFor('n-coach')
    const mine = (await h.get('/v1/coach/notifications', coachToken)).json<{ notifications: Array<{ kind: string; text: string; read: boolean }> }>()
    expect(mine.notifications).toEqual([expect.objectContaining({ kind: 'workout_finished', text: 'Rohan Test finished Bell', read: false })])
    const heads = (await h.get('/v1/coach/notifications', head.token)).json<{ notifications: unknown[] }>()
    expect(heads.notifications).toHaveLength(0)
  })
})
