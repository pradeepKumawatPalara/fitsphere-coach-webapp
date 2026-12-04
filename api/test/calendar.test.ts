import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { letterExercises, matchExerciseIds } from '../src/workouts/content.ts'
import { createHarness, type Harness } from './harness.ts'
import { seedLibrary } from './library-fixture.ts'

// Workout content and the calendar workouts API (Programs slice P2, CW-ADR-037, spec sections 5.3 and 5.8):
// AC-WRK-06 to 09 and 16 to 25.

type Exercise = {
  label: string
  block: string
  exercise: { code: string | null; name: string; logType: string | null }
  pattern: string | null
  supersetWithNext: boolean
  perSide: boolean
  sets: Array<{ reps: number | null; weightGrams: number | null; restSeconds: number | null }>
}
type Content = {
  kind: string
  name?: string
  coachNote: string | null
  warmup?: string | null
  exercises?: Exercise[]
}
type Item = {
  id: string
  day: string
  type: string
  position: number
  title: string
  status: string
  state: 'draft' | 'published' | 'changed'
  content: Content
}

const set = (reps: number, weight?: number) => ({
  reps,
  ...(weight === undefined ? {} : { weight }),
  restSeconds: 120,
})
const UPPER = {
  name: 'Upper A',
  coachNote: 'Smooth reps',
  warmup: '5 min bike',
  exercises: [
    { exercise: { code: 'dumbbell-bench-press' }, supersetWithNext: true, sets: [set(8, 20), set(8, 20)] },
    { exercise: { code: 'dumbbell-row' }, sets: [set(10, 18)] },
    { exercise: { code: 'plank' }, sets: [{ durationSeconds: 45 }] },
    { exercise: { code: 'easy-bike' }, block: 'conditioning', sets: [{ durationSeconds: 1200 }] },
  ],
}

describe('letters', () => {
  it('AC-WRK-07: a superset shares a letter and is numbered; lone ones get the next letter; conditioning starts again', () => {
    const out = letterExercises([
      { block: 'main' as const, supersetWithNext: true },
      { block: 'main' as const, supersetWithNext: false },
      { block: 'main' as const, supersetWithNext: false },
      { block: 'conditioning' as const, supersetWithNext: true },
      { block: 'main' as const, supersetWithNext: true }, // the last one cannot link to a next one
    ])
    expect(out.map((e) => e.label)).toEqual(['A1', 'A2', 'B', 'A', 'C'])
    expect(out.map((e) => e.supersetWithNext)).toEqual([true, false, false, false, false])
  })
})

describe('matchExerciseIds', () => {
  const old = (id: string, code: string | null, custom: string | null = null) => ({
    id,
    exercise_code: code,
    custom_exercise_id: custom,
  })
  const next = (code: string | null, customId: string | null = null) => ({ exercise: { code, customId } })
  it('keeps the id of the same exercise, in order, and gives new ones to the rest', () => {
    let n = 0
    const fresh = () => `new-${++n}`
    expect(
      matchExerciseIds(
        [old('a', 'bench'), old('b', 'row'), old('c', 'row'), old('d', null, 'mine')],
        [next('row'), next(null, 'mine'), next('row'), next('row'), next('bench'), next('squat')],
        fresh,
      ),
    ).toEqual(['b', 'd', 'c', 'new-1', 'a', 'new-2'])
  })
  it('matches nothing for a workout with no exercises yet', () => {
    expect(matchExerciseIds([], [next('row')], () => 'x')).toEqual(['x'])
  })
})

