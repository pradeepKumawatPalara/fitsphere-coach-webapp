import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bestSetIndex, epley, metricsOf, nameMatches } from '../src/routes/exercise-history.ts'
import { createHarness, type Harness } from './harness.ts'

// D07.4: search what a client logged (GET /exercise-history), CW-D-26 (🟡 Proposed). Read only.

describe('nameMatches (the search rule of board 02c)', () => {
  it('matches everything when nothing is typed', () => {
    expect(nameMatches('Bench press', '', false)).toBe(true)
    expect(nameMatches('Bench press', '   ', true)).toBe(true)
  })
  it('close match: "dumble" finds every dumbbell exercise, and not the others', () => {
    for (const n of ['Dumbbell thruster', 'Incline dumbbell press', 'Dumbbell Romanian deadlift'])
      expect(nameMatches(n, 'Dumble', false)).toBe(true)
    expect(nameMatches('Bench press', 'Dumble', false)).toBe(false)
    expect(nameMatches('Back squat', 'Dumble', false)).toBe(false)
  })
  it('close match: every typed word must match, and abbreviations expand', () => {
    expect(nameMatches('Incline dumbbell press', 'db press', false)).toBe(true)
    expect(nameMatches('Dumbbell row', 'db press', false)).toBe(false)
    expect(nameMatches('Romanian deadlift', 'rdl', false)).toBe(true)
    expect(nameMatches('Overhead press', 'ohp', false)).toBe(true)
  })
  it('exact match: the whole name, ignoring case', () => {
    expect(nameMatches('Bench press', 'bench PRESS', true)).toBe(true)
    expect(nameMatches('Incline bench press', 'bench press', true)).toBe(false)
    expect(nameMatches('Dumbbell row', 'dumble', true)).toBe(false)
  })
})

describe('maths', () => {
  it('Epley estimate and the best set', () => {
    expect(epley(60, 8)).toBeCloseTo(76)
    const sets = [
      { reps: 8, weightGrams: 60000, seconds: null },
      { reps: 6, weightGrams: 62500, seconds: null },
      { reps: null, weightGrams: null, seconds: 45 },
    ]
    expect(bestSetIndex(sets)).toBe(0) // 60 x 8 estimates 76 kg, 62.5 x 6 estimates 75 kg
    expect(bestSetIndex([{ reps: null, weightGrams: null, seconds: 30 }])).toBeNull()
  })
  it('metrics: best set, 1-rep max, sessions and the change in top weight', () => {
    const m = metricsOf([
      { day: '2027-05-09', workoutTitle: null, name: 'Bench press', sets: [{ reps: 8, weightGrams: 55000, seconds: null }] },
      { day: '2027-05-23', workoutTitle: null, name: 'bench press', sets: [{ reps: 8, weightGrams: 60000, seconds: null }, { reps: 6, weightGrams: 62500, seconds: null }] },
      { day: '2027-05-16', workoutTitle: null, name: 'Plank', sets: [{ reps: null, weightGrams: null, seconds: 45 }] },
    ])
    const bench = m.find((x) => x.name.toLowerCase() === 'bench press')
    expect(bench).toMatchObject({
      sessions: 2,
      firstDay: '2027-05-09',
      lastDay: '2027-05-23',
      topWeightFirstGrams: 55000,
      topWeightLastGrams: 62500,
      estimatedOneRepMaxGrams: 76000,
      bestSet: { weightGrams: 60000, reps: 8, day: '2027-05-23' },
    })
    const plank = m.find((x) => x.name === 'Plank')
    expect(plank).toMatchObject({ sessions: 1, bestSet: null, estimatedOneRepMaxGrams: null, topWeightLastGrams: null })
    expect(m.map((x) => x.name.toLowerCase())).toEqual(['bench press', 'plank']) // newest first
  })
})

