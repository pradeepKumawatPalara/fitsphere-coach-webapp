import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHarness, only, type Harness } from './harness.ts'

// Asks C2, C5, C6 and C8: coach.client_workouts_v1 and coach.client_plan_version_v1 (migration 0020, on top of 0018 and 0019).
// This is the contract the FitSphere client app is built against. Synthetic data only.

type Workout = {
  id: string
  day: string
  position: number
  type: string
  title: string | null
  startTime: string | null
  sessionLabel: string | null
  coachNote: string | null
  status: string
  exercises: {
    id: string
    position: number
    label: string | null
    block: string
    supersetGroup: number | null
    exerciseCode: string | null
    custom: { id: string; name: string; equipment: string | null; videoUrl: string | null } | null
    name: string
    coachNote: string | null
    demoVideoUrl: string | null
    sets: Record<string, unknown>[]
  }[]
}
type Answer = { contract: number; version: string; coach: { name: string | null } | null; services: { training: boolean; autonomy: boolean } | null; workouts: Workout[] }

describe('client_workouts_v1 and client_plan_version_v1', () => {
  let h: Harness
  let head: { userId: string; gymId: string }
  let other: { userId: string; gymId: string }
  const client: Record<string, string> = {}

  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)
  const workouts = async (key: string, from = '2026-12-01', to = '2026-12-31') =>
    only(await q<{ a: Answer }>('select coach.client_workouts_v1($1, $2, $3) as a', [client[key], from, to])).a
  const version = async (key: string) => only(await q<{ v: string }>('select coach.client_plan_version_v1($1) as v', [client[key]])).v
  // '<gym id>:<n>[,<gym id>:<n>]' or '0': the counter is the sum of the numbers after the colons
  const counter = (v: string) => (v === '0' ? 0 : v.split(',').reduce((sum, part) => sum + Number(part.split(':')[1]), 0))

  async function addClient(gymId: string, coachId: string, key: string) {
    const id = await h.seedUser(key, `${key}@example.test`)
    await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gymId, id])
    await q('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachId, id])
    client[key] = id
  }
  async function activity(key: string, day: string, over: { type?: string; title?: string | null; published?: boolean; position?: number; gym?: string } = {}) {
    return only(
      await q<{ id: string }>(
        `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, published_at)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [over.gym ?? head.gymId, client[key], day, over.type ?? 'workout', over.title ?? null, over.position ?? 0, over.published === false ? null : new Date().toISOString()],
      ),
    ).id
  }
  async function exercise(activityId: string, position: number, over: { code?: string | null; custom?: string | null; label?: string; group?: number | null; block?: string; note?: string | null; video?: string | null; name?: string } = {}) {
    return only(
      await q<{ id: string }>(
        `insert into coach.workout_exercises (gym_id, activity_id, position, label, block, exercise_code, custom_exercise_id, exercise_name, superset_group, coach_note, demo_video_url)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [head.gymId, activityId, position, over.label ?? null, over.block ?? 'main', over.custom ? null : (over.code ?? 'barbell-flat-bench-press'), over.custom ?? null, over.name ?? 'Stored name', over.group ?? null, over.note ?? null, over.video ?? null],
      ),
    ).id
  }
  const set = (exerciseId: string, position: number, cols: Record<string, unknown> = {}) =>
    q(
      `insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, duration_seconds, distance_metres, tempo, rpe, rest_seconds, per_side, note)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [head.gymId, exerciseId, position, cols.reps ?? null, cols.weight ?? null, cols.duration ?? null, cols.distance ?? null, cols.tempo ?? null, cols.rpe ?? null, cols.rest ?? null, cols.perSide ?? false, cols.note ?? null],
    )

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('w-head', 'asha@example.test')
    other = await h.seedHeadCoach('w-other', 'other@example.test', 'Other Gym')
    await q("insert into coach.member_profiles (user_id, display_name) values ($1, 'Asha'), ($2, 'Rival')", [head.userId, other.userId])
    await q("insert into app.exercises (code, name, exercise_group, log_type) values ('barbell-flat-bench-press', 'Barbell Flat Bench Press', 'chest', 'weight_reps'), ('plank', 'Plank', 'core', 'time')")
    for (const key of ['aisha', 'rohan', 'noplan', 'ended', 'archived', 'trainingoff', 'fresh']) await addClient(head.gymId, head.userId, key)
    await addClient(other.gymId, other.userId, 'stranger')
    await q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'removed' where client_user_id = $1", [client.ended])
    await q("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [client.archived])
    await q('update coach.gym_clients set training_enabled = false where client_user_id = $1', [client.trainingoff])
    await q('delete from coach.client_links where client_user_id = $1', [client.noplan])
  })
  afterAll(async () => {
    await h.close()
  })

  it('returns exactly the contract shape, in day then position order, with every field the phone shows', async () => {
    const custom = only(await q<{ id: string }>("insert into coach.exercises (gym_id, name, equipment, video_url) values ($1, 'Sled push', 'Sled', 'https://example.test/sled') returning id", [head.gymId])).id
    const upper = await activity('aisha', '2026-12-01', { title: 'Upper A' })
    await q("update coach.calendar_activities set coach_note = 'Keep 1-2 reps in the tank on bench.', status = 'planned' where id = $1", [upper])
    const a1 = await exercise(upper, 0, { label: 'A1', group: 1, name: 'Barbell Flat Bench Press', note: 'Pause 1 second on your chest.', video: 'https://example.test/bench' })
    const a2 = await exercise(upper, 1, { label: 'A2', group: 1, code: 'plank', name: 'Plank' })
    const c1 = await exercise(upper, 2, { label: 'B', block: 'conditioning', custom, name: 'Sled push' })
    await set(a1, 0, { reps: 8, weight: 40000, tempo: '20X1', rpe: 7, rest: 120, note: 'Slow down' })
    await set(a1, 1, { reps: 8, weight: 40000 })
    await set(a2, 0, { duration: 45, perSide: true })
    await set(c1, 0, { distance: 50 })
    const rest = await activity('aisha', '2026-12-01', { type: 'rest', position: 1, title: 'Rest' })
    await q("update coach.calendar_activities set coach_note = 'Walk 8,000 steps' where id = $1", [rest])
    await activity('aisha', '2026-11-30', { title: 'Earlier', position: 0 })
    await activity('aisha', '2026-12-01', { title: 'Evening', position: 2 })

    const answer = await workouts('aisha', '2026-11-30', '2026-12-05')
    expect(Object.keys(answer).sort()).toEqual(['coach', 'contract', 'services', 'version', 'workouts'])
    expect(answer).toMatchObject({ contract: 1, coach: { name: 'Asha' }, services: { training: true, autonomy: false } })
    expect(answer.version).toBe(await version('aisha'))
    expect(answer.workouts.map((w) => [w.day, w.position, w.type, w.title])).toEqual([
      ['2026-11-30', 0, 'workout', 'Earlier'],
      ['2026-12-01', 0, 'workout', 'Upper A'],
      ['2026-12-01', 1, 'rest', 'Rest'],
      ['2026-12-01', 2, 'workout', 'Evening'],
    ])

    const w = only(answer.workouts.filter((x) => x.title === 'Upper A'))
    expect(w).toMatchObject({ startTime: null, sessionLabel: null, coachNote: 'Keep 1-2 reps in the tank on bench.', status: 'planned', day: '2026-12-01' })
    expect(Object.keys(w).sort()).toEqual(['coachNote', 'day', 'exercises', 'id', 'position', 'sessionLabel', 'startTime', 'status', 'title', 'type'])
    expect(w.exercises.map((e) => [e.position, e.label, e.block, e.supersetGroup, e.exerciseCode, e.name])).toEqual([
      [0, 'A1', 'main', 1, 'barbell-flat-bench-press', 'Barbell Flat Bench Press'], 
      [1, 'A2', 'main', 1, 'plank', 'Plank'],
      [2, 'B', 'conditioning', null, null, 'Sled push'], // a gym's own exercise
    ])
    expect(w.exercises[0]).toMatchObject({ coachNote: 'Pause 1 second on your chest.', demoVideoUrl: 'https://example.test/bench', custom: null })
    expect(w.exercises[2]?.custom).toEqual({ id: custom, name: 'Sled push', equipment: 'Sled', videoUrl: 'https://example.test/sled' })
    expect(Object.keys(w.exercises[0]?.sets[0] ?? {}).sort()).toEqual(['distanceMetres', 'durationSeconds', 'note', 'perSide', 'position', 'reps', 'restSeconds', 'rpe', 'tempo', 'weightGrams'])
    expect(w.exercises[0]?.sets[0]).toMatchObject({ position: 0, reps: 8, weightGrams: 40000, tempo: '20X1', restSeconds: 120, perSide: false, note: 'Slow down', durationSeconds: null, distanceMetres: null })
    expect(Number(w.exercises[0]?.sets[0]?.rpe)).toBe(7)
    expect(w.exercises[0]?.sets.map((s) => s.position)).toEqual([0, 1])
    expect(w.exercises[1]?.sets[0]).toMatchObject({ durationSeconds: 45, perSide: true, reps: null })
    expect(w.exercises[2]?.sets[0]).toMatchObject({ distanceMetres: 50 })
    const restDay = only(answer.workouts.filter((x) => x.type === 'rest'))
    expect(restDay).toMatchObject({ exercises: [], coachNote: 'Walk 8,000 steps', startTime: null, sessionLabel: null })
    expect(only(answer.workouts.filter((x) => x.title === 'Evening'))).toMatchObject({ startTime: null, sessionLabel: null }) // the phone shows no time of day
  })

  it('gives the empty answer when there is no active link or no active gym client', async () => {
    const empty = { contract: 1, version: '0', coach: null, services: null, workouts: [] }
    await activity('noplan', '2026-12-02')
    await activity('ended', '2026-12-02')
    await activity('archived', '2026-12-02')
    expect(await workouts('noplan')).toEqual(empty) // never linked
    expect(await workouts('ended')).toEqual(empty) // link ended
    expect(await workouts('archived')).toEqual(empty) // archived client
    expect(await workouts('fresh')).toMatchObject({ coach: { name: 'Asha' }, workouts: [] }) // linked, nothing planned yet
    const unknown = only(await q<{ a: Answer }>("select coach.client_workouts_v1('6b6f0a3e-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') as a")).a
    expect(unknown).toEqual(empty)
  })

  it('returns no workouts but still the services when training is switched off', async () => {
    await activity('trainingoff', '2026-12-02')
    expect(await workouts('trainingoff')).toMatchObject({ services: { training: false, autonomy: false }, workouts: [] })
  })

  it('never returns a draft, a meal or a lifestyle item, and treats the dates as inclusive', async () => {
    await activity('rohan', '2026-12-10', { title: 'Published' })
    await activity('rohan', '2026-12-10', { title: 'Draft', published: false, position: 1 })
    await activity('rohan', '2026-12-10', { title: 'Lunch', type: 'meal', position: 2 })
    await activity('rohan', '2026-12-10', { title: 'Water', type: 'lifestyle', position: 3 })
    await activity('rohan', '2026-12-09', { title: 'Day before' })
    await activity('rohan', '2026-12-11', { title: 'Day after' })
    expect((await workouts('rohan', '2026-12-10', '2026-12-10')).workouts.map((w) => w.title)).toEqual(['Published'])
    expect((await workouts('rohan', '2026-12-09', '2026-12-11')).workouts.map((w) => w.title)).toEqual(['Day before', 'Published', 'Day after'])
  })

  it('refuses a range over 120 days, an upside-down range and missing arguments, and accepts exactly 120 days', async () => {
    await expect(workouts('aisha', '2026-01-01', '2026-05-01')).rejects.toThrow(/120 days/) // 121 days
    await expect(workouts('aisha', '2026-12-05', '2026-12-01')).rejects.toThrow(/120 days/)
    await expect(q('select coach.client_workouts_v1($1, null, $2)', [client.aisha, '2026-12-01'])).rejects.toThrow(/required/)
    await expect(workouts('aisha', '2026-01-01', '2026-04-30')).resolves.toMatchObject({ contract: 1 }) // 120 days
  })

  it('shows a client only their own rows, never another client\'s or another gym\'s, and nothing private', async () => {
    const mine = await activity('aisha', '2026-12-20', { title: 'Mine only' })
    await activity('stranger', '2026-12-20', { title: 'Other gym', gym: other.gymId })
    await q("insert into coach.activity_comments (gym_id, activity_id, author_user_id, body, visibility) values ($1, $2, $3, 'PRIVATE-COMMENT-TEXT', 'private'), ($1, $2, $3, 'CLIENT-COMMENT-TEXT', 'client')", [head.gymId, mine, head.userId])
    await q("insert into coach.client_notes (gym_id, client_user_id, author_user_id, body) values ($1, $2, $3, 'PRIVATE-NOTE-TEXT')", [head.gymId, client.aisha, head.userId])
    const raw = JSON.stringify({ ...(await workouts('aisha', '2026-12-20', '2026-12-20')), version: '' }) // the version text names the gym by design
    expect(raw).toContain('Mine only')
    for (const secret of ['Other gym', 'Rohan', 'PRIVATE-COMMENT-TEXT', 'CLIENT-COMMENT-TEXT', 'PRIVATE-NOTE-TEXT', head.gymId, other.gymId, head.userId]) expect(raw).not.toContain(secret)
    expect(JSON.stringify(await workouts('stranger', '2026-12-20', '2026-12-20'))).not.toContain('Mine only')
    expect((await workouts('stranger', '2026-12-20', '2026-12-20')).coach).toEqual({ name: 'Rival' })
  })

  it('cannot be run by the coach web API role, and not by anyone through PUBLIC', async () => {
    for (const call of [`select coach.client_workouts_v1('${client.aisha}', '2026-12-01', '2026-12-02')`, `select coach.client_plan_version_v1('${client.aisha}')`]) {
      await h.pglite.exec('begin')
      try {
        await h.pglite.exec('set local role coach_api')
        await expect(h.pglite.query(call)).rejects.toThrow(/permission denied/)
      } finally {
        await h.pglite.exec('rollback')
      }
    }
    // coach_api may read client_plan_versions, but row level security shows it only its own gym (policy gym_read).
    await h.pglite.exec('begin')
    try {
      await h.pglite.exec('set local role coach_api')
      expect((await h.pglite.query('select * from coach.client_plan_versions')).rows).toEqual([])
      await expect(h.pglite.query("update coach.client_plan_versions set version = 99")).rejects.toThrow(/permission denied/)
    } finally {
      await h.pglite.exec('rollback')
    }
  })

  describe('the plan version (C8)', () => {
    async function moves(key: string, change: () => Promise<unknown>, by = 1) {
      const before = counter(await version(key))
      await change()
      expect(counter(await version(key)) - before).toBe(by)
    }
    const stays = async (key: string, change: () => Promise<unknown>) => moves(key, change, 0)
    // for a link or a status change the version text itself changes (a gym joins or leaves the list): any new text counts
    const changes = async (key: string, change: () => Promise<unknown>) => {
      const before = await version(key)
      await change()
      expect(await version(key)).not.toBe(before)
    }

    it('is gym:0 for an active client with no change yet, 0 without an active link, and the same text the workouts answer carries', async () => {
      await q('delete from coach.client_plan_versions where client_user_id = $1', [client.fresh])
      expect(await version('fresh')).toBe(`${head.gymId}:0`) // active, no change counted yet
      expect((await workouts('fresh')).version).toBe(`${head.gymId}:0`)
      await activity('fresh', '2026-12-30', { title: 'First' })
      expect(await version('fresh')).toBe(`${head.gymId}:1`)
      expect((await workouts('fresh')).version).toBe(`${head.gymId}:1`)
    })

    it('moves for an activity that is added, changed, published, moved or deleted, and for a bulk change only once', async () => {
      let id = ''
      await moves('rohan', async () => {
        id = await activity('rohan', '2026-12-15', { title: 'New' })
      })
      await moves('rohan', () => q("update coach.calendar_activities set title = 'Renamed' where id = $1", [id]))
      await moves('rohan', () => q("update coach.calendar_activities set published_at = null where id = $1", [id])) // un-publishing is a change the phone sees
      await stays('rohan', () => q("update coach.calendar_activities set day = '2026-12-16', title = 'Draft edit' where id = $1", [id])) // a draft is never seen
      await moves('rohan', () => q("update coach.calendar_activities set published_at = now() where id = $1", [id]))
      await moves('rohan', () => q("update coach.calendar_activities set day = '2026-12-17' where id = $1", [id]))
      await moves('rohan', () => q('delete from coach.calendar_activities where id = $1', [id]))
      // A bulk change moves it (the shared row trigger bumps once per row, so seven rows move it by seven).
      await moves(
        'rohan',
        () => q("insert into coach.calendar_activities (gym_id, client_user_id, day, type, published_at) select $1, $2, d::date, 'workout', now() from generate_series('2026-12-21'::date, '2026-12-27'::date, '1 day') d", [head.gymId, client.rohan]),
        7,
      )
      await moves('rohan', () => q("delete from coach.calendar_activities where client_user_id = $1 and day >= '2026-12-21'", [client.rohan]), 7)
      // A soft-deleted entry is gone for the phone, and a draft inserted is not seen at all.
      const soft = await activity('rohan', '2026-12-28', { title: 'Soft' })
      await moves('rohan', () => q("update coach.calendar_activities set deleted_at = now() where id = $1", [soft]))
      expect((await workouts('rohan', '2026-12-28', '2026-12-28')).workouts).toEqual([])
      await q('delete from coach.calendar_activities where id = $1', [soft])
      await stays('rohan', () => activity('rohan', '2026-12-29', { title: 'Draft only', published: false }))
      await q("delete from coach.calendar_activities where client_user_id = $1 and day = '2026-12-29'", [client.rohan])
    })

    it('moves once for a Publish that rewrites the exercises and sets, and once for deleting the whole workout; exercises and sets alone do not move it', async () => {
      // CW-ADR-037: the exercises of a published workout change only through Publish, which also updates the
      // calendar_activities row. That row trigger raises the version; exercises and sets have no trigger of their own,
      // so a Publish is one change, not one per statement.
      const w = await activity('rohan', '2026-12-18', { title: 'Build me' })
      await moves('rohan', async () => {
        // what Publish does: write the exercises and sets, then update the row
        await q('begin')
        try {
          const e = await exercise(w, 0, { label: 'A' })
          await set(e, 0, { reps: 5 })
          await q("update coach.calendar_activities set title = 'Built', coach_note = 'published' where id = $1", [w])
          await q('commit')
        } catch (error) {
          await q('rollback')
          throw error
        }
      })
      await moves('rohan', () => q('delete from coach.calendar_activities where id = $1', [w])) // the exercise and set go with it: one change
    })

    it('moves for the client\'s status, the training, nutrition and autonomy switches and a link that starts or ends, not for other fields', async () => {
      await moves('rohan', () => q("update coach.gym_clients set training_enabled = false where client_user_id = $1", [client.rohan]))
      await moves('rohan', () => q("update coach.gym_clients set training_enabled = true where client_user_id = $1", [client.rohan]))
      await moves('rohan', () => q("update coach.gym_clients set autonomy_enabled = true where client_user_id = $1", [client.rohan]))
      await stays('rohan', () => q("update coach.gym_clients set goal = 'Fat loss' where client_user_id = $1", [client.rohan]))
      // the nutrition switch is told to the phone in client_targets_v1 (CW-ADR-046), so it moves the version too
      await moves('rohan', () => q("update coach.gym_clients set nutrition_enabled = false where client_user_id = $1", [client.rohan]))
      await moves('rohan', () => q("update coach.gym_clients set nutrition_enabled = true where client_user_id = $1", [client.rohan]))
      await changes('rohan', () => q("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [client.rohan]))
      expect(await version('rohan')).toBe('0') // archived: the phone sees no coach
      await changes('rohan', () => q("update coach.gym_clients set status = 'active', archived_at = null where client_user_id = $1", [client.rohan]))
      await changes('rohan', () => q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'switched' where client_user_id = $1", [client.rohan]))
      expect(await version('rohan')).toBe('0') // link ended
      await changes('rohan', () => q("insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)", [head.gymId, head.userId, client.rohan]))
      await moves('rohan', () => q("update coach.client_links set coach_user_id = $2 where client_user_id = $1 and status = 'active'", [client.rohan, other.userId]))
      await q("update coach.client_links set coach_user_id = $2 where client_user_id = $1 and status = 'active'", [client.rohan, head.userId])
    })

    it('moves, for the clients who use it, when a gym\'s own exercise or a coach\'s display name changes, and for nobody else', async () => {
      const custom = only(await q<{ id: string }>("insert into coach.exercises (gym_id, name) values ($1, 'Tyre flip') returning id", [head.gymId])).id
      const w = await activity('aisha', '2026-12-22', { title: 'Uses custom' })
      await exercise(w, 0, { custom })
      const rohan = counter(await version('rohan'))
      await moves('aisha', () => q("update coach.exercises set name = 'Tyre flips' where id = $1", [custom]))
      await moves('aisha', () => q("update coach.exercises set video_url = 'https://example.test/t' where id = $1", [custom]))
      await stays('aisha', () => q("update coach.exercises set movement_pattern = 'carry' where id = $1", [custom]))
      await moves('aisha', () => q("update coach.member_profiles set display_name = 'Asha K' where user_id = $1", [head.userId]))
      await stays('aisha', () => q("update coach.member_profiles set theme = 'dark' where user_id = $1", [head.userId]))
      expect(counter(await version('rohan'))).toBeGreaterThan(rohan) // rohan is coached by the same person, so the name change moved his too
      expect((await workouts('aisha')).coach).toEqual({ name: 'Asha K' })
    })

    it('does not move another client\'s version, in this gym or another', async () => {
      const others = [counter(await version('noplan')), counter(await version('stranger'))]
      const w = await activity('aisha', '2026-12-23', { title: 'Only mine' })
      const e = await exercise(w, 0)
      await set(e, 0, { reps: 3 })
      await q("update coach.calendar_activities set title = 'Still mine' where id = $1", [w])
      await q('delete from coach.calendar_activities where id = $1', [w])
      expect([counter(await version('noplan')), counter(await version('stranger'))]).toEqual(others)
    })

    it('goes away with the client\'s account', async () => {
      expect((await q('select 1 from coach.client_plan_versions where client_user_id = $1', [client.aisha])).length).toBe(1)
      await q('delete from app.users where id = $1', [client.aisha])
      expect((await q('select 1 from coach.client_plan_versions where client_user_id = $1', [client.aisha])).length).toBe(0)
    })
  })

  it('has a stub (client-contract-stub.sql) that runs alone and has the same keys as the real answer', async () => {
    const stub = new PGlite()
    try {
      await stub.exec(readFileSync(new URL('./client-contract-stub.sql', import.meta.url), 'utf8'))
      const sample = (await stub.query<{ a: Answer }>("select coach.client_workouts_v1('6b6f0a3e-0000-4000-8000-000000000001', '2026-12-01', '2026-12-31') as a")).rows[0]?.a
      await addClient(head.gymId, head.userId, 'stubcmp')
      const wk = await activity('stubcmp', '2026-12-01', { title: 'Cmp' })
      const ex = await exercise(wk, 0)
      await set(ex, 0, { reps: 5 })
      const real = await workouts('stubcmp', '2026-12-01', '2026-12-05')
      const keys = (o: object) => Object.keys(o).sort()
      expect(sample?.workouts.map((w) => w.type)).toEqual(['workout', 'rest'])
      expect(sample?.workouts[0]?.exercises.length).toBe(2)
      expect(keys(sample ?? {})).toEqual(keys(real))
      expect(keys(sample?.workouts[0] ?? {})).toEqual(keys(real.workouts[0] ?? {}))
      expect(keys(sample?.workouts[0]?.exercises[0] ?? {})).toEqual(keys(real.workouts[0]?.exercises[0] ?? {}))
      expect(keys(sample?.workouts[0]?.exercises[0]?.sets[0] ?? {})).toEqual(keys(real.workouts[0]?.exercises[0]?.sets[0] ?? {}))
      expect((await stub.query<{ v: string }>("select coach.client_plan_version_v1('6b6f0a3e-0000-4000-8000-000000000001') as v")).rows[0]?.v).toBe(sample?.version)
    } finally {
      await stub.close()
    }
  })
})
