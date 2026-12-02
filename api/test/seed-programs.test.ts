import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// The program seed files (api/seed/programs/): they write a normal program of one gym, owned by its head coach,
// only with real exercises, and can run twice (owner, 2 Dec 2026: no templates, no copying).

const FILE = new URL('../seed/programs/6-week-full-body-hypertrophy.sql', import.meta.url)
const CODES: Array<[string, string, string]> = [
  ['goblet-squat', 'Goblet squat', 'weight_reps'],
  ['dumbbell-flat-bench-press', 'Dumbbell Flat Bench Press', 'weight_reps'],
  ['lat-pulldown-wide-grip', 'Lat Pulldown (Wide Grip)', 'weight_reps'],
  ['triceps-pushdown', 'Triceps pushdown', 'weight_reps'],
  ['dumbbell-lateral-raise', 'Dumbbell lateral raise', 'weight_reps'],
  ['incline-walk', 'Incline walk', 'treadmill'],
  ['dumbbell-romanian-deadlift', 'Dumbbell Romanian deadlift', 'weight_reps'],
  ['seated-dumbbell-shoulder-press', 'Seated Dumbbell Shoulder Press', 'weight_reps'],
  ['seated-cable-row-v-handle', 'Seated Cable Row (V-Handle)', 'weight_reps'],
  ['alternating-dumbbell-curl', 'Alternating Dumbbell Curl', 'weight_reps'],
  ['hanging-knee-raise', 'Hanging knee raise', 'reps'],
  ['leg-press-45-degree', 'Leg Press (45-Degree)', 'weight_reps'],
  ['dumbbell-incline-bench-press', 'Dumbbell incline bench press', 'weight_reps'],
  ['one-arm-dumbbell-row', 'One-arm dumbbell row', 'weight_reps'],
  ['calf-raise', 'Calf Raise', 'reps'],
  ['cable-face-pull', 'Cable Face Pull', 'weight_reps'],
  ['easy-run-zone-2', 'Easy Run (Zone 2)', 'distance_time'],
]

describe('program seed: 6-Week Full-Body Hypertrophy', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let sql: string

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('t-head', 'head@example.test', 'Test Gym')
    sql = await readFile(FILE, 'utf8')
  })
  afterAll(async () => h.close())

  it('refuses to run when an exercise is not in the library', async () => {
    await expect(h.pglite.exec(sql)).rejects.toThrow(/Not in the exercise library/)
    expect(await h.count('select count(*)::int as n from coach.programs')).toBe(0)
  })

  it('writes a 6-week Standard program of Test Gym owned by its head coach, editable and assignable, and can run twice', async () => {
    for (const [code, name, logType] of CODES) {
      await h.pglite.query(
        'insert into app.exercises (code, name, exercise_group, log_type) values ($1, $2, $3, $4)',
        [code, name, 'x', logType],
      )
    }
    await h.pglite.exec(sql)
    await h.pglite.exec(sql)
    expect(
      await h.count(
        'select count(*)::int as n from coach.programs where not is_template and gym_id = $1 and owner_user_id = $2',
        [head.gymId, head.userId],
      ),
    ).toBe(1)
    expect(await h.count('select count(*)::int as n from coach.workout_templates')).toBe(30)
    expect(
      await h.count('select count(*)::int as n from coach.program_days where rest_note is not null'),
    ).toBe(12)
    expect(
      await h.count('select count(*)::int as n from coach.workout_exercises where exercise_code is null'),
    ).toBe(0)

    const list = (await h.get('/v1/coach/programs', head.token)).json<{
      programs: Array<Record<string, unknown>>
    }>()
    expect(list.programs[0]).toMatchObject({
      name: '6-Week Full-Body Hypertrophy',
      type: 'standard',
      level: 'beginner',
      canEdit: true,
      weeks: 6,
      daysPerWeek: { min: 5, max: 5 },
    })

    // Session A of week 1: five exercises, 3 sets each, RPE 8, the coach's range first in each note
    const rows = await h.pglite.query<{
      label: string
      exercise_name: string
      sets: number
      reps: number
      rpe: string
      note: string
    }>(
      `select e.label, e.exercise_name, count(s.*)::int as sets, min(s.reps) as reps, min(s.rpe)::text as rpe, e.coach_note as note
         from coach.program_days d join coach.workout_exercises e on e.workout_id = d.workout_id
         join coach.exercise_sets s on s.workout_exercise_id = e.id
        where d.week_no = 1 and d.day_no = 1 group by e.id order by e.position`,
    )
    expect(rows.rows.map((r) => r.label)).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(rows.rows[0]).toMatchObject({ exercise_name: 'Goblet squat', sets: 3, reps: 8, rpe: '8.0' })
    expect(rows.rows[0]?.note.startsWith('3 × 8–12.')).toBe(true)

    // the head coach edits it, and it can be assigned like any program
    const id = (list.programs[0] as { id: string }).id
    expect(
      (
        await h.patch(
          `/v1/coach/programs/${id}`,
          { name: '6-Week Full-Body Hypertrophy (Test Gym)' },
          head.token,
        )
      ).statusCode,
    ).toBe(200)
    const client = await h.seedUser('t-client', 'client@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [
      head.gymId,
      client,
    ])
    await h.pglite.query(
      'insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)',
      [head.gymId, head.userId, client],
    )
    const assigned = await h.post(
      `/v1/coach/programs/${id}/assign`,
      { clientIds: [client], startDate: '2026-12-07' },
      head.token,
    )
    expect(assigned.statusCode).toBe(201)
    // with a client on it, the seed refuses to replace it
    await expect(h.pglite.exec(sql)).rejects.toThrow(/Clients are on this program/)
  })
})