describe('calendar workouts', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let other: { userId: string; token: string; gymId: string }
  let aisha: string
  let rohan: string
  let otherClient: string

  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [
      head.gymId,
      userId,
    ])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(subject: string, gymId: string, coachUserId: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [
      gymId,
      userId,
    ])
    await h.pglite.query(
      'insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)',
      [gymId, coachUserId, userId],
    )
    return userId
  }
  const base = (client: string) => `/v1/coach/clients/${client}/calendar`
  const create = async (client: string, body: object, token = neha.token) => {
    const res = await h.post(base(client), body, token)
    expect(res.statusCode).toBe(201)
    return res.json<{ item: Item }>().item
  }
  const put = (client: string, id: string, body: object, token = neha.token) =>
    h.app.inject({
      method: 'PUT',
      url: `${base(client)}/${id}`,
      payload: body,
      headers: { authorization: `Bearer ${token}` },
    })
  const version = async (client: string) =>
    h.count(
      'select coalesce((select version from coach.client_plan_versions where client_user_id = $1), 0)::int as n',
      [client],
    )
  const visible = (client: string) =>
    h.pglite.query<{ id: string; title: string | null; deleted: boolean; day: string }>(
      'select id, title, deleted, day::text as day from coach_client.plan_activities where client_user_id = $1 order by day, position',
      [client],
    )
  const visibleExercises = (activity: string) =>
    h.pglite.query<{ label: string; exercise_name: string }>(
      'select label, exercise_name from coach_client.plan_exercises where activity_id = $1 order by position',
      [activity],
    )

  beforeAll(async () => {
    h = await createHarness()
    await seedLibrary(h)
    head = await h.seedHeadCoach('w-head', 'head@example.test')
    await h.pglite.query("update coach.member_profiles set weight_unit = 'kg' where user_id = $1", [
      head.userId,
    ])
    neha = await addCoach('w-neha')
    arjun = await addCoach('w-arjun')
    other = await h.seedHeadCoach('w-other', 'other@example.test', 'Other Gym')
    aisha = await addClient('w-aisha', head.gymId, neha.userId)
    rohan = await addClient('w-rohan', head.gymId, neha.userId)
    otherClient = await addClient('w-other-client', other.gymId, other.userId)
  })
  afterAll(async () => h.close())

  it('AC-WRK-25: calendar items written before 0018 stay visible (published by default)', async () => {
    await h.pglite.query(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title) values ($1, $2, '2026-11-20', 'workout', 'Old plan')",
      [head.gymId, rohan],
    )
    expect((await visible(rohan)).rows.map((r) => r.title)).toEqual(['Old plan'])
  })

  it('AC-WRK-06, 07, 16 and 18: a new workout is a draft with the library names and worked-out letters, invisible to the client', async () => {
    const before = await version(aisha)
    const item = await create(aisha, {
      day: '2026-12-07',
      type: 'workout',
      content: { ...UPPER, exercises: UPPER.exercises.map((e, i) => (i === 0 ? { ...e } : e)) },
    })
    expect(item).toMatchObject({
      day: '2026-12-07',
      type: 'workout',
      state: 'draft',
      title: 'Upper A',
      status: 'planned',
    })
    const ex = item.content.exercises ?? []
    expect(ex.map((e) => e.label)).toEqual(['A1', 'A2', 'B', 'A'])
    expect(ex.map((e) => e.exercise.name)).toEqual([
      'Dumbbell Bench Press',
      'Dumbbell Row',
      'Plank',
      'Stationary Bike',
    ])
    expect(ex[0]?.sets).toHaveLength(2)
    expect(ex[0]?.sets[0]).toMatchObject({ reps: 8, weightGrams: 20000, restSeconds: 120 })
    expect(item.content).toMatchObject({ coachNote: 'Smooth reps', warmup: '5 min bike' })
    expect((await visible(aisha)).rows).toEqual([])
    expect(await version(aisha)).toBe(before)
    // read back
    const again = (await h.get(`${base(aisha)}/${item.id}`, neha.token)).json<{ item: Item }>().item
    expect(again.content).toEqual(item.content)
  })

  it('AC-WRK-16: no free-text exercises; the library name wins over a sent name', async () => {
    for (const exercises of [
      [{ exercise: { name: 'My made-up move' }, sets: [set(5)] }],
      [{ exercise: { code: 'not-a-real-code' }, sets: [set(5)] }],
      [{ exercise: { code: 'back-squat', name: 'Renamed' }, sets: [set(5)] }],
    ]) {
      const res = await h.post(
        base(aisha),
        { day: '2026-12-08', type: 'workout', content: { name: 'X', exercises } },
        neha.token,
      )
      expect(res.statusCode).toBe(400)
    }
  })

  it('AC-WRK-08: limits are enforced and nothing changes', async () => {
    const tooMany = Array.from({ length: 31 }, () => ({
      exercise: { code: 'plank' },
      sets: [{ durationSeconds: 30 }],
    }))
    const tooManySets = [
      { exercise: { code: 'plank' }, sets: Array.from({ length: 21 }, () => ({ durationSeconds: 30 })) },
    ]
    const before = await h.count(
      'select count(*)::int as n from coach.calendar_activities where client_user_id = $1',
      [aisha],
    )
    for (const content of [
      { name: 'X', exercises: tooMany },
      { name: 'X', exercises: tooManySets },
      { name: 'x'.repeat(81), exercises: [] },
      {
        name: 'X',
        exercises: [{ exercise: { customId: '00000000-0000-4000-8000-000000000000' }, sets: [set(5)] }],
      },
    ]) {
      expect(
        (await h.post(base(aisha), { day: '2026-12-08', type: 'workout', content }, neha.token)).statusCode,
      ).toBe(400)
    }
    expect(
      await h.count('select count(*)::int as n from coach.calendar_activities where client_user_id = $1', [
        aisha,
      ]),
    ).toBe(before)
  })

  it("AC-WRK-08: another gym's custom exercise is refused; the gym's own is accepted", async () => {
    const theirs = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.exercises (gym_id, name) values ($1, 'Their move') returning id",
          [other.gymId],
        )
      ).rows,
    ).id
    const mine = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.exercises (gym_id, name, equipment) values ($1, 'Sled push', 'Sled') returning id",
          [head.gymId],
        )
      ).rows,
    ).id
    expect(
      (
        await h.post(
          base(aisha),
          {
            day: '2026-12-08',
            type: 'workout',
            content: { name: 'X', exercises: [{ exercise: { customId: theirs }, sets: [set(5)] }] },
          },
          neha.token,
        )
      ).statusCode,
    ).toBe(400)
    const ok = await create(aisha, {
      day: '2026-12-08',
      type: 'workout',
      content: {
        name: 'Sled day',
        exercises: [{ exercise: { customId: mine }, sets: [{ distanceMetres: 20 }] }],
      },
    })
    expect(ok.content.exercises?.[0]?.exercise).toMatchObject({ code: null, name: 'Sled push' })
  })

  it('AC-WRK-09: weight in lb is stored in grams', async () => {
    const item = await create(aisha, {
      day: '2026-12-09',
      type: 'workout',
      content: {
        name: 'Lb day',
        weightUnit: 'lb',
        exercises: [{ exercise: { code: 'back-squat' }, sets: [set(5, 135)] }],
      },
    })
    const grams = item.content.exercises?.[0]?.sets[0]?.weightGrams ?? 0
    expect(grams).toBe(61235)
    expect(Math.round((grams / 453.59237) * 2) / 2).toBe(135)
  })

  it('AC-WRK-17: a pattern typed for an exercise is kept for the gym and filled in next time', async () => {
    await create(aisha, {
      day: '2026-12-10',
      type: 'workout',
      content: {
        name: 'P',
        exercises: [{ exercise: { code: 'back-squat' }, pattern: 'Squat', sets: [set(5)] }],
      },
    })
    const next = await create(aisha, {
      day: '2026-12-11',
      type: 'workout',
      content: { name: 'P2', exercises: [{ exercise: { code: 'back-squat' }, sets: [set(5)] }] },
    })
    expect(next.content.exercises?.[0]?.pattern).toBe(null) // a draft keeps what was sent ...
    expect(
      await h.count(
        "select count(*)::int as n from coach.gym_exercise_patterns where gym_id = $1 and exercise_code = 'back-squat' and pattern = 'Squat'",
        [head.gymId],
      ),
    ).toBe(1)
    const found = (await h.get('/v1/coach/exercises?q=back%20squat', neha.token)).json<{
      exercises: Array<{ code: string; pattern: string | null }>
    }>()
    expect(found.exercises.find((e) => e.code === 'back-squat')?.pattern).toBe('Squat') // ... and the picker fills it in
    expect(
      await h.count('select count(*)::int as n from coach.gym_exercise_patterns where gym_id = $1', [
        other.gymId,
      ]),
    ).toBe(0)
  })

  it('AC-WRK-19, 20: publish shows it to the client and raises the version; edits wait for the next Publish; Discard goes back', async () => {
    const item = await create(aisha, { day: '2026-12-14', type: 'workout', content: UPPER })
    const v0 = await version(aisha)
    const pub = await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)
    expect(pub.statusCode).toBe(200)
    expect(pub.json<{ item: Item }>().item.state).toBe('published')
    expect(await version(aisha)).toBe(v0 + 1)
    expect((await visible(aisha)).rows.map((r) => r.title)).toEqual(['Upper A'])
    expect((await visibleExercises(item.id)).rows.map((r) => r.label)).toEqual(['A1', 'A2', 'B', 'A'])
    expect(
      await h.count('select count(*)::int as n from coach_client.plan_sets where activity_id = $1', [
        item.id,
      ]),
    ).toBe(5)

    // edit: held
    const edited = await put(aisha, item.id, {
      ...UPPER,
      name: 'Upper A v2',
      exercises: UPPER.exercises.slice(0, 1).map((e) => ({ ...e, supersetWithNext: false })),
    })
    expect(edited.statusCode).toBe(200)
    expect(edited.json<{ item: Item }>().item).toMatchObject({ state: 'changed', title: 'Upper A v2' })
    expect(await version(aisha)).toBe(v0 + 1)
    expect((await visible(aisha)).rows.map((r) => r.title)).toEqual(['Upper A'])
    expect((await visibleExercises(item.id)).rows).toHaveLength(4)

    // discard
    const discarded = (await h.post(`${base(aisha)}/${item.id}/discard`, {}, neha.token)).json<{
      item: Item
    }>().item
    expect(discarded).toMatchObject({ state: 'published', title: 'Upper A' })
    expect(discarded.content.exercises?.map((e) => e.label)).toEqual(['A1', 'A2', 'B', 'A'])
    expect(discarded.content.exercises?.[0]?.supersetWithNext).toBe(true)

    // edit and publish again
    await put(aisha, item.id, { ...UPPER, name: 'Upper A v3', exercises: UPPER.exercises.slice(2, 3) })
    await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)
    expect(await version(aisha)).toBe(v0 + 2)
    expect((await visible(aisha)).rows.map((r) => r.title)).toEqual(['Upper A v3'])
    expect((await visibleExercises(item.id)).rows).toEqual([{ label: 'A', exercise_name: 'Plank' }])
  })

  it('an exercise keeps its id when the coach edits and publishes again (the client\'s marks hang on it)', async () => {
    const item = await create(aisha, { day: '2026-12-16', type: 'workout', content: UPPER })
    await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)
    const idsByCode = async () =>
      new Map(
        (
          await h.pglite.query<{ id: string; exercise_code: string }>(
            'select id, exercise_code from coach.workout_exercises where activity_id = $1 order by position',
            [item.id],
          )
        ).rows.map((r) => [r.exercise_code, r.id]),
      )
    const before = await idsByCode()

    // reorder, change a set, drop Plank, add a second Dumbbell Row
    const [bench, row, , bike] = UPPER.exercises
    const edited = {
      ...UPPER,
      exercises: [
        { ...row, sets: [set(12, 20)] },
        { ...bench, supersetWithNext: false },
        { ...row, sets: [set(8, 16)] },
        bike,
      ],
    }
    expect((await put(aisha, item.id, edited)).statusCode).toBe(200)
    expect((await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)).statusCode).toBe(200)
    const after = await h.pglite.query<{ id: string; exercise_code: string; position: number }>(
      'select id, exercise_code, position from coach.workout_exercises where activity_id = $1 order by position',
      [item.id],
    )
    expect(after.rows.map((r) => r.exercise_code)).toEqual([
      'dumbbell-row',
      'dumbbell-bench-press',
      'dumbbell-row',
      'easy-bike',
    ])
    // kept: the first Row, the Bench Press and the Bike keep their ids, whatever their new place
    expect(after.rows[0]?.id).toBe(before.get('dumbbell-row'))
    expect(after.rows[1]?.id).toBe(before.get('dumbbell-bench-press'))
    expect(after.rows[3]?.id).toBe(before.get('easy-bike'))
    // new: the second Row is a new exercise; the removed Plank is gone
    expect(after.rows[2]?.id).not.toBe(before.get('dumbbell-row'))
    expect(after.rows.map((r) => r.id)).not.toContain(before.get('plank'))
    // the sets were rewritten, with no leftovers
    const sets = await h.pglite.query<{ reps: number }>(
      'select s.reps from coach.exercise_sets s join coach.workout_exercises e on e.id = s.workout_exercise_id where e.activity_id = $1 and e.id = $2',
      [item.id, before.get('dumbbell-row')],
    )
    expect(sets.rows.map((r) => r.reps)).toEqual([12])
    expect((await visibleExercises(item.id)).rows).toHaveLength(4)
  })

  it('a never-published draft cannot be discarded; publishing twice changes nothing', async () => {
    const item = await create(aisha, { day: '2026-12-15', type: 'rest', content: { coachNote: 'Walk' } })
    const res = await h.post(`${base(aisha)}/${item.id}/discard`, {}, neha.token)
    expect(res.statusCode).toBe(409)
    expect(h.errorCode(res)).toBe('NEVER_PUBLISHED')
    await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)
    const v = await version(aisha)
    await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)
    expect(await version(aisha)).toBe(v)
    expect((await visible(aisha)).rows.some((r) => r.title === 'Rest day')).toBe(true)
  })

  it('AC-WRK-21: move and delete of a published item show at once; restore undoes a delete', async () => {
    const item = await create(rohan, { day: '2026-12-21', type: 'workout', content: UPPER })
    await h.post(`${base(rohan)}/${item.id}/publish`, {}, neha.token)
    const v = await version(rohan)
    const moved = await h.post(`${base(rohan)}/${item.id}/move`, { day: '2026-12-22' }, neha.token)
    expect(moved.json<{ item: Item }>().item.day).toBe('2026-12-22')
    expect(await version(rohan)).toBe(v + 1)
    expect((await visible(rohan)).rows.find((r) => r.id === item.id)?.day).toBe('2026-12-22')

    expect((await h.del(`${base(rohan)}/${item.id}`, neha.token)).statusCode).toBe(204)
    expect(await version(rohan)).toBe(v + 2)
    expect((await visible(rohan)).rows.find((r) => r.id === item.id)).toMatchObject({
      deleted: true,
      title: null,
    })
    expect((await visibleExercises(item.id)).rows).toEqual([])
    const list = (await h.get(`${base(rohan)}?from=2026-12-20&to=2026-12-27`, neha.token)).json<{
      items: Item[]
    }>().items
    expect(list.map((i) => i.id)).not.toContain(item.id)

    const restored = await h.post(`${base(rohan)}/${item.id}/restore`, {}, neha.token)
    expect(restored.statusCode).toBe(200)
    expect(await version(rohan)).toBe(v + 3)
    expect((await visible(rohan)).rows.find((r) => r.id === item.id)?.deleted).toBe(false)
  })

  it('AC-WRK-22: copy makes drafts with the same content on the target days; originals unchanged', async () => {
    const a = await create(rohan, { day: '2026-12-28', type: 'workout', content: UPPER })
    const b = await create(rohan, { day: '2026-12-29', type: 'rest', content: { coachNote: 'Mobility' } })
    await h.post(`${base(rohan)}/${a.id}/publish`, {}, neha.token)
    const v = await version(rohan)
    const res = await h.post(`${base(rohan)}/copy`, { ids: [a.id, b.id], offsetDays: 7 }, neha.token)
    expect(res.statusCode).toBe(201)
    const copies = res.json<{ items: Item[] }>().items
    expect(copies.map((c) => [c.day, c.state, c.type])).toEqual([
      ['2027-01-04', 'draft', 'workout'],
      ['2027-01-05', 'draft', 'rest'],
    ])
    expect(copies[0]?.content.exercises?.map((e) => e.label)).toEqual(['A1', 'A2', 'B', 'A'])
    expect(copies[1]?.content.coachNote).toBe('Mobility')
    expect(await version(rohan)).toBe(v)
    const one = (await h.post(`${base(rohan)}/copy`, { ids: [a.id], toDay: '2027-01-10' }, neha.token)).json<{
      items: Item[]
    }>().items
    expect(one[0]?.day).toBe('2027-01-10')
    expect(
      (await h.post(`${base(rohan)}/copy`, { ids: [a.id], toDay: '2027-01-10', offsetDays: 1 }, neha.token))
        .statusCode,
    ).toBe(400)
  })

  it('Publish week publishes the drafts and changes in a range only', async () => {
    const d1 = await create(rohan, { day: '2027-02-01', type: 'workout', content: UPPER })
    const d2 = await create(rohan, { day: '2027-02-03', type: 'rest' })
    const outside = await create(rohan, { day: '2027-02-10', type: 'rest' })
    const res = await h.post(`${base(rohan)}/publish`, { from: '2027-02-01', to: '2027-02-07' }, neha.token)
    expect(res.json<{ published: number }>().published).toBe(2)
    const ids = (await visible(rohan)).rows.map((r) => r.id)
    expect(ids).toEqual(expect.arrayContaining([d1.id, d2.id]))
    expect(ids).not.toContain(outside.id)
  })

  it("AC-WRK-23: the version does not change for another client's items and is not readable by another gym", async () => {
    const before = await version(aisha)
    const item = await create(rohan, { day: '2027-03-01', type: 'rest' })
    await h.post(`${base(rohan)}/${item.id}/publish`, {}, neha.token)
    expect(await version(aisha)).toBe(before)
    const seen = await h.app.inject({
      method: 'GET',
      url: `${base(rohan)}?from=2027-03-01&to=2027-03-02`,
      headers: { authorization: `Bearer ${other.token}` },
    })
    expect(seen.statusCode).toBe(404)
  })

  it('AC-WRK-24: access, archived clients and done workouts', async () => {
    const item = await create(aisha, { day: '2027-04-01', type: 'workout', content: UPPER })
    // another coach: 404 everywhere
    expect((await h.get(`${base(aisha)}?from=2027-04-01&to=2027-04-07`, arjun.token)).statusCode).toBe(404)
    expect((await h.get(`${base(aisha)}/${item.id}`, arjun.token)).statusCode).toBe(404)
    expect((await h.post(`${base(aisha)}/${item.id}/publish`, {}, arjun.token)).statusCode).toBe(404)
    expect(
      (await h.post(base(otherClient), { day: '2027-04-01', type: 'rest' }, neha.token)).statusCode,
    ).toBe(404)
    // the head coach reaches any client of the gym
    expect((await h.get(`${base(aisha)}/${item.id}`, head.token)).statusCode).toBe(200)
    // a done workout can be edited and published again (CW-ADR-037 point 8), but not moved or deleted
    await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)
    await h.pglite.query("update coach.calendar_activities set status = 'done' where id = $1", [item.id])
    const edited = await put(aisha, item.id, { ...UPPER, name: 'Upper A (changed)' })
    expect(edited.statusCode).toBe(200)
    expect(edited.json<{ item: Item }>().item.state).toBe('changed')
    expect((await h.post(`${base(aisha)}/${item.id}/publish`, {}, neha.token)).statusCode).toBe(200)
    for (const res of [
      await h.post(`${base(aisha)}/${item.id}/move`, { day: '2027-04-02' }, neha.token),
      await h.del(`${base(aisha)}/${item.id}`, neha.token),
    ]) {
      expect(res.statusCode).toBe(409)
      expect(h.errorCode(res)).toBe('WORKOUT_DONE')
    }
    // an archived client's calendar is read-only
    await h.pglite.query(
      "update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1",
      [rohan],
    )
    await h.pglite.query(
      "update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1",
      [rohan],
    )
    expect((await h.get(`${base(rohan)}?from=2027-02-01&to=2027-02-07`, neha.token)).statusCode).toBe(200)
    const res = await h.post(base(rohan), { day: '2027-04-01', type: 'rest' }, neha.token)
    expect(res.statusCode).toBe(409)
    expect(h.errorCode(res)).toBe('CLIENT_ARCHIVED')
  })

  it('checks the date range', async () => {
    expect((await h.get(`${base(aisha)}?from=2027-01-01&to=2027-04-01`, neha.token)).statusCode).toBe(400)
    expect((await h.get(`${base(aisha)}?from=2027-01-10&to=2027-01-01`, neha.token)).statusCode).toBe(400)
    expect((await h.get(`${base(aisha)}?from=bad&to=2027-01-01`, neha.token)).statusCode).toBe(400)
  })
})
