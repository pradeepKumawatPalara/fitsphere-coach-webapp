import { Writable } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// Task D04.1, API part (AC-CMP-14, 16, 17, 18 and the response shape). Synthetic data only.
// "Now" is fixed: Fri 27 Nov 2026, 05:00 UTC = 10:30 in Kolkata, 21:00 the evening before in Los Angeles.
const NOW = new Date('2026-11-27T05:00:00Z')

type Summary = {
  training: { d7: number | null; d30: number | null; d90: number | null } | null
  nutrition: { d7: number | null; d30: number | null; d90: number | null } | null
  streak: { current: number; best: number } | null
  touchpoints: { thisWeek: number; goal: number; met: boolean | null } | null
  nextDue: { type: string; title: string | null; day: string } | null
  due: { count: number; oldestDay: string | null } | null
  asOf: string
}

describe('GET /v1/coach/clients/:id/summary', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const id: Record<string, string> = {}

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(gymId: string, key: string, coachUserId: string | null, startedAt = '2026-11-01T00:00:00+05:30') {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, `Name of ${key}`])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, $3)', [gymId, userId, startedAt])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
  }
  const activity = (key: string, day: string, type: string, status = 'planned', position = 0, title: string | null = null) =>
    h.pglite.query('insert into coach.calendar_activities (gym_id, client_user_id, day, type, status, position, title) values ($1, $2, $3, $4, $5, $6, $7)', [head.gymId, id[key], day, type, status, position, title])
  const meal = (key: string, day: string, kcal: number, proteinG = 0) =>
    h.pglite.query('insert into app.meals (user_id, id, day, kcal, protein_g) values ($1, gen_random_uuid(), $2, $3, $4)', [id[key], day, kcal, proteinG])
  const touch = (actor: string, action: string, at: string, key = 'aisha') =>
    h.pglite.query("insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at) values ($1, $2, $3, 'client', $4, $5)", [head.gymId, actor, action, id[key], at])
  const url = (key: string) => `/v1/coach/clients/${id[key]}/summary`
  const summary = async (key: string, token: string, query = '') => {
    const res = await h.get(`${url(key)}${query}`, token)
    expect(res.statusCode, `${key}${query}`).toBe(200)
    return res.json<Summary>()
  }

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('c-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('c-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('c-neha', 'neha@example.test')
    arjun = await addCoach('c-arjun', 'arjun@example.test')
    await addClient(head.gymId, 'aisha', neha.userId)
    await addClient(head.gymId, 'rohan', arjun.userId)
    await addClient(head.gymId, 'loner', null)
    await addClient(otherHead.gymId, 'stranger', otherHead.userId)

    // Aisha: the worked examples. Workouts: 21 done, 22 done, 23 marked missed, 24 left unmarked (due), 25 done,
    // and today's planned. A meal is planned for tomorrow.
    for (const [day, status] of [['2026-11-21', 'done'], ['2026-11-22', 'done'], ['2026-11-23', 'missed'], ['2026-11-24', 'planned'], ['2026-11-25', 'done']] as const) await activity('aisha', day, 'workout', status)
    await activity('aisha', '2026-11-27', 'workout', 'planned', 0, 'Upper A')
    await activity('aisha', '2026-11-28', 'meal', 'planned', 0, 'Lunch')
    // Nutrition: a 2,000 kcal target; two meals today adding up to 1,800; the band edges on the 25th and 26th
    await h.pglite.query("insert into app.targets (user_id, kind, day, value) values ($1, 'calories', '2026-11-01', 2000), ($1, 'steps', '2026-11-01', 8000)", [id.aisha])
    await meal('aisha', '2026-11-27', 900)
    await meal('aisha', '2026-11-27', 900)
    for (const [day, kcal] of [['2026-11-26', 1700], ['2026-11-25', 2300], ['2026-11-24', 2000], ['2026-11-23', 3100]] as const) await meal('aisha', day, kcal)
    // Touchpoints (week starts Monday 23, goal 1): Neha acts twice within 6 minutes (one), the head coach reacts (two);
    // a private note, last week's action and another client's action do not count
    await touch(neha.userId, 'calendar.workout.edit', '2026-11-25T04:30:00Z')
    await touch(neha.userId, 'comment.add', '2026-11-25T04:36:00Z')
    await touch(neha.userId, 'note.private.add', '2026-11-25T06:00:00Z')
    await touch(head.userId, 'reaction.add', '2026-11-26T04:30:00Z')
    await touch(neha.userId, 'calendar.workout.edit', '2026-11-20T04:30:00Z')
    await touch(neha.userId, 'calendar.move', '2026-11-25T05:00:00Z', 'rohan')
  })
  afterAll(async () => h.close())

  it('works the five numbers out for the client, in the shape of the spec', async () => {
    expect(await summary('aisha', neha.token)).toEqual({
      training: { d7: 60, d30: 60, d90: 60 }, // 3 done of 5 (AC-CMP-01); today's workout is not counted
      nutrition: { d7: 57, d30: 15, d90: 15 }, // 4 on-track days of 7; of the 27 days since joining
      // 1 to 20 Nov nothing planned (+1 each), 21 and 22 done, 23 missed and 24 due reset it, 25 done, 26 nothing planned; today not done yet
      streak: { current: 2, best: 22 },
      touchpoints: { thisWeek: 2, goal: 1, met: true },
      nextDue: { type: 'workout', title: 'Upper A', day: '2026-11-27' },
      due: { count: 1, oldestDay: '2026-11-24' },
      asOf: '2026-11-27',
    })
  })

  it('gives the head coach the same numbers for any client of the gym (AC-CMP-17)', async () => {
    expect(await summary('aisha', head.token)).toEqual(await summary('aisha', neha.token))
    expect((await summary('loner', head.token)).asOf).toBe('2026-11-27')
  })

  it('has null, not 0, for a client with nothing to measure, and counts days since joining', async () => {
    const s = await summary('loner', head.token)
    expect(s.training).toEqual({ d7: null, d30: null, d90: null })
    expect(s.nutrition).toEqual({ d7: 0, d30: 0, d90: 0 }) // joined on the 1st, nothing logged: 0 of 26 days counted
    expect(s.streak).toEqual({ current: 27, best: 27 }) // days with nothing planned count
    expect(s.touchpoints).toEqual({ thisWeek: 0, goal: 1, met: false })
    expect(s.nextDue).toBeNull()
    expect(s.due).toEqual({ count: 0, oldestDay: null })
  })

  it('AC-CMP-14: a module that is switched off for the client gives null, never 0', async () => {
    await h.pglite.query('update coach.gym_clients set training_enabled = false, nutrition_enabled = false, touchpoints_enabled = false where client_user_id = $1', [id.rohan])
    await activity('rohan', '2026-11-27', 'workout', 'planned', 0, 'Upper')
    expect(await summary('rohan', arjun.token)).toEqual({ training: null, nutrition: null, streak: null, touchpoints: null, nextDue: null, due: null, asOf: '2026-11-27' })
    await h.pglite.query('update coach.gym_clients set training_enabled = true where client_user_id = $1', [id.rohan])
    const s = await summary('rohan', arjun.token)
    expect(s.training).not.toBeNull()
    expect(s.nutrition).toBeNull()
    expect(s.nextDue).toMatchObject({ type: 'workout', title: 'Upper' })
  })

  it('AC-CMP-16: another gym\'s client, an unassigned client for a coach and a missing id all answer 404 with the same body', async () => {
    const answers = [
      await h.get(url('aisha'), otherHead.token), // another gym's head coach asking for this gym's client
      await h.get(url('aisha'), arjun.token), // a coach asking for another coach's client
      await h.get(url('loner'), neha.token), // a client nobody coaches yet, asked by a coach
      await h.get(url('stranger'), head.token), // this gym's head coach asking for another gym's client
      await h.get('/v1/coach/clients/6b6f0a3e-0000-4000-8000-000000000001/summary', head.token), // no such client
      await h.get('/v1/coach/clients/not-an-id/summary', head.token),
    ]
    for (const a of answers) expect(a.statusCode).toBe(404)
    for (const a of answers) expect(a.json()).toEqual(answers[0]?.json())
  })

  it('AC-CMP-17: needs a sign-in, and answers 404 for an archived client', async () => {
    expect((await h.get(url('aisha'))).statusCode).toBe(401)
    await addClient(head.gymId, 'gone', neha.userId)
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [id.gone])
    expect((await h.get(url('gone'), head.token)).statusCode).toBe(404)
  })

  it('takes the date from the server: a date in the request is ignored', async () => {
    expect((await summary('aisha', neha.token, '?asOf=2020-01-01')).asOf).toBe('2026-11-27')
  })

  it('never lets a browser or proxy keep the answer', async () => {
    expect((await h.app.inject({ method: 'GET', url: url('aisha'), headers: { authorization: `Bearer ${neha.token}` } })).headers['cache-control']).toBe('private, no-store')
  })

  it('AC-CMP-15: "today" follows the client\'s time zone, then the gym\'s, then Asia/Kolkata', async () => {
    await addClient(head.gymId, 'la', neha.userId)
    await h.pglite.query("update coach.gym_clients set time_zone = 'America/Los_Angeles' where client_user_id = $1", [id.la])
    expect((await summary('la', neha.token)).asOf).toBe('2026-11-26') // 21:00 the evening before there
    expect((await summary('aisha', neha.token)).asOf).toBe('2026-11-27') // no client zone: the gym's Asia/Kolkata

    await h.pglite.query("update coach.gyms set timezone = 'America/Los_Angeles' where id = $1", [head.gymId])
    expect((await summary('aisha', neha.token)).asOf).toBe('2026-11-26') // no client zone: the gym's
    await h.pglite.query("update coach.gym_clients set time_zone = 'Asia/Kolkata' where client_user_id = $1", [id.aisha])
    expect((await summary('aisha', neha.token)).asOf).toBe('2026-11-27') // the client's own zone wins over the gym's
    await h.pglite.query("update coach.gyms set timezone = 'Asia/Kolkata' where id = $1", [head.gymId])
  })

  it('AC-CMP-12: the touchpoint week follows the gym\'s week start day and goal', async () => {
    await h.pglite.query('update coach.gym_settings set week_reset_day = 5, touchpoint_weekly_goal = 0 where gym_id = $1', [head.gymId])
    expect((await summary('aisha', neha.token)).touchpoints).toEqual({ thisWeek: 0, goal: 0, met: null }) // the week starts today, Friday
    await h.pglite.query('update coach.gym_settings set week_reset_day = 1, touchpoint_weekly_goal = 1 where gym_id = $1', [head.gymId])
  })
})

