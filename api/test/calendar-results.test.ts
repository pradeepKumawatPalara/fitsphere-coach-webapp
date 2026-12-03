import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readLogged } from '../src/routes/calendar-results.ts'
import { createHarness, type Harness } from './harness.ts'

// D07.1: what the client logged for one calendar workout (GET /calendar/:id/results), read only.

describe('readLogged', () => {
  it('keeps only the fields the drawer shows and survives bad JSON from the phone', () => {
    expect(readLogged(null)).toEqual([])
    expect(readLogged('x')).toEqual([])
    const out = readLogged([
      { name: 'Bench press', note: ' tough ', secret: 'x', sets: [{ reps: 8, weightGrams: 60000, seconds: null, extra: 1 }, 'bad', { reps: -1 }] },
      { name: '   ' },
      { sets: [] },
      42,
    ])
    expect(out).toEqual([
      {
        name: 'Bench press',
        note: 'tough',
        sets: [
          { reps: 8, weightGrams: 60000, seconds: null },
          { reps: null, weightGrams: null, seconds: null },
          { reps: null, weightGrams: null, seconds: null },
        ],
      },
    ])
  })
})

describe('calendar results', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let aisha: string
  const ids: string[] = []

  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [
      head.gymId,
      userId,
    ])
    return { userId, token: await h.tokenFor(subject) }
  }
  const results = (id: string, token = neha.token, client = aisha) =>
    h.get(`/v1/coach/clients/${client}/calendar/${id}/results`, token)

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('r-head', 'head@example.test')
    neha = await addCoach('r-neha')
    arjun = await addCoach('r-arjun')
    aisha = await h.seedUser('r-aisha', 'r-aisha@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, aisha])
    await h.pglite.query(
      'insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)',
      [head.gymId, neha.userId, aisha],
    )
    // two planned workouts on one day, one planned on another
    for (const [day, position] of [['2027-05-03', 0], ['2027-05-03', 1], ['2027-05-04', 0]] as const) {
      const r = await h.pglite.query<{ id: string }>(
        "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, status) values ($1, $2, $3, 'workout', 'W', $4, 'done') returning id::text as id",
        [head.gymId, aisha, day, position],
      )
      ids.push((r.rows[0] as { id: string }).id)
    }
    await h.pglite.query(
      `insert into app.workouts (user_id, id, day, exercises, recorded_at, timer_counted_seconds) values
        ($1, gen_random_uuid(), '2027-05-03', '[{"name":"Bench press","note":"Last set was a grind","sets":[{"reps":8,"weightGrams":60000,"seconds":null}]}]', '2027-05-03T12:00:00Z', 2880),
        ($1, gen_random_uuid(), '2027-05-03', '[{"name":"Plank","sets":[{"reps":null,"weightGrams":null,"seconds":45}]}]', '2027-05-03T14:00:00Z', null)`,
      [aisha],
    )
  })
  afterAll(async () => h.close())

  it('returns the logged workout of that client and day, the n-th logged for the n-th planned', async () => {
    const first = await results(ids[0] as string)
    expect(first.statusCode).toBe(200)
    expect(first.json()).toEqual({
      logged: {
        recordedAt: '2027-05-03T12:00:00.000Z',
        durationSeconds: 2880,
        exercises: [
          {
            name: 'Bench press',
            note: 'Last set was a grind',
            sets: [{ reps: 8, weightGrams: 60000, seconds: null }],
          },
        ],
      },
      progress: null,
    })
    const second = (await results(ids[1] as string)).json<{ logged: { exercises: Array<{ name: string }>; durationSeconds: number | null } }>()
    expect(second.logged.exercises.map((e) => e.name)).toEqual(['Plank'])
    expect(second.logged.durationSeconds).toBeNull()
  })

  it('says nothing was logged when the client logged nothing that day', async () => {
    const res = await results(ids[2] as string)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ logged: null, progress: null })
  })

  it('reads the phone\'s progress by the workout\'s own id and day: marks, comments, timer, done by the phone\'s rule', async () => {
    const day = '2027-06-01'
    const mk = async (title: string) =>
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, status, published_at) values ($1, $2, $3, 'workout', $4, 'planned', now()) returning id::text as id",
          [head.gymId, aisha, day, title],
        )
      ).rows[0]?.id as string
    const exercises = async (activity: string) => {
      const out: string[] = []
      for (const [i, name] of ['Bench', 'Row'].entries()) {
        out.push(
          (
            await h.pglite.query<{ id: string }>(
              "insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name) values ($1, $2, $3, 'x', $4) returning id::text as id",
              [head.gymId, activity, i, name],
            )
          ).rows[0]?.id as string,
        )
      }
      return out
    }
    const save = (activity: string, logs: object, timer: string | null = null) =>
      h.pglite.query(
        `insert into app.coach_workout_progress (user_id, day, workout_id, logs, saved_at, timer_started_at, timer_done_at, timer_counted_seconds)
         values ($1, $2, $3, $4::jsonb, now(), ${timer === 'done' ? "now(), now(), 1800" : timer === 'running' ? "now(), null, 600" : 'null, null, null'})`,
        [aisha, day, activity, JSON.stringify(logs)],
      )
    type Res = { progress: { done: boolean; timerSeconds: number | null; exercises: Array<{ name: string; mark: string | null; comment: string | null }> } | null }

    // every exercise marked, one Complete: done
    const done = await mk('Done one')
    const [d1, d2] = await exercises(done)
    await save(done, { [d1 as string]: { mark: 'complete', comment: ' felt strong ', files: [] }, [d2 as string]: { mark: 'skipped', comment: '', files: [] } })
    const a = (await results(done)).json<Res>().progress
    expect(a?.done).toBe(true)
    expect(a?.exercises).toEqual([
      { id: d1, label: null, name: 'Bench', mark: 'complete', comment: 'felt strong', photoIds: [] },
      { id: d2, label: null, name: 'Row', mark: 'skipped', comment: null, photoIds: [] },
    ])

    // everything skipped: not done
    const skipped = await mk('Skipped one')
    const [s1, s2] = await exercises(skipped)
    await save(skipped, { [s1 as string]: { mark: 'skipped' }, [s2 as string]: { mark: 'skipped' } })
    expect((await results(skipped)).json<Res>().progress?.done).toBe(false)

    // one marked of two, no timer: not done yet
    const partial = await mk('Partial one')
    const [p1] = await exercises(partial)
    await save(partial, { [p1 as string]: { mark: 'complete' } })
    expect((await results(partial)).json<Res>().progress?.done).toBe(false)

    // timer finished with one Complete: done, with the counted seconds; a running timer: not done
    const timed = await mk('Timed one')
    const [t1] = await exercises(timed)
    await save(timed, { [t1 as string]: { mark: 'complete' } }, 'done')
    const t = (await results(timed)).json<Res>().progress
    expect(t).toMatchObject({ done: true, timerSeconds: 1800 })
    const running = await mk('Running one')
    const [r1, r2] = await exercises(running)
    await save(running, { [r1 as string]: { mark: 'complete' }, [r2 as string]: { mark: 'complete' } }, 'running')
    expect((await results(running)).json<Res>().progress?.done).toBe(false)

    // a workout the client never saved: no progress; bad JSON from the phone is survived
    const untouched = await mk('Untouched one')
    expect((await results(untouched)).json<Res>().progress).toBeNull()
    const odd = await mk('Odd one')
    await exercises(odd)
    await save(odd, ['not', 'an', 'object'])
    expect((await results(odd)).json<Res>().progress?.done).toBe(false)

    // the calendar shows done from the same rule (a published workout only)
    const list = await h.get(`/v1/coach/clients/${aisha}/calendar?from=${day}&to=${day}`, neha.token)
    const status = new Map(list.json<{ items: Array<{ id: string; status: string }> }>().items.map((i) => [i.id, i.status]))
    expect(status.get(done)).toBe('done')
    expect(status.get(timed)).toBe('done')
    expect(status.get(skipped)).toBe('planned')
    expect(status.get(running)).toBe('planned')
    expect(status.get(untouched)).toBe('planned')
  })

  it('does not show progress saved under another day (a moved workout shows unmarked)', async () => {
    const r = await h.pglite.query<{ id: string }>(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, published_at) values ($1, $2, '2027-06-10', 'workout', 'Moved', now()) returning id::text as id",
      [head.gymId, aisha],
    )
    const id = (r.rows[0] as { id: string }).id
    await h.pglite.query(
      "insert into app.coach_workout_progress (user_id, day, workout_id, logs) values ($1, '2027-06-09', $2, '{}')",
      [aisha, id],
    )
    expect((await results(id)).json<{ progress: unknown }>().progress).toBeNull()
  })

  it('gives the head coach access and another coach, a wrong id or a rest day the same 404', async () => {
    expect((await results(ids[0] as string, head.token)).statusCode).toBe(200)
    expect((await results(ids[0] as string, arjun.token)).statusCode).toBe(404)
    expect((await results('11111111-1111-4111-8111-111111111111')).statusCode).toBe(404)
    expect((await results('not-an-id')).statusCode).toBe(404)
  })
})
