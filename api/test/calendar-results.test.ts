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
    })
    const second = (await results(ids[1] as string)).json<{ logged: { exercises: Array<{ name: string }>; durationSeconds: number | null } }>()
    expect(second.logged.exercises.map((e) => e.name)).toEqual(['Plank'])
    expect(second.logged.durationSeconds).toBeNull()
  })

  it('says nothing was logged when the client logged nothing that day', async () => {
    const res = await results(ids[2] as string)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ logged: null })
  })

  it('gives the head coach access and another coach, a wrong id or a rest day the same 404', async () => {
    expect((await results(ids[0] as string, head.token)).statusCode).toBe(200)
    expect((await results(ids[0] as string, arjun.token)).statusCode).toBe(404)
    expect((await results('11111111-1111-4111-8111-111111111111')).statusCode).toBe(404)
    expect((await results('not-an-id')).statusCode).toBe(404)
  })
})