describe('exercise history', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let aisha: string

  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  const log = (day: string, at: string, exercises: unknown) =>
    h.pglite.query(
      'insert into app.workouts (user_id, id, day, exercises, recorded_at) values ($1, gen_random_uuid(), $2, $3, $4)',
      [aisha, day, JSON.stringify(exercises), at],
    )
  const sets = (...s: Array<[number, number]>) => s.map(([kg, reps]) => ({ reps, weightGrams: kg * 1000, seconds: null }))
  const history = (qs: string, token = neha.token, client = aisha) =>
    h.get(`/v1/coach/clients/${client}/exercise-history${qs}`, token)

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('h-head', 'head@example.test')
    neha = await addCoach('h-neha')
    arjun = await addCoach('h-arjun')
    aisha = await h.seedUser('h-aisha', 'h-aisha@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, aisha])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, neha.userId, aisha])
    await h.pglite.query(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, status) values ($1, $2, '2027-05-09', 'workout', 'Upper A', 0, 'done')",
      [head.gymId, aisha],
    )
    await log('2027-05-09', '2027-05-09T12:00:00Z', [
      { name: 'Bench press', sets: sets([55, 8], [55, 8]) },
      { name: 'Incline dumbbell press', sets: sets([14, 10]) },
    ])
    await log('2027-05-16', '2027-05-16T12:00:00Z', [
      { name: 'Bench press', sets: sets([60, 8], [62.5, 6]) },
      { name: 'Dumbbell thruster', sets: sets([10, 12]) },
    ])
  })
  afterAll(async () => h.close())

  it('counts all three tabs and pages the tab asked for, newest first, with the workout title', async () => {
    const res = await history('?q=bench')
    expect(res.statusCode).toBe(200)
    const body = res.json<{ counts: object; items: Array<{ day: string; workoutTitle: string | null; bestSetIndex: number | null }>; hasMore: boolean }>()
    expect(body.counts).toEqual({ exercises: 2, workouts: 2, metrics: 1 })
    expect(body.items.map((i) => i.day)).toEqual(['2027-05-16', '2027-05-09'])
    expect(body.items[1]?.workoutTitle).toBe('Upper A')
    expect(body.items[0]?.workoutTitle).toBeNull() // no calendar workout that day
    expect(body.items[0]?.bestSetIndex).toBe(0) // 60 x 8 = 76 beats 62.5 x 6 = 75
    expect(body.hasMore).toBe(false)
  })

  it('close match is the default and exact match is a switch', async () => {
    const close = (await history('?q=dumble')).json<{ counts: { exercises: number } }>()
    expect(close.counts.exercises).toBe(2) // incline dumbbell press, dumbbell thruster
    expect((await history('?q=dumble&exact=1')).json<{ counts: { exercises: number } }>().counts.exercises).toBe(0)
    expect((await history('?q=BENCH%20press&exact=1')).json<{ counts: { exercises: number } }>().counts.exercises).toBe(2)
  })

  it('the workouts and metrics tabs', async () => {
    const wo = (await history('?q=dumble&tab=workouts')).json<{ items: Array<{ day: string; names: string[] }> }>()
    expect(wo.items).toEqual([
      { day: '2027-05-16', title: null, names: ['Dumbbell thruster'] },
      { day: '2027-05-09', title: 'Upper A', names: ['Incline dumbbell press'] },
    ])
    const me = (await history('?q=bench&tab=metrics')).json<{ items: Array<{ sessions: number; estimatedOneRepMaxGrams: number; topWeightFirstGrams: number; topWeightLastGrams: number }> }>()
    expect(me.items[0]).toMatchObject({ sessions: 2, estimatedOneRepMaxGrams: 76000, topWeightFirstGrams: 55000, topWeightLastGrams: 62500 })
  })

  it('pages with limit and offset', async () => {
    const first = (await history('?limit=2&offset=0')).json<{ items: unknown[]; hasMore: boolean; counts: { exercises: number } }>()
    expect(first.counts.exercises).toBe(4)
    expect(first.items).toHaveLength(2)
    expect(first.hasMore).toBe(true)
    const second = (await history('?limit=2&offset=2')).json<{ items: unknown[]; hasMore: boolean }>()
    expect(second.items).toHaveLength(2)
    expect(second.hasMore).toBe(false)
  })

  it('gives a client with nothing logged an empty answer', async () => {
    const empty = await h.seedUser('h-empty', 'h-empty@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, empty])
    const res = await history('', head.token, empty)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ tab: 'exercises', counts: { exercises: 0, workouts: 0, metrics: 0 }, items: [], hasMore: false })
  })

  it('gives the head coach access, another coach or a wrong id the same 404, and rejects a bad query', async () => {
    expect((await history('', head.token)).statusCode).toBe(200)
    expect((await history('', arjun.token)).statusCode).toBe(404)
    expect((await history('', neha.token, '11111111-1111-4111-8111-111111111111')).statusCode).toBe(404)
    expect((await history('', neha.token, 'not-an-id')).statusCode).toBe(404)
    expect((await history('?tab=nope')).statusCode).toBe(400)
    expect((await history('?limit=500')).statusCode).toBe(400)
  })
})
