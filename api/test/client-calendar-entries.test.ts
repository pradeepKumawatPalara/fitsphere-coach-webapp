import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// Task D05.4 ("ours" part): create, edit, move, copy and delete calendar entries. Synthetic data only.
type Entry = { id: string; day: string; type: string; position: number; title: string | null; status: string; movedFromDay: string | null; coachNote: string | null; published: boolean }

describe('calendar entries API', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const id: Record<string, string> = {}

  async function addClient(gymId: string, key: string, coachUserId: string, status = 'active') {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, `Name of ${key}`])
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at, status, archived_at) values ($1, $2, '2026-11-01T00:00:00+05:30', $3, case when $3 = 'archived' then now() end)", [gymId, userId, status])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    id[key] = userId
  }
  const entries = (key: string, entryId?: string) => `/v1/coach/clients/${id[key]}/calendar/entries${entryId ? `/${entryId}` : ''}`
  async function seed(key: string, day: string, type: string, status = 'planned', published = true) {
    const res = await h.pglite.query<{ id: string }>(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, status, title, published_at) values ($1, $2, $3, $4, $5, 'Seeded', case when $6 then now() end) returning id",
      [head.gymId, id[key], day, type, status, published],
    )
    return only(res.rows).id
  }
  async function rows(key: string, day: string) {
    return (await h.pglite.query<{ title: string | null; type: string }>('select title, type from coach.calendar_activities where client_user_id = $1 and day = $2 order by position', [id[key], day])).rows
  }

  beforeAll(async () => {
    h = await createHarness({ now: new Date('2026-11-27T05:00:00Z') })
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
    await addClient(head.gymId, 'old', neha.userId, 'archived')
    await addClient(otherHead.gymId, 'stranger', otherHead.userId)
  })
  afterAll(async () => {
    await h.close()
  })

  it('adds a workout as a draft and a rest day as published, in order on the day', async () => {
    const w = await h.post(entries('aisha'), { day: '2026-12-01', type: 'workout', title: 'Upper A', coachNote: 'Strict form' }, neha.token)
    expect(w.statusCode).toBe(201)
    expect(w.json<{ entry: Entry }>().entry).toMatchObject({ day: '2026-12-01', type: 'workout', position: 0, title: 'Upper A', status: 'planned', published: false })
    const r = await h.post(entries('aisha'), { day: '2026-12-01', type: 'rest' }, neha.token)
    expect(r.json<{ entry: Entry }>().entry).toMatchObject({ type: 'rest', position: 1, published: true })
  })

  it('rejects bad input', async () => {
    for (const body of [{ day: 'tomorrow', type: 'rest' }, { day: '2026-12-01', type: 'meal' }, { day: '2026-12-01', type: 'rest', startTime: '06:30' }, { day: '2026-12-01', type: 'rest', extra: 1 }, {}]) {
      expect((await h.post(entries('aisha'), body, neha.token)).statusCode).toBe(400)
    }
  })

  it('edits only the fields sent, and null clears one', async () => {
    const made = (await h.post(entries('aisha'), { day: '2026-12-02', type: 'workout', title: 'Lower', coachNote: 'Note' }, neha.token)).json<{ entry: Entry }>().entry
    const res = await h.patch(entries('aisha', made.id), { title: 'Lower B', coachNote: null }, neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.json<{ entry: Entry }>().entry).toMatchObject({ title: 'Lower B', coachNote: null })
    expect((await h.patch(entries('aisha', made.id), {}, neha.token)).statusCode).toBe(400)
  })

  it('moves an entry to the end of another day and remembers where it came from; moving back clears that', async () => {
    const a = await seed('aisha', '2026-12-03', 'workout')
    await h.pglite.query("update coach.calendar_activities set title = 'Existing' where id <> $1 and day = '2026-12-04'", [a])
    await seed('aisha', '2026-12-04', 'rest')
    const moved = (await h.post(`${entries('aisha', a)}/move`, { day: '2026-12-04' }, neha.token)).json<{ entry: Entry }>().entry
    expect(moved).toMatchObject({ day: '2026-12-04', position: 1, movedFromDay: '2026-12-03' })
    const twice = (await h.post(`${entries('aisha', a)}/move`, { day: '2026-12-05' }, neha.token)).json<{ entry: Entry }>().entry
    expect(twice.movedFromDay).toBe('2026-12-03')
    const back = (await h.post(`${entries('aisha', a)}/move`, { day: '2026-12-03' }, neha.token)).json<{ entry: Entry }>().entry
    expect(back.movedFromDay).toBeNull()
  })

  it('moves a missed entry but never a finished one', async () => {
    const missed = await seed('aisha', '2026-11-20', 'workout', 'missed')
    expect((await h.post(`${entries('aisha', missed)}/move`, { day: '2026-12-08' }, neha.token)).statusCode).toBe(200)
    const done = await seed('aisha', '2026-11-21', 'workout', 'done')
    for (const res of [
      await h.post(`${entries('aisha', done)}/move`, { day: '2026-12-08' }, neha.token),
      await h.patch(entries('aisha', done), { title: 'X' }, neha.token),
      await h.del(entries('aisha', done), neha.token),
    ]) {
      expect(res.statusCode).toBe(409)
      expect(res.json<{ error: { code: string } }>().error.code).toBe('ENTRY_LOCKED')
    }
  })

  it('copies a workout with its exercises and sets as a fresh planned entry that keeps its draft state', async () => {
    const src = await seed('aisha', '2026-12-10', 'workout', 'done', false)
    await h.pglite.query("update coach.calendar_activities set moved_from_day = '2026-12-09', coach_note = 'Keep' where id = $1", [src])
    const ex = await h.pglite.query<{ id: string }>(
      "insert into coach.workout_exercises (gym_id, activity_id, position, label, exercise_code, exercise_name, superset_group) values ($1, $2, 0, 'A1', 'barbell-flat-bench-press', 'Bench press', 1) returning id",
      [head.gymId, src],
    )
    await h.pglite.query('insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams) values ($1, $2, 0, 8, 60000), ($1, $2, 1, 8, 62500)', [head.gymId, only(ex.rows).id])
    const res = await h.post(`${entries('aisha', src)}/copy`, { day: '2026-12-11' }, neha.token)
    expect(res.statusCode).toBe(201)
    const copy = res.json<{ entry: Entry }>().entry
    expect(copy).toMatchObject({ day: '2026-12-11', status: 'planned', movedFromDay: null, coachNote: 'Keep', published: false })
    expect(copy.id).not.toBe(src)
    const copied = await h.pglite.query<{ exercise_name: string; reps: number; weight_grams: number }>(
      'select e.exercise_name, s.reps, s.weight_grams from coach.workout_exercises e join coach.exercise_sets s on s.workout_exercise_id = e.id where e.activity_id = $1 order by s.position',
      [copy.id],
    )
    expect(copied.rows).toEqual([{ exercise_name: 'Bench press', reps: 8, weight_grams: 60000 }, { exercise_name: 'Bench press', reps: 8, weight_grams: 62500 }])
    // the source is untouched
    expect(only((await h.pglite.query<{ n: number }>('select count(*)::int as n from coach.exercise_sets where workout_exercise_id = $1', [only(ex.rows).id])).rows).n).toBe(2)
  })

  it('deletes an entry and its exercises', async () => {
    const a = await seed('aisha', '2026-12-15', 'workout')
    expect((await h.del(entries('aisha', a), neha.token)).statusCode).toBe(204)
    expect(await rows('aisha', '2026-12-15')).toEqual([])
    expect((await h.del(entries('aisha', a), neha.token)).statusCode).toBe(404)
  })

  it('writes an audit row without the note text', async () => {
    await h.post(entries('aisha'), { day: '2026-12-20', type: 'workout', coachNote: 'secret words' }, neha.token)
    const log = await h.pglite.query<{ action: string; after: unknown }>("select action, after from coach.audit_log where action like 'calendar.entry.%'")
    expect(log.rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(log.rows)).not.toContain('secret words')
  })

  it('keeps an archived client read only', async () => {
    const res = await h.post(entries('old'), { day: '2026-12-01', type: 'rest' }, neha.token)
    expect(res.statusCode).toBe(409)
    expect(res.json<{ error: { code: string } }>().error.code).toBe('CLIENT_ARCHIVED')
  })

  it('lets the head coach write for any client of the gym; others get one and the same 404', async () => {
    expect((await h.post(entries('rohan'), { day: '2026-12-01', type: 'rest' }, head.token)).statusCode).toBe(201)
    const own = await seed('aisha', '2026-12-21', 'workout')
    const denied = [
      await h.post(entries('rohan'), { day: '2026-12-01', type: 'rest' }, neha.token), // another coach's client
      await h.post(entries('aisha'), { day: '2026-12-01', type: 'rest' }, otherHead.token), // another gym's head coach
      await h.post(entries('stranger'), { day: '2026-12-01', type: 'rest' }, head.token), // another gym's client
      await h.del(entries('aisha', own), arjun.token),
      await h.del(entries('rohan', own), head.token), // entry belongs to a different client
    ]
    for (const res of denied) expect(res.statusCode).toBe(404)
    expect(new Set(denied.map((r) => r.body)).size).toBe(1)
  })

  it('moves, copies and deletes a selection in one go, all or nothing', async () => {
    const a = await seed('aisha', '2027-01-04', 'workout')
    const b = await seed('aisha', '2027-01-05', 'rest')
    const bulk = (payload: object, token = neha.token) => h.post(`${entries('aisha')}/bulk`, payload, token)

    const copied = await bulk({ action: 'copy', ids: [a, b], day: '2027-01-08' })
    expect(copied.statusCode).toBe(200)
    expect(copied.json<{ count: number }>().count).toBe(2)
    expect(await rows('aisha', '2027-01-08')).toHaveLength(2)

    expect((await bulk({ action: 'move', ids: [a, b], day: '2027-01-09' })).statusCode).toBe(200)
    expect(await rows('aisha', '2027-01-09')).toHaveLength(2)
    expect(await rows('aisha', '2027-01-04')).toHaveLength(0)

    // one finished entry stops a move or a delete, and nothing at all changes
    const done = await seed('aisha', '2027-01-10', 'workout', 'done')
    for (const payload of [{ action: 'move', ids: [a, done], day: '2027-01-11' }, { action: 'delete', ids: [b, done] }]) {
      const res = await bulk(payload)
      expect(res.statusCode).toBe(409)
      expect(res.json<{ error: { code: string } }>().error.code).toBe('ENTRY_LOCKED')
    }
    expect(await rows('aisha', '2027-01-09')).toHaveLength(2)
    // a finished entry can still be copied
    expect((await bulk({ action: 'copy', ids: [done], day: '2027-01-12' })).statusCode).toBe(200)

    expect((await bulk({ action: 'delete', ids: [a, b] })).statusCode).toBe(200)
    expect(await rows('aisha', '2027-01-09')).toHaveLength(0)
  })

  it('rejects a bad selection and keeps one coach out of another coach\'s entries', async () => {
    const own = await seed('aisha', '2027-02-01', 'rest')
    const theirs = await seed('rohan', '2027-02-01', 'rest')
    const bulk = (payload: object, token = neha.token) => h.post(`${entries('aisha')}/bulk`, payload, token)
    for (const payload of [{ action: 'move', ids: [own] }, { action: 'delete', ids: [own], day: '2027-02-02' }, { action: 'copy', ids: [], day: '2027-02-02' }, { action: 'nuke', ids: [own] }]) {
      expect((await bulk(payload)).statusCode).toBe(400)
    }
    // an entry of another client in the list makes the whole request a 404 and changes nothing
    expect((await bulk({ action: 'delete', ids: [own, theirs] })).statusCode).toBe(404)
    expect(await rows('aisha', '2027-02-01')).toHaveLength(1)
    expect((await bulk({ action: 'delete', ids: [own] }, arjun.token)).statusCode).toBe(404)
  })

  it('copies a day and a week, keeping the spacing and not copying a copy', async () => {
    const copyDays = (payload: object) => h.post(`${entries('aisha')}/copy-days`, payload, neha.token)
    await seed('aisha', '2027-03-01', 'workout') // Mon
    await seed('aisha', '2027-03-01', 'rest')
    await seed('aisha', '2027-03-03', 'workout') // Wed
    const day = await copyDays({ fromDay: '2027-03-01', days: 1, toDay: '2027-03-02' })
    expect(day.json<{ count: number }>().count).toBe(2)
    expect(await rows('aisha', '2027-03-02')).toHaveLength(2)

    // the week of 1 Mar goes to the week of 8 Mar: Mon to Mon, Tue to Tue, Wed to Wed
    const week = await copyDays({ fromDay: '2027-03-01', days: 7, toDay: '2027-03-08' })
    expect(week.json<{ count: number }>().count).toBe(5)
    expect(await rows('aisha', '2027-03-08')).toHaveLength(2)
    expect(await rows('aisha', '2027-03-09')).toHaveLength(2)
    expect(await rows('aisha', '2027-03-10')).toHaveLength(1)

    // onto overlapping days: the week shifted by one day copies only what was there before
    const shifted = await copyDays({ fromDay: '2027-03-08', days: 7, toDay: '2027-03-09' })
    expect(shifted.json<{ count: number }>().count).toBe(5)

    expect((await copyDays({ fromDay: '2027-03-01', days: 3, toDay: '2027-03-08' })).statusCode).toBe(400)
    expect((await copyDays({ fromDay: '2027-04-01', days: 7, toDay: '2027-04-08' })).json<{ count: number }>().count).toBe(0)
    expect((await h.post(`${entries('old')}/copy-days`, { fromDay: '2027-03-01', days: 1, toDay: '2027-03-02' }, neha.token)).statusCode).toBe(409)
    expect((await h.post(`${entries('rohan')}/copy-days`, { fromDay: '2027-03-01', days: 1, toDay: '2027-03-02' }, neha.token)).statusCode).toBe(404)
  })

  it('needs a sign-in', async () => {
    expect((await h.post(entries('aisha'), { day: '2026-12-01', type: 'rest' })).statusCode).toBe(401)
  })
})
