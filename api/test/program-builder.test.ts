import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'
import { seedLibrary } from './library-fixture.ts'

// The program builder API (Programs slice P3, spec section 6): AC-BLD-02 to 15 at the API level.

type Item = {
  id: string
  weekNo: number | null
  dayNo: number | null
  date: string | null
  position: number
  type: 'workout' | 'rest'
  restNote: string | null
  workout: {
    name: string
    exercises: Array<{ label: string; exercise: { name: string }; sets: unknown[] }>
  } | null
}

const UPPER = {
  name: 'Upper A',
  exercises: [
    {
      exercise: { code: 'dumbbell-bench-press' },
      supersetWithNext: true,
      sets: [
        { reps: 8, weight: 20 },
        { reps: 8, weight: 20 },
      ],
    },
    { exercise: { code: 'dumbbell-row' }, sets: [{ reps: 10 }] },
  ],
}

describe('program builder', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let other: { userId: string; token: string; gymId: string }
  let std: string
  let live: string
  let headsProgram: string

  const create = async (token: string, body: object) => {
    const res = await h.post('/v1/coach/programs', body, token)
    expect(res.statusCode).toBe(201)
    return res.json<{ program: { id: string } }>().program.id
  }
  const base = (id: string) => `/v1/coach/programs/${id}`
  const add = async (id: string, body: object, token = neha.token) => {
    const res = await h.post(`${base(id)}/days`, body, token)
    expect(res.statusCode).toBe(201)
    return res.json<{ item: Item }>().item
  }
  const week = async (id: string, n: number, token = neha.token) =>
    (await h.get(`${base(id)}/days?week=${n}`, token)).json<{ items: Item[] }>().items
  const version = (id: string) => h.count('select version::int as n from coach.programs where id = $1', [id])
  const put = (url: string, payload: object, token = neha.token) =>
    h.app.inject({ method: 'PUT', url, payload, headers: { authorization: `Bearer ${token}` } })

  beforeAll(async () => {
    h = await createHarness({ now: new Date('2026-12-01T06:00:00Z') })
    await seedLibrary(h)
    head = await h.seedHeadCoach('b-head', 'head@example.test')
    const nehaId = await h.seedUser('b-neha', 'neha@example.test')
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [
      head.gymId,
      nehaId,
    ])
    neha = { userId: nehaId, token: await h.tokenFor('b-neha') }
    other = await h.seedHeadCoach('b-other', 'other@example.test', 'Other Gym')
    std = await create(neha.token, { name: 'Hypertrophy', type: 'standard', level: 'intermediate' })
    live = await create(neha.token, { name: 'Daily WOD', type: 'live', level: 'all' })
    headsProgram = await create(head.token, { name: 'Head plan', type: 'standard', level: 'all' })
  })
  afterAll(async () => h.close())

  it('AC-BLD-02, 03, 14: adds a workout and rest days in order; each write raises the version', async () => {
    const v = await version(std)
    const w = await add(std, { weekNo: 1, dayNo: 1, type: 'workout', content: UPPER })
    expect(w).toMatchObject({ weekNo: 1, dayNo: 1, type: 'workout', position: 0 })
    expect(w.workout?.exercises.map((e) => e.label)).toEqual(['A1', 'A2'])
    const r = await add(std, { weekNo: 1, dayNo: 1, type: 'rest', restNote: 'Walk 8,000 steps' })
    expect(r).toMatchObject({ type: 'rest', restNote: 'Walk 8,000 steps', position: 1, workout: null })
    expect(await version(std)).toBe(v + 2)
    const items = await week(std, 1)
    expect(items.map((i) => i.id)).toEqual([w.id, r.id])
    expect(await version(std)).toBe(v + 2) // reading does not change it
  })

  it('AC-BLD-04: saves a workout and a rest note', async () => {
    const w = await add(std, { weekNo: 1, dayNo: 2, type: 'workout', content: UPPER })
    const res = await put(`${base(std)}/days/${w.id}`, {
      ...UPPER,
      name: 'Upper B',
      exercises: UPPER.exercises.slice(1),
    })
    expect(res.statusCode).toBe(200)
    expect(res.json<{ item: Item }>().item.workout).toMatchObject({
      name: 'Upper B',
      exercises: [{ label: 'A', exercise: { name: 'Dumbbell Row' } }],
    })
    const r = await add(std, { weekNo: 1, dayNo: 3, type: 'rest' })
    expect(
      (await put(`${base(std)}/days/${r.id}`, { restNote: 'Mobility' })).json<{ item: Item }>().item.restNote,
    ).toBe('Mobility')
  })

  it('AC-BLD-05: moves to another day and place, and it stays', async () => {
    const a = await add(std, { weekNo: 1, dayNo: 4, type: 'workout', content: UPPER })
    const b = await add(std, { weekNo: 1, dayNo: 5, type: 'rest' })
    const moved = await h.post(
      `${base(std)}/days/${a.id}/move`,
      { weekNo: 1, dayNo: 5, position: 0 },
      neha.token,
    )
    expect(moved.json<{ item: Item }>().item).toMatchObject({ dayNo: 5, position: 0 })
    const day5 = (await week(std, 1)).filter((i) => i.dayNo === 5)
    expect(day5.map((i) => i.id)).toEqual([a.id, b.id])
    expect(
      (await h.post(`${base(std)}/days/${a.id}/move`, { weekNo: 9, dayNo: 1 }, neha.token)).statusCode,
    ).toBe(400) // no week 9
    expect(
      (await h.post(`${base(std)}/days/${a.id}/move`, { date: '2026-12-02' }, neha.token)).statusCode,
    ).toBe(400) // dates are for Live
  })

  it('AC-BLD-06: a copy has its own workout; editing it leaves the original alone', async () => {
    const original = await add(std, { weekNo: 1, dayNo: 6, type: 'workout', content: UPPER })
    const res = await h.post(
      `${base(std)}/days/copy`,
      { ids: [original.id], to: { weekNo: 1, dayNo: 7 } },
      neha.token,
    )
    expect(res.statusCode).toBe(201)
    const copy = res.json<{ items: Item[] }>().items[0] as Item
    expect(copy.workout).toEqual(original.workout)
    await put(`${base(std)}/days/${copy.id}`, { ...UPPER, name: 'Changed copy' })
    const again = (await week(std, 1)).find((i) => i.id === original.id)
    expect(again?.workout?.name).toBe('Upper A')
  })

  it('AC-BLD-07: delete removes the item and its workout; adding it back restores the same content', async () => {
    const w = await add(std, { weekNo: 1, dayNo: 6, type: 'workout', content: UPPER })
    const before = await h.count('select count(*)::int as n from coach.workout_templates')
    expect((await h.del(`${base(std)}/days/${w.id}`, neha.token)).statusCode).toBe(204)
    expect(await h.count('select count(*)::int as n from coach.workout_templates')).toBe(before - 1)
    expect((await week(std, 1)).some((i) => i.id === w.id)).toBe(false)
    const back = await add(std, { weekNo: 1, dayNo: 6, type: 'workout', content: UPPER })
    expect(back.workout).toEqual(w.workout)
  })

  it('AC-BLD-09: add, rename and delete weeks; later weeks move up; the last week stays', async () => {
    const p = await create(neha.token, { name: 'Weeks', type: 'standard', level: 'all' })
    expect(
      (await h.post(`${base(p)}/weeks`, {}, neha.token)).json<{ weeks: unknown[] }>().weeks,
    ).toHaveLength(2)
    await h.post(`${base(p)}/weeks`, {}, neha.token)
    await h.patch(`${base(p)}/weeks/3`, { name: 'Deload' }, neha.token)
    await add(p, { weekNo: 3, dayNo: 1, type: 'workout', content: UPPER })
    await add(p, { weekNo: 2, dayNo: 1, type: 'rest' })
    const res = await h.del(`${base(p)}/weeks/2`, neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.json<{ weeks: Array<{ weekNo: number; name: string | null }> }>().weeks).toEqual([
      { weekNo: 1, name: null },
      { weekNo: 2, name: 'Deload' },
    ])
    expect((await week(p, 2)).map((i) => i.workout?.name)).toEqual(['Upper A'])
    await h.del(`${base(p)}/weeks/2`, neha.token)
    const last = await h.del(`${base(p)}/weeks/1`, neha.token)
    expect(last.statusCode).toBe(409)
    expect(h.errorCode(last)).toBe('LAST_WEEK')
  })

  it('AC-BLD-10 and 11: copy a week to a new one and onto an existing one (added beside); the card counts follow', async () => {
    const p = await create(neha.token, { name: 'Copy weeks', type: 'standard', level: 'all' })
    for (const day of [1, 3, 5]) await add(p, { weekNo: 1, dayNo: day, type: 'workout', content: UPPER })
    await h.patch(`${base(p)}/weeks/1`, { name: 'Build' }, neha.token)
    const res = await h.post(`${base(p)}/weeks/1/copy`, {}, neha.token)
    expect(res.statusCode).toBe(201)
    expect(res.json<{ toWeek: number; copied: number }>()).toMatchObject({ toWeek: 2, copied: 3 })
    const w2 = await week(p, 2)
    expect(w2.map((i) => i.dayNo)).toEqual([1, 3, 5])
    expect(w2[0]?.workout).toEqual((await week(p, 1))[0]?.workout)
    // onto week 2 again: added after, nothing removed
    await h.post(`${base(p)}/weeks/1/copy`, { toWeek: 2 }, neha.token)
    expect((await week(p, 2)).filter((i) => i.dayNo === 1).map((i) => i.position)).toEqual([0, 1])
    const card = (await h.get(`/v1/coach/programs?q=Copy%20weeks`, neha.token)).json<{
      programs: Array<{ weeks: number; daysPerWeek: unknown }>
    }>().programs[0]
    expect(card).toMatchObject({ weeks: 2, daysPerWeek: { min: 3, max: 3 } })
    expect((await h.post(`${base(p)}/weeks/1/copy`, { toWeek: 1 }, neha.token)).statusCode).toBe(400)
  })

  it('AC-BLD-01: a Live program uses dates, up to 2 years ahead', async () => {
    const a = await add(live, { date: '2026-12-02', type: 'workout', content: UPPER })
    await add(live, { date: '2026-12-04', type: 'rest' })
    expect(a).toMatchObject({ date: '2026-12-02', weekNo: null, dayNo: null })
    const items = (await h.get(`${base(live)}/days?from=2026-11-30&to=2026-12-06`, neha.token)).json<{
      items: Item[]
    }>().items
    expect(items.map((i) => i.date)).toEqual(['2026-12-02', '2026-12-04'])
    expect(
      (await h.post(`${base(live)}/days`, { date: '2029-12-02', type: 'rest' }, neha.token)).statusCode,
    ).toBe(400)
    expect(
      (await h.post(`${base(live)}/days`, { weekNo: 1, dayNo: 1, type: 'rest' }, neha.token)).statusCode,
    ).toBe(400)
    expect((await h.post(`${base(live)}/weeks`, {}, neha.token)).statusCode).toBe(400)
    expect((await h.get(`${base(live)}/days?from=2026-01-01&to=2026-12-31`, neha.token)).statusCode).toBe(400)
  })

  it("AC-BLD-12: read-only for a coach on a head coach's program, and for templates", async () => {
    await add(headsProgram, { weekNo: 1, dayNo: 1, type: 'workout', content: UPPER }, head.token)
    expect((await week(headsProgram, 1)).map((i) => i.workout?.name)).toEqual(['Upper A'])
    const res = await h.post(`${base(headsProgram)}/days`, { weekNo: 1, dayNo: 2, type: 'rest' }, neha.token)
    expect(res.statusCode).toBe(403)
    expect((await h.post(`${base(headsProgram)}/weeks`, {}, neha.token)).statusCode).toBe(403)
    const t = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.programs (gym_id, name, is_template) values (null, 'T', true) returning id",
        )
      ).rows,
    ).id
    await h.pglite.query('insert into coach.program_weeks (program_id, week_no) values ($1, 1)', [t])
    expect((await h.get(`${base(t)}/days?week=1`, neha.token)).statusCode).toBe(200)
    const tw = await h.post(`${base(t)}/days`, { weekNo: 1, dayNo: 1, type: 'rest' }, head.token)
    expect(tw.statusCode).toBe(403)
    expect(h.errorCode(tw)).toBe('TEMPLATE_READ_ONLY')
  })

  it('AC-BLD-13: other gyms get 404; an archived program refuses writes', async () => {
    expect((await h.get(`${base(std)}/days?week=1`, other.token)).statusCode).toBe(404)
    expect(
      (await h.post(`${base(std)}/days`, { weekNo: 1, dayNo: 1, type: 'rest' }, other.token)).statusCode,
    ).toBe(404)
    const items = await week(std, 1)
    expect((await h.del(`${base(std)}/days/${items[0]?.id}`, other.token)).statusCode).toBe(404)
    const p = await create(neha.token, { name: 'Archived', type: 'standard', level: 'all' })
    await h.post(`${base(p)}/archive`, {}, neha.token)
    const res = await h.post(`${base(p)}/days`, { weekNo: 1, dayNo: 1, type: 'rest' }, neha.token)
    expect(res.statusCode).toBe(409)
    expect(h.errorCode(res)).toBe('PROGRAM_ARCHIVED')
  })

  it('AC-BLD-15: building never touches client calendars or plan versions', async () => {
    const before = await h.count(
      'select (select count(*) from coach.calendar_activities) + (select count(*) from coach.client_plan_versions) as n',
    )
    await add(std, { weekNo: 1, dayNo: 7, type: 'workout', content: UPPER })
    await h.post(`${base(std)}/weeks/1/copy`, {}, neha.token)
    expect(
      await h.count(
        'select ((select count(*) from coach.calendar_activities) + (select count(*) from coach.client_plan_versions))::int as n',
      ),
    ).toBe(Number(before))
  })
})