describe('summary logging', () => {
  it('writes the route and status to the log, and never a client\'s name, email or id', async () => {
    const lines: string[] = []
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk))
        done()
      },
    })
    const h = await createHarness({ now: NOW, logStream })
    const head = await h.seedHeadCoach('c-log', 'log-head@example.test')
    const userId = await h.seedUser('cl-log', 'secret-client@example.test')
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, 'Secret Clientname'])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, userId])
    expect((await h.get(`/v1/coach/clients/${userId}/summary`, head.token)).statusCode).toBe(200)

    const log = lines.join('\n')
    expect(log).toContain('/v1/coach/clients/:id/summary')
    for (const secret of [userId, 'secret-client@example.test', 'Secret Clientname', head.token, 'log-head@example.test']) expect(log).not.toContain(secret)
    await h.close()
  })
})

describe('summary speed (AC-CMP-18)', () => {
  it('answers in under 300 ms for a client with two years of plan and logs', async () => {
    const h = await createHarness({ now: NOW })
    const head = await h.seedHeadCoach('c-perf', 'perf@example.test')
    const userId = await h.seedUser('cl-perf', 'perf-client@example.test')
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, '2024-11-27T00:00:00+05:30')", [head.gymId, userId])
    // a workout every day but Sunday (a rest day), one in five missed, the rest done; the next month planned
    await h.pglite.query(
      `insert into coach.calendar_activities (gym_id, client_user_id, day, type, status, position, title)
       select $1, $2, d::date, case when extract(dow from d) = 0 then 'rest' else 'workout' end,
              case when d::date > '2026-11-27' then 'planned' when extract(doy from d)::int % 5 = 0 then 'missed' else 'done' end, 0, 'Session'
         from generate_series('2024-11-27'::date, '2026-12-27'::date, interval '1 day') d`,
      [head.gymId, userId],
    )
    await h.pglite.query(
      `insert into app.meals (user_id, id, day, kcal, protein_g)
       select $1, gen_random_uuid(), d::date, 650, 40 from generate_series('2024-11-27'::date, '2026-11-27'::date, interval '1 day') d, generate_series(1, 3)`,
      [userId],
    )
    await h.pglite.query("insert into app.targets (user_id, kind, day, value) values ($1, 'calories', '2024-11-27', 1950), ($1, 'protein', '2024-11-27', 120)", [userId])
    await h.pglite.query(
      `insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at)
       select $1, $2, 'calendar.workout.edit', 'client', $3, now() - (g || ' hours')::interval from generate_series(1, 400) g`,
      [head.gymId, head.userId, userId],
    )

    const timings: number[] = []
    let body: Summary | undefined
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const res = await h.get(`/v1/coach/clients/${userId}/summary`, head.token)
      timings.push(performance.now() - start)
      expect(res.statusCode).toBe(200)
      body = res.json<Summary>()
    }
    // the best of three, so one slow moment on a busy machine does not fail a correct build
    expect(Math.min(...timings), `timings ${timings.map((t) => Math.round(t)).join(', ')} ms`).toBeLessThan(300)
    expect(only([body])?.training?.d90).not.toBeNull()
    expect(only([body])?.nutrition?.d90).toBe(100) // 3 x 650 = 1,950 kcal on a 1,950 target; 120 g protein
    await h.close()
  })
})
