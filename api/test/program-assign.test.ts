import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'
import { seedLibrary } from './library-fixture.ts'

// Assigning programs and sending changes to clients (Programs slice P4, spec section 7): AC-ASG-01 to 15.
// "Today" is fixed at 1 Dec 2026 (Asia/Kolkata).

const UPPER = {
  name: 'Upper A',
  exercises: [{ exercise: { code: 'dumbbell-bench-press' }, sets: [{ reps: 8, weight: 20 }] }],
}
const LOWER = {
  name: 'Lower A',
  exercises: [{ exercise: { code: 'back-squat' }, sets: [{ reps: 5, weight: 60 }] }],
}

type Row = {
  id: string
  day: string
  type: string
  title: string
  deleted: boolean
  training_id: string | null
}

describe('assign and sync', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let other: { userId: string; token: string; gymId: string }
  const client: Record<string, string> = {}
  let std: string
  let live: string

  const base = (id: string) => `/v1/coach/programs/${id}`
  const put = (url: string, payload: object, token: string) =>
    h.app.inject({ method: 'PUT', url, payload, headers: { authorization: `Bearer ${token}` } })
  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [
      head.gymId,
      userId,
    ])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(key: string, name: string, coachUserId: string, gymId = head.gymId) {
    const userId = await h.seedUser(`a-${key}`, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [
      gymId,
      userId,
    ])
    await h.pglite.query(
      'insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)',
      [gymId, coachUserId, userId],
    )
    client[key] = userId
    return userId
  }
  const program = async (token: string, body: object) =>
    (await h.post('/v1/coach/programs', body, token)).json<{ program: { id: string } }>().program.id
  const addDay = async (id: string, body: object, token = neha.token) =>
    (await h.post(`${base(id)}/days`, body, token)).json<{ item: { id: string } }>().item.id
  const assign = (id: string, body: object, token = neha.token) => h.post(`${base(id)}/assign`, body, token)
  const items = async (key: string) =>
    (
      await h.pglite.query<Row>(
        'select id, day::text as day, type, title, deleted_at is not null as deleted, training_id from coach.calendar_activities where client_user_id = $1 order by day, position',
        [client[key]],
      )
    ).rows
  const visible = async (key: string) =>
    (
      await h.pglite.query<{ day: string; title: string }>(
        'select day::text as day, title from coach_client.plan_activities where client_user_id = $1 and not deleted order by day, position',
        [client[key]],
      )
    ).rows
  const version = (key: string) =>
    h.count(
      'select coalesce((select version from coach.client_plan_versions where client_user_id = $1), 0)::int as n',
      [client[key]],
    )

  beforeAll(async () => {
    h = await createHarness({ now: new Date('2026-12-01T06:00:00Z') })
    await seedLibrary(h)
    head = await h.seedHeadCoach('a-head', 'head@example.test')
    neha = await addCoach('a-neha')
    arjun = await addCoach('a-arjun')
    other = await h.seedHeadCoach('a-other', 'other@example.test', 'Other Gym')
    await addClient('aisha', 'Aisha Khan', neha.userId)
    await addClient('rohan', 'Rohan Das', neha.userId)
    await addClient('meera', 'Meera Iyer', arjun.userId)
    await addClient('kabir', 'Kabir Shah', neha.userId)
    await addClient('zoe', 'Zoe Other', other.userId, other.gymId)

    std = await program(neha.token, { name: 'Two weeks', type: 'standard', level: 'all' })
    await h.post(`${base(std)}/weeks`, {}, neha.token)
    await addDay(std, { weekNo: 1, dayNo: 1, type: 'workout', content: UPPER })
    await addDay(std, { weekNo: 1, dayNo: 3, type: 'rest', restNote: 'Walk' })
    await addDay(std, { weekNo: 2, dayNo: 1, type: 'workout', content: LOWER })
    live = await program(neha.token, { name: 'WOD', type: 'live', level: 'all' })
    await addDay(live, { date: '2026-12-05', type: 'workout', content: UPPER })
    await addDay(live, { date: '2026-12-09', type: 'workout', content: LOWER })
  })
  afterAll(async () => h.close())

  it('AC-ASG-01 and 05: Day 1 lands on the start date; items are published; the version goes up once per client', async () => {
    const before = await version('rohan')
    const res = await assign(std, { clientIds: [client.aisha], startDate: '2026-12-07' })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ assigned: 1 })
    expect((await items('aisha')).map((i) => [i.day, i.title])).toEqual([
      ['2026-12-07', 'Upper A'],
      ['2026-12-09', 'Rest day'],
      ['2026-12-14', 'Lower A'],
    ])
    expect(await visible('aisha')).toHaveLength(3)
    expect(
      await h.count(
        'select count(*)::int as n from coach_client.plan_exercises e join coach.calendar_activities a on a.id = e.activity_id where a.client_user_id = $1',
        [client.aisha],
      ),
    ).toBe(2)
    expect(await version('aisha')).toBe(1)
    expect(await version('rohan')).toBe(before)
  })

  it('AC-ASG-02: Start from week 2 Day 1 puts it on the start date and leaves week 1 out', async () => {
    await assign(std, { clientIds: [client.kabir], startDate: '2026-12-10', startFromDay: 8 })
    expect((await items('kabir')).map((i) => [i.day, i.title])).toEqual([['2026-12-10', 'Lower A']])
  })

  it('AC-ASG-04: Replace removes planned items in the period; Keep both adds beside; done items stay', async () => {
    const insert = (day: string, title: string, status = 'planned') =>
      h.pglite.query(
        "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, status) values ($1, $2, $3, 'workout', $4, $5)",
        [head.gymId, client.rohan, day, title, status],
      )
    await insert('2026-12-08', 'Old plan')
    await insert('2026-12-09', 'Done one', 'done')
    await insert('2026-12-30', 'After the program')
    await assign(std, { clientIds: [client.rohan], startDate: '2026-12-07', onConflict: 'replace' })
    const after = await items('rohan')
    expect(after.find((i) => i.title === 'Old plan')?.deleted).toBe(true)
    expect(after.find((i) => i.title === 'Done one')?.deleted).toBe(false)
    expect(after.find((i) => i.title === 'After the program')?.deleted).toBe(false)

    const keep = await h.seedUser('a-keep', 'keep@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [
      head.gymId,
      keep,
    ])
    await h.pglite.query(
      'insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)',
      [head.gymId, neha.userId, keep],
    )
    client.keep = keep
    await h.pglite.query(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title) values ($1, $2, '2026-12-07', 'workout', 'Mine')",
      [head.gymId, keep],
    )
    await assign(std, { clientIds: [keep], startDate: '2026-12-07', onConflict: 'keep' })
    expect(
      (await items('keep')).filter((i) => i.day === '2026-12-07' && !i.deleted).map((i) => i.title),
    ).toEqual(['Mine', 'Upper A'])
  })

  it('AC-ASG-03: Live gives every program date from the start date on', async () => {
    const res = await assign(live, { clientIds: [client.meera], startDate: '2026-12-06' }, head.token)
    expect(res.statusCode).toBe(201)
    expect((await items('meera')).map((i) => [i.day, i.title])).toEqual([['2026-12-09', 'Lower A']])
  })

  it('AC-ASG-06: a coach assigns only their own clients; archived clients, other gyms and programs with no gym are refused', async () => {
    expect((await assign(std, { clientIds: [client.meera], startDate: '2026-12-07' })).statusCode).toBe(404)
    expect(
      (await assign(std, { clientIds: [client.zoe], startDate: '2026-12-07' }, head.token)).statusCode,
    ).toBe(404)
    expect(
      (await assign(std, { clientIds: [client.aisha], startDate: '2026-12-07' }, other.token)).statusCode,
    ).toBe(404)
    const t = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.programs (gym_id, name, is_template) values (null, 'T', true) returning id",
        )
      ).rows,
    ).id
    const res = await assign(t, { clientIds: [client.aisha], startDate: '2026-12-07' })
    expect(res.statusCode).toBe(404) // a program with no gym is never visible
    const archived = await h.seedUser('a-arch', 'arch@example.test')
    await h.pglite.query(
      "insert into coach.gym_clients (gym_id, client_user_id, status, archived_at) values ($1, $2, 'archived', now())",
      [head.gymId, archived],
    )
    await h.pglite.query(
      "insert into coach.client_links (gym_id, coach_user_id, client_user_id, status, ended_at, end_reason) values ($1, $2, $3, 'ended', now(), 'archived')",
      [head.gymId, neha.userId, archived],
    )
    expect(h.errorCode(await assign(std, { clientIds: [archived], startDate: '2026-12-07' }))).toBe(
      'CLIENT_ARCHIVED',
    )
    // nothing was written for a refused call
    expect(
      await h.count('select count(*)::int as n from coach.trainings where client_user_id = $1', [archived]),
    ).toBe(0)
  })

  it('AC-ASG-07: at most 50 clients a call, 10 calls a minute; audited without names', async () => {
    const audit = await h.pglite.query<{ after: Record<string, unknown> }>(
      "select after from coach.audit_log where action = 'program.assign' order by id",
    )
    expect(audit.rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(audit.rows)).not.toContain('Aisha')
    // limits on a fresh API (the rate limit counts per address, which every test here shares)
    const h2 = await createHarness()
    try {
      const boss = await h2.seedHeadCoach('l-head', 'l@example.test')
      const p = (
        await h2.post('/v1/coach/programs', { name: 'L', type: 'standard', level: 'all' }, boss.token)
      ).json<{ program: { id: string } }>().program.id
      const tooMany = Array.from({ length: 51 }, () => '00000000-0000-4000-8000-000000000000')
      const codes: number[] = []
      for (let i = 0; i < 11; i += 1)
        codes.push(
          (
            await h2.post(
              `/v1/coach/programs/${p}/assign`,
              { clientIds: tooMany, startDate: '2026-12-07' },
              boss.token,
            )
          ).statusCode,
        )
      expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true)
      expect(codes[10]).toBe(429)
    } finally {
      await h2.close()
    }
  })
  it('AC-ASG-08 and 15: Clients on this program with week and progress; a coach sees only their own; the card follows', async () => {
    const list = (await h.get(`${base(std)}/clients`, head.token)).json<{
      clients: Array<{ name: string; startDate: string; week: number; ofWeeks: number; progress: number }>
    }>()
    expect(list.clients.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Aisha Khan', 'Rohan Das', 'Kabir Shah']),
    )
    expect(list.clients.find((c) => c.name === 'Aisha Khan')).toMatchObject({
      startDate: '2026-12-07',
      week: 1,
      ofWeeks: 2,
      progress: 0,
    })
    const card = (await h.get('/v1/coach/programs?q=Two%20weeks', neha.token)).json<{
      programs: Array<{ activeClients: number }>
    }>().programs[0]
    expect(card?.activeClients).toBe(4)
    const liveList = (await h.get(`${base(live)}/clients`, neha.token)).json<{ clients: unknown[] }>()
    expect(liveList.clients).toEqual([]) // Meera is Arjun's
  })

  it('AC-ASG-10, 11, 12 and 05: Publish changes updates future, untouched days only; deleted and moved days follow', async () => {
    const detail = async () =>
      (await h.get(base(std), neha.token)).json<{
        program: { pendingClients: number; syncToClients: boolean }
      }>().program
    expect((await detail()).pendingClients).toBe(0)

    const days = (await h.get(`${base(std)}/days?week=1`, neha.token)).json<{
      items: Array<{ id: string; dayNo: number; type: string }>
    }>().items
    const upper = days.find((d) => d.dayNo === 1) as { id: string }
    const rest = days.find((d) => d.type === 'rest') as { id: string }
    await put(`${base(std)}/days/${upper.id}`, { ...UPPER, name: 'Upper A v2' }, neha.token)
    await h.post(`${base(std)}/days/${rest.id}/move`, { weekNo: 1, dayNo: 4 }, neha.token)
    const week2 = (await h.get(`${base(std)}/days?week=2`, neha.token)).json<{
      items: Array<{ id: string }>
    }>().items
    await h.del(`${base(std)}/days/${week2[0]?.id}`, neha.token)
    expect((await detail()).pendingClients).toBe(4)

    // Aisha: the coach changed her Day 1 by hand; Rohan: his Day 1 is done
    const aishaDay1 = (await items('aisha')).find((i) => i.day === '2026-12-07') as Row
    await put(
      `/v1/coach/clients/${client.aisha}/calendar/${aishaDay1.id}`,
      { ...UPPER, name: 'Aisha special' },
      neha.token,
    )
    const rohanDay1 = (await items('rohan')).find(
      (i) => i.day === '2026-12-07' && !i.deleted && i.training_id,
    ) as Row
    await h.pglite.query("update coach.calendar_activities set status = 'done' where id = $1", [rohanDay1.id])

    const vAisha = await version('aisha')
    const vMeera = await version('meera')
    const res = await h.post(`${base(std)}/publish-changes`, {}, neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ clients: 4 })

    const aisha = (await items('aisha')).filter((i) => !i.deleted)
    expect(aisha.find((i) => i.day === '2026-12-07')?.title).toBe('Upper A') // hand-changed: left as it was (draft holds her change)
    expect(aisha.find((i) => i.title === 'Rest day')?.day).toBe('2026-12-10') // moved from Day 3 to Day 4
    expect(aisha.some((i) => i.title === 'Lower A')).toBe(false) // deleted in the builder
    const rohan = (await items('rohan')).filter((i) => !i.deleted && i.training_id)
    expect(rohan.find((i) => i.day === '2026-12-07')?.title).toBe('Upper A') // done: left alone
    const kabir = (await items('kabir')).filter((i) => !i.deleted)
    expect(kabir).toEqual([]) // his only day (week 2) was deleted
    const keep = (await items('keep')).filter((i) => !i.deleted && i.training_id)
    expect(keep.find((i) => i.day === '2026-12-07')?.title).toBe('Upper A v2') // untouched: updated

    expect(await version('aisha')).toBe(vAisha + 1)
    expect(await version('meera')).toBe(vMeera)
    expect((await detail()).pendingClients).toBe(0)
  })

  it('AC-ASG-03: a Live date added later reaches the client when changes are published', async () => {
    await addDay(live, { date: '2026-12-12', type: 'rest' })
    await h.post(`${base(live)}/publish-changes`, {}, neha.token)
    expect((await items('meera')).filter((i) => !i.deleted).map((i) => i.day)).toEqual([
      '2026-12-09',
      '2026-12-12',
    ])
  })

  it('AC-ASG-13: with the switch off, Publish changes is refused and clients keep what they had', async () => {
    await h.patch(base(std), { syncToClients: false }, neha.token)
    const res = await h.post(`${base(std)}/publish-changes`, {}, neha.token)
    expect(res.statusCode).toBe(409)
    expect(h.errorCode(res)).toBe('SYNC_OFF')
    expect(
      (await h.get(base(std), neha.token)).json<{ program: { pendingClients: number } }>().program
        .pendingClients,
    ).toBe(0)
    await h.patch(base(std), { syncToClients: true }, neha.token)
  })

  it('AC-ASG-09: Remove ends the training, keeps the past and removes future items not changed by hand', async () => {
    const list = (await h.get(`${base(std)}/clients`, neha.token)).json<{
      clients: Array<{ trainingId: string; name: string | null }>
    }>().clients
    // the client with no profile of their own: their name is their email (migration 0027), not null
    const keepTraining = list.find((c) => c.name === 'keep@example.test') as { trainingId: string }
    await h.pglite.query(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, training_id, status) values ($1, $2, '2026-11-20', 'workout', 'Past one', $3, 'done')",
      [head.gymId, client.keep, keepTraining.trainingId],
    )
    const res = await h.post(`${base(std)}/clients/${keepTraining.trainingId}/remove`, {}, neha.token)
    expect(res.statusCode).toBe(204)
    const left = (await items('keep')).filter((i) => !i.deleted)
    expect(left.map((i) => i.title)).toEqual(['Past one', 'Mine'])
    expect(
      await h.count("select count(*)::int as n from coach.trainings where id = $1 and status = 'removed'", [
        keepTraining.trainingId,
      ]),
    ).toBe(1)
    expect(
      (await h.post(`${base(std)}/clients/${keepTraining.trainingId}/remove`, {}, neha.token)).statusCode,
    ).toBe(404)
  })

  it('AC-ASG-14: the client app view shows active programs with settings; the coach API role cannot read it', async () => {
    const rows = await h.pglite.query<{ program_name: string; clients_can_comment: boolean }>(
      'select program_name, clients_can_comment from coach_client.plan_trainings where client_user_id = $1',
      [client.aisha],
    )
    expect(rows.rows).toEqual([{ program_name: 'Two weeks', clients_can_comment: true }])
    await expect(
      h.pglite.transaction(async (tx) => {
        await tx.exec('set local role coach_api')
        await tx.query('select * from coach_client.plan_trainings')
      }),
    ).rejects.toThrow(/permission denied/)
  })

  it('lists assignable clients with their program and planned workouts', async () => {
    const res = (await h.get(`${base(std)}/assignable?from=2026-12-07`, neha.token)).json<{
      clients: Array<{ name: string | null; currentProgram: string | null; plannedAfter: number }>
    }>()
    expect(res.clients.map((c) => c.name)).not.toContain('Meera Iyer')
    expect(res.clients.find((c) => c.name === 'Aisha Khan')).toMatchObject({ currentProgram: 'Two weeks' })
    const all = (await h.get(`${base(std)}/assignable?q=meera`, head.token)).json<{
      clients: Array<{ name: string | null }>
    }>()
    expect(all.clients.map((c) => c.name)).toEqual(['Meera Iyer'])
  })
})
