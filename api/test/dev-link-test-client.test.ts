import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// Development-only helper (ask C1): links an existing FitSphere account to a coach and seeds published entries
// the phone can read through coach.client_workouts_v1. Synthetic data only.
describe('dev/link-test-client.sql', () => {
  let h: Harness
  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)

  beforeAll(async () => {
    h = await createHarness()
    await h.seedHeadCoach('link-head', 'coach@example.test')
    await h.seedUser('link-client', 'phone@example.test')
    await q(
      "insert into app.exercises (code, name, exercise_group, log_type) values ('barbell-flat-bench-press', 'Barbell Flat Bench Press', 'chest', 'weight_reps'), ('barbell-bent-over-row-overhand', 'Barbell Bent-Over Row (Overhand)', 'back', 'weight_reps'), ('back-squat-high-bar', 'Back Squat (High Bar)', 'legs', 'weight_reps'), ('high-plank', 'High plank', 'core', 'time')",
    )
    await h.pglite.exec(readFileSync(new URL('../dev/link-test-client.sql', import.meta.url), 'utf8'))
  })
  afterAll(async () => {
    await h.close()
  })

  const read = async () =>
    only(await q<{ a: { version: string; coach: { name: string }; workouts: { title: string; type: string; exercises: unknown[] }[] } }>(
      "select coach.client_workouts_v1((select id from app.users where email = 'phone@example.test'), (now() at time zone 'Asia/Kolkata')::date - 2, (now() at time zone 'Asia/Kolkata')::date + 2) as a",
    )).a

  it('makes the account an active client with three published entries, and does it only once', async () => {
    const version = only(await q<{ v: string }>("select coach_dev.link_test_client('phone@example.test', 'coach@example.test') as v")).v
    expect(version).not.toBe('0')
    const a = await read()
    expect(a.workouts.map((w) => [w.type, w.title])).toEqual([['rest', 'Rest (dev)'], ['workout', 'Upper A (dev)'], ['workout', 'Lower (dev)']])
    expect(a.workouts[1]?.exercises.length).toBe(3)
    expect(a.version).toBe(version)
    await q("select coach_dev.link_test_client('phone@example.test', 'coach@example.test')")
    expect((await read()).workouts.length).toBe(3)
  })

  it('refuses an unknown account and removes only the (dev) entries on unlink', async () => {
    await expect(q("select coach_dev.link_test_client('nobody@example.test', 'coach@example.test')")).rejects.toThrow(/No FitSphere account/)
    await q("select coach_dev.unlink_test_client('phone@example.test')")
    expect(await read()).toEqual({ contract: 1, version: '0', coach: null, services: null, workouts: [] })
  })
})
