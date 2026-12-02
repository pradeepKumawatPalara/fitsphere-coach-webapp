import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// Task D06.1, slice 1: GET /v1/coach/clients/:id/calendar/overview (read only). Synthetic data only.
// "Now" is Fri 27 Nov 2026, 05:00 UTC = 10:30 in Kolkata.
const NOW = new Date('2026-11-27T05:00:00Z')

type Calendar = {
  from: string
  to: string
  today: string
  timeZone: string
  activities: {
    id: string
    day: string
    type: string
    position: number
    title: string | null
    status: string
    movedFromDay: string | null
    coachNote: string | null
    commentCount: number
  }[]
  trainings: { programName: string; startDate: string }[]
}

describe('GET /v1/coach/clients/:id/calendar/overview', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const id: Record<string, string> = {}
  const workoutId: Record<string, string> = {}

  async function addClient(gymId: string, key: string, coachUserId: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, `Name of ${key}`])
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, '2026-11-01T00:00:00+05:30')", [gymId, userId])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
  }
  async function activity(key: string, day: string, type: string, status = 'planned', position = 0, title: string | null = null, note: string | null = null) {
    const res = await h.pglite.query<{ id: string }>(
      'insert into coach.calendar_activities (gym_id, client_user_id, day, type, status, position, title, coach_note) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id',
      [key === 'stranger' ? otherHead.gymId : head.gymId, id[key], day, type, status, position, title, note],
    )
    return only(res.rows).id
  }
  async function exercise(activityId: string, position: number, label: string, name: string, group: number | null, sets: [number, number | null][]) {
    const e = await h.pglite.query<{ id: string }>(
      "insert into coach.workout_exercises (gym_id, activity_id, position, label, exercise_code, exercise_name, superset_group) values ($1, $2, $3, $4, 'x', $5, $6) returning id",
      [head.gymId, activityId, position, label, name, group],
    )
    for (const [i, [reps, grams]] of sets.entries()) {
      await h.pglite.query('insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams) values ($1, $2, $3, $4, $5)', [head.gymId, only(e.rows).id, i, reps, grams])
    }
  }
  const url = (key: string, from: string, to: string) => `/v1/coach/clients/${id[key]}/calendar/overview?from=${from}&to=${to}`

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('k-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('k-other', 'other@example.test', 'Other Gym')
    for (const [key, email, who] of [['k-neha', 'neha@example.test', 'neha'], ['k-arjun', 'arjun@example.test', 'arjun']] as const) {
      const userId = await h.seedUser(key, email)
      await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
      const coach = { userId, token: await h.tokenFor(key) }
      if (who === 'neha') neha = coach
      else arjun = coach
    }
    await addClient(head.gymId, 'aisha', neha.userId)
    await addClient(head.gymId, 'rohan', arjun.userId)
    await addClient(otherHead.gymId, 'stranger', otherHead.userId)

    workoutId.upper = await activity('aisha', '2026-11-27', 'workout', 'planned', 0, 'Upper A', 'Keep the form strict')
    await exercise(workoutId.upper, 0, 'A1', 'Bench press', 1, [[8, 60000], [8, 60000], [8, 60000], [8, 60000]])
    await exercise(workoutId.upper, 1, 'A2', 'Bent-over row', 1, [[10, 40000], [8, 42500]])
    await exercise(workoutId.upper, 2, 'B', 'Plank', null, [])
    await h.pglite.query("insert into coach.activity_comments (gym_id, activity_id, author_user_id, body) values ($1, $2, $3, 'Nice'), ($1, $2, $3, 'Again')", [head.gymId, workoutId.upper, neha.userId])
    await activity('aisha', '2026-11-27', 'meal', 'planned', 1, 'Lunch')
    await activity('aisha', '2026-11-25', 'workout', 'done', 0, 'Lower A')
    await activity('aisha', '2026-11-24', 'rest', 'planned')
    await activity('aisha', '2026-12-30', 'workout', 'planned', 0, 'Far away')
    await h.pglite.query("update coach.calendar_activities set moved_from_day = '2026-11-26' where id = $1", [workoutId.upper])
    await activity('rohan', '2026-11-27', 'workout', 'planned', 0, 'Rohan only')
    await activity('stranger', '2026-11-27', 'workout', 'planned', 0, 'Other gym')

    const program = await h.pglite.query<{ id: string }>("insert into coach.programs (gym_id, name) values ($1, 'Strength Block 1') returning id", [head.gymId])
    await h.pglite.query("insert into coach.trainings (gym_id, client_user_id, program_id, start_date) values ($1, $2, $3, '2026-11-02')", [head.gymId, id.aisha, only(program.rows).id])
  })
  afterAll(async () => {
    await h.close()
  })

  it('returns the range in day then position order with status, notes, comment counts and no exercises', async () => {
    const res = await h.get(url('aisha', '2026-11-23', '2026-11-29'), neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    const body = res.json<Calendar>()
    expect(body).toMatchObject({ from: '2026-11-23', to: '2026-11-29', today: '2026-11-27', timeZone: 'Asia/Kolkata' })
    expect(body.activities.map((a) => [a.day, a.type, a.title, a.status])).toEqual([
      ['2026-11-24', 'rest', null, 'planned'],
      ['2026-11-25', 'workout', 'Lower A', 'done'],
      ['2026-11-27', 'workout', 'Upper A', 'planned'],
      ['2026-11-27', 'meal', 'Lunch', 'planned'],
    ])
    const upper = only(body.activities.filter((a) => a.title === 'Upper A'))
    expect(upper).toMatchObject({ coachNote: 'Keep the form strict', commentCount: 2, movedFromDay: '2026-11-26' })
    expect(upper).not.toHaveProperty('exercises') // the workouts' exercises come from the calendar API (routes/calendar.ts)
  })

  it('leaves out an item the coach deleted', async () => {
    const gone = await activity('aisha', '2026-11-26', 'workout', 'planned', 0, 'Deleted one')
    await h.pglite.query('update coach.calendar_activities set deleted_at = now() where id = $1', [gone])
    const body = (await h.get(url('aisha', '2026-11-26', '2026-11-26'), neha.token)).json<Calendar>()
    expect(body.activities.map((x) => x.title)).not.toContain('Deleted one')
  })

  it('says which days the client app can see, from the most generous active program (null is no limit)', async () => {
    const open = (await h.get(url('rohan', '2026-11-23', '2026-11-29'), arjun.token)).json<Calendar & { visibleFrom: string | null; visibleTo: string | null }>()
    expect([open.visibleFrom, open.visibleTo]).toEqual([null, null]) // no active program: no limit
    const program = await h.pglite.query<{ id: string }>(
      "insert into coach.programs (gym_id, name, show_past_days, show_upcoming_days) values ($1, 'Limited', 14, 7) returning id",
      [head.gymId],
    )
    await h.pglite.query("insert into coach.trainings (gym_id, client_user_id, program_id, start_date) values ($1, $2, $3, '2026-11-02')", [head.gymId, id.rohan, only(program.rows).id])
    const body = (await h.get(url('rohan', '2026-11-23', '2026-11-29'), arjun.token)).json<Calendar & { visibleFrom: string | null; visibleTo: string | null }>()
    expect(body.today).toBe('2026-11-27') // NOW in the test
    expect([body.visibleFrom, body.visibleTo]).toEqual(['2026-11-13', '2026-12-03']) // today - 14, and today + 7 - 1
  })

  it('leaves out days outside the range and other clients, and lists the running program', async () => {
    const body = (await h.get(url('aisha', '2026-12-28', '2027-01-03'), head.token)).json<Calendar>()
    expect(body.activities.map((a) => a.title)).toEqual(['Far away'])
    expect(body.trainings).toEqual([{ id: expect.stringMatching(/./) as string, programName: 'Strength Block 1', startDate: '2026-11-02' }])
    const empty = (await h.get(url('aisha', '2026-10-01', '2026-10-07'), head.token)).json<Calendar>()
    expect(empty.activities).toEqual([])
  })

  it('gives the head coach any client of the gym and a coach only their own; the others answer one and the same 404', async () => {
    expect((await h.get(url('rohan', '2026-11-23', '2026-11-29'), head.token)).statusCode).toBe(200)
    const denied = [
      await h.get(url('rohan', '2026-11-23', '2026-11-29'), neha.token), // a coach asking for another coach's client
      await h.get(url('aisha', '2026-11-23', '2026-11-29'), otherHead.token), // another gym's head coach
      await h.get(url('stranger', '2026-11-23', '2026-11-29'), head.token), // another gym's client
      await h.get('/v1/coach/clients/6b6f0a3e-0000-4000-8000-000000000001/calendar/overview?from=2026-11-23&to=2026-11-29', head.token),
      await h.get('/v1/coach/clients/not-an-id/calendar/overview?from=2026-11-23&to=2026-11-29', head.token),
    ]
    for (const res of denied) expect(res.statusCode).toBe(404)
    expect(new Set(denied.map((r) => r.body)).size).toBe(1)
  })

  it('needs a sign-in', async () => {
    expect((await h.get(url('aisha', '2026-11-23', '2026-11-29'))).statusCode).toBe(401)
  })

  it('refuses a missing, malformed, reversed or too long range', async () => {
    for (const query of ['', '?from=2026-11-23', '?from=23-11-2026&to=2026-11-29', '?from=2026-11-29&to=2026-11-23', '?from=2026-01-01&to=2026-12-31']) {
      const res = await h.get(`/v1/coach/clients/${id.aisha}/calendar/overview${query}`, head.token)
      expect(res.statusCode, query).toBe(400)
      expect(h.errorCode(res)).toBe('VALIDATION_FAILED')
    }
  })
})
