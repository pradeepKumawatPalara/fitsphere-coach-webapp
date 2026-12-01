import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { distance, queryWords, wordMatch } from '../src/workouts/exercise-search.ts'
import { createHarness, type Harness } from './harness.ts'
import { seedLibrary } from './library-fixture.ts'

// Exercise search for the picker (Programs slice P2, spec section 5.2): AC-WRK-01 to 05, 17.

type Result = {
  exercises: Array<{
    code: string | null
    customId: string | null
    name: string
    source: string
    equipment: string | null
    pattern: string | null
    logType: string | null
  }>
  equipment: Array<{ name: string; count: number }>
  patterns: Array<{ name: string; count: number }>
}

describe('close match rules', () => {
  it('matches the start of a word, and small typos in longer words', () => {
    expect(wordMatch('squa', 'squat')).toBe(0)
    expect(wordMatch('dumble', 'dumbbell')).toBe(1)
    expect(wordMatch('sq', 'squat')).toBe(0)
    expect(wordMatch('sqa', 'squat')).toBeNull() // too short for a typo
    expect(wordMatch('bench', 'squat')).toBeNull()
    expect(distance('kitten', 'sitting', 5)).toBe(3)
  })
  it('expands short forms', () => {
    expect(queryWords('db press')).toEqual(['dumbbell', 'press'])
    expect(queryWords('RDL')).toEqual(['romanian', 'deadlift'])
  })
})

describe('GET /v1/coach/exercises', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let other: { userId: string; token: string; gymId: string }
  const find = async (query: string, token = head.token) => {
    const res = await h.get(`/v1/coach/exercises?${query}`, token)
    expect(res.statusCode).toBe(200)
    return res.json<Result>()
  }
  const names = (r: Result) => r.exercises.map((e) => e.name)

  beforeAll(async () => {
    h = await createHarness()
    await seedLibrary(h)
    head = await h.seedHeadCoach('x-head', 'head@example.test')
    other = await h.seedHeadCoach('x-other', 'other@example.test', 'Other Gym')
    await h.pglite.query(
      "insert into coach.exercises (gym_id, name, equipment) values ($1, 'Box squat to 40 cm', 'Barbell')",
      [head.gymId],
    )
    await h.pglite.query(
      "insert into coach.exercises (gym_id, name, equipment) values ($1, 'Secret squat', 'Barbell')",
      [other.gymId],
    )
  })
  afterAll(async () => h.close())

  it('AC-WRK-01: "squa" lists squats, best matches first', async () => {
    const r = await find('q=squa')
    expect(names(r)).toEqual(expect.arrayContaining(['Back Squat', 'Goblet Squat', 'Air Squat']))
    expect(names(r)[0]).toBe('Squash') // the name starts with what was typed
    expect(names(r)).not.toContain('Plank')
    expect(r.exercises.find((e) => e.name === 'Back Squat')).toMatchObject({
      code: 'back-squat',
      source: 'fitsphere',
      logType: 'weight_reps',
      equipment: 'Barbell',
    })
  })

  it('AC-WRK-02: close match finds typos and short forms; every word must match', async () => {
    expect(names(await find('q=dumble'))).toEqual(
      expect.arrayContaining(['Dumbbell Bench Press', 'Dumbbell Row', 'Goblet Squat']),
    )
    expect(names(await find('q=db%20press'))).toEqual(['Dumbbell Bench Press', 'Dumbbell Shoulder Press'])
    expect(names(await find('q=rdl'))).toEqual(['Romanian Deadlift'])
    expect(names(await find('q=squat%20zzzz'))).toEqual([])
  })

  it('AC-WRK-03: the gym\'s own exercises show with source "gym"; another gym\'s never do', async () => {
    const r = await find('q=squat')
    expect(r.exercises.find((e) => e.name === 'Box squat to 40 cm')).toMatchObject({
      source: 'gym',
      code: null,
    })
    expect(names(r)).not.toContain('Secret squat')
    expect(names(await find('q=squat', other.token))).toContain('Secret squat')
  })

  it('AC-WRK-04: equipment counts match the results, and choosing one narrows them', async () => {
    const r = await find('q=squat')
    const barbell = r.equipment.find((e) => e.name === 'Barbell')
    expect(barbell?.count).toBe(2) // Back Squat and the gym's box squat
    const narrowed = await find('q=squat&equipment=Barbell')
    expect(narrowed.exercises).toHaveLength(2)
    expect(narrowed.exercises.every((e) => e.equipment === 'Barbell')).toBe(true)
  })

  it('AC-WRK-05: needs a member, caps the page, and asks for something to search', async () => {
    expect((await h.get('/v1/coach/exercises?q=squat')).statusCode).toBe(401)
    expect((await h.get('/v1/coach/exercises?q=squat&limit=51', head.token)).statusCode).toBe(400)
    expect((await find('q=s&limit=2')).exercises).toHaveLength(2)
    expect((await find('q=')).exercises).toEqual([])
  })

  it("AC-WRK-17: the gym's patterns are matched, counted and filtered, and stay in the gym", async () => {
    await h.pglite.query(
      "insert into coach.gym_exercise_patterns (gym_id, exercise_code, pattern) values ($1, 'back-squat', 'Knee dominant'), ($1, 'goblet-squat', 'Knee dominant')",
      [head.gymId],
    )
    const r = await find('q=knee')
    expect(names(r)).toEqual(expect.arrayContaining(['Back Squat', 'Goblet Squat']))
    expect(r.patterns).toEqual([{ name: 'Knee dominant', count: 2 }])
    expect((await find('pattern=Knee%20dominant')).exercises).toHaveLength(2)
    expect((await find('q=knee', other.token)).exercises).toEqual([])
  })
})
