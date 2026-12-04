// Runs the dummy-data scripts (api/seed) against the real migrations on an in-memory Postgres, and
// checks what they add, that running twice adds nothing twice, that the numbers the app shows are
// right, and that the removal script takes out the dummy data and nothing else.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const HEAD = 'head@example.test'

let h: Harness
let seedSql: string
let removeSql: string
let head: { userId: string; token: string; gymId: string }

const seedFor = (email: string) => seedSql.replace("v_head_email constant text := 'unatisharma@appbaytech.com'", `v_head_email constant text := '${email}'`)
const count = (sql: string, params: unknown[] = []) => h.count(sql, params)

/** What the API role sees through the read views when the request is for one gym. */
async function viewCounts(gym: string) {
  await h.pglite.exec('begin')
  try {
    await h.pglite.exec('set local role coach_api')
    await h.pglite.query("select set_config('coach.gym_id', $1, true)", [gym])
    const r = await h.pglite.query<{ w: number; m: number; s: number }>(
      'select (select count(*) from coach_read.weigh_ins)::int w, (select count(*) from coach_read.meals)::int m, (select count(*) from coach_read.step_counts)::int s',
    )
    return r.rows[0] ?? { w: 0, m: 0, s: 0 }
  } finally {
    await h.pglite.exec('rollback')
  }
}

async function snapshot() {
  return Promise.all([
    count('select count(*)::int n from app.users'),
    count('select count(*)::int n from app.workouts'),
    count('select count(*)::int n from app.meals'),
    count('select count(*)::int n from coach.calendar_activities'),
    count('select count(*)::int n from coach.workout_exercises'),
    count('select count(*)::int n from coach.client_tags'),
    count('select count(*)::int n from coach.invitations'),
  ])
}

beforeAll(async () => {
  seedSql = await readFile(join(root, 'seed', 'dummy-data.sql'), 'utf8')
  removeSql = await readFile(join(root, 'seed', 'remove-dummy-data.sql'), 'utf8')
  h = await createHarness()
  head = await h.seedHeadCoach('s-head', HEAD)
})
afterAll(async () => h.close())

describe('dummy data', () => {
  it('asks for a head coach that exists, and says how to fix it', async () => {
    let message = ''
    try {
      await h.pglite.exec(seedFor('nobody@example.test'))
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain('No head coach with the email nobody@example.test')
    expect(message).toContain('v_head_email')
    expect(await count("select count(*)::int n from app.users where email like '%@seed.fitsphere.test'")).toBe(0)
  })

  it('adds the team, clients, logs and the gym\'s own sample items', async () => {
    await h.pglite.exec(seedFor(HEAD))
    const gym = [head.gymId]
    expect(await count("select count(*)::int n from coach.gym_members where gym_id = $1 and role = 'coach'", gym)).toBe(3)
    expect(await count("select count(*)::int n from coach.gym_clients where gym_id = $1 and status = 'active'", gym)).toBe(11)
    expect(await count("select count(*)::int n from coach.gym_clients where gym_id = $1 and status = 'archived'", gym)).toBe(1)
    expect(await count("select count(*)::int n from coach.client_links where gym_id = $1 and status = 'active'", gym)).toBe(11)
    expect(await count('select count(*)::int n from coach.client_tags where gym_id = $1', gym)).toBe(5)
    expect(await count('select count(*)::int n from coach.programs where gym_id = $1', gym)).toBe(3)
    expect(await count('select count(*)::int n from coach.workout_templates where gym_id = $1', gym)).toBe(4)
    expect(await count('select count(*)::int n from coach.trainings where gym_id = $1', gym)).toBe(5)
    expect(await count("select count(*)::int n from coach.invitations where gym_id = $1 and status = 'pending'", gym)).toBe(2)
    expect(await count("select count(*)::int n from app.workouts w join app.users u on u.id = w.user_id where u.email like '%@seed.fitsphere.test'")).toBeGreaterThan(80)
    expect(await count("select count(*)::int n from app.meals m join app.users u on u.id = m.user_id where u.email like '%@seed.fitsphere.test'")).toBeGreaterThan(300)
    // 3 clients x (Mon, Tue, Wed, Thu) over a 25-day window: 12 to 15 each depending on today's weekday,
    // so 36 is the lowest it can ever be.
    expect(await count('select count(*)::int n from coach.calendar_activities where gym_id = $1', gym)).toBeGreaterThanOrEqual(36)
  })

  it('gives every calendar workout its own copy of the exercises and sets', async () => {
    const orphans = await count(`
      select count(*)::int n from coach.calendar_activities a
      where a.type = 'workout' and not exists (
        select 1 from coach.workout_exercises e join coach.exercise_sets s on s.workout_exercise_id = e.id where e.activity_id = a.id)`)
    expect(orphans).toBe(0)
  })

  it('uses only codes of the FitSphere exercise library for the seeded exercises (ask C4)', async () => {
    // These nine codes never existed in the library. The real codes were looked up in coach_read.exercise_library
    // on fitsphere-dev; `npm run check:codes` re-checks a database against the library itself.
    const never = ['bench-press', 'back-squat', 'bent-over-row', 'incline-dumbbell-press', 'plank', 'overhead-press', 'lat-pulldown', 'air-squat', 'push-up']
    for (const code of never) expect(seedSql, code).not.toContain(`'${code}'`)
    expect(seedSql).toContain("'barbell-flat-bench-press'")
    const codes = await h.pglite.query<{ exercise_code: string }>('select distinct exercise_code from coach.workout_exercises where exercise_code is not null')
    for (const row of codes.rows) expect(row.exercise_code).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/) // kebab-case, like app.exercises.code
  })

  it('shows the numbers on the menu, and a coach only sees their own clients', async () => {
    const summary = (await h.get('/v1/coach/summary', head.token)).json<{ clients: number; coaches: number; programs: number; unreadNotifications: number }>()
    expect(summary).toMatchObject({ clients: 11, coaches: 4, programs: 3, unreadNotifications: 3 })
    const neha = (await h.get('/v1/coach/summary', await h.tokenFor('seed:coach-1'))).json<{ clients: number; coaches: number | null }>()
    expect(neha.coaches).toBeNull()
    expect(neha.clients).toBeGreaterThan(0)
    expect(neha.clients).toBeLessThan(11)
  })

  it('shows the team and the invitations on the Coaches page', async () => {
    const team = (await h.get('/v1/coach/coaches', head.token)).json<{ coaches: Array<{ displayName: string | null; role: string }> }>().coaches
    expect(team.map((m) => m.displayName).filter(Boolean)).toEqual(expect.arrayContaining(['Neha Kapoor', 'Arjun Rao', 'Priya Nair']))
    expect(team.filter((m) => m.role === 'head_coach')).toHaveLength(1)
    const invites = (await h.get('/v1/coach/invitations', head.token)).json<{ invitations: Array<{ invitedName: string; status: string }> }>().invitations
    expect(invites.map((i) => `${i.invitedName}:${i.status}`).sort()).toEqual(['Late Person:expired', 'Sam Verma:pending'])
  })

  it('shows notifications, with some unread', async () => {
    const list = (await h.get('/v1/coach/notifications', head.token)).json<{ notifications: Array<{ read: boolean }> }>().notifications
    expect(list).toHaveLength(5)
    expect(list.filter((n) => !n.read)).toHaveLength(3)
  })

  it('lets the API role read the clients\' logs through the views, for this gym only', async () => {
    const mine = await viewCounts(head.gymId)
    expect(mine.w).toBeGreaterThan(50)
    expect(mine.m).toBeGreaterThan(300)
    expect(mine.s).toBeGreaterThan(200)
    // a team that has none of these clients sees none of it
    const rival = await h.seedHeadCoach('s-rival-views', 'rival-views@example.test', 'Rival Gym')
    expect(await viewCounts(rival.gymId)).toEqual({ w: 0, m: 0, s: 0 })
  })

  it('does not add anything twice when run again', async () => {
    const before = await snapshot()
    await h.pglite.exec(seedFor(HEAD))
    expect(await snapshot()).toEqual(before)
  })

  it('keeps another team\'s data apart', async () => {
    const other = await h.seedHeadCoach('s-other', 'other@example.test', 'Other Gym')
    const summary = (await h.get('/v1/coach/summary', other.token)).json<{ clients: number; coaches: number }>()
    expect(summary).toMatchObject({ clients: 0, coaches: 1 })
    expect((await h.get('/v1/coach/invitations', other.token)).json<{ invitations: unknown[] }>().invitations).toHaveLength(0)
  })
})

describe('removing the dummy data', () => {
  it('takes out the dummy data and leaves the real team alone', async () => {
    await h.pglite.exec(removeSql)
    expect(await count("select count(*)::int n from app.users where email like '%@seed.fitsphere.test'")).toBe(0)
    expect(await count("select count(*)::int n from coach.programs where id::text like '5eed0000-%'")).toBe(0)
    expect(await count('select count(*)::int n from coach.gym_clients where gym_id = $1', [head.gymId])).toBe(0)
    expect(await count('select count(*)::int n from coach.client_tags where gym_id = $1', [head.gymId])).toBe(0)
    // Only the head coach's own invitation from onboarding stays (CW-ADR-052): it is real, not dummy data.
    expect(await count("select count(*)::int n from coach.invitations where gym_id = $1 and not (role = 'head_coach' and status = 'accepted')", [head.gymId])).toBe(0)
    expect(await count("select count(*)::int n from coach.invitations where gym_id = $1 and role = 'head_coach' and status = 'accepted'", [head.gymId])).toBe(1)
    expect(await count("select count(*)::int n from app.workouts w join app.users u on u.id = w.user_id where u.email like '%@seed.fitsphere.test'")).toBe(0)
    // the real head coach and their team are untouched
    expect(await count('select count(*)::int n from coach.gym_members where gym_id = $1', [head.gymId])).toBe(1)
    expect(await count('select count(*)::int n from coach.gyms where id = $1', [head.gymId])).toBe(1)
    expect((await h.get('/v1/coach/me', head.token)).statusCode).toBe(200)
  })

  it('can add the dummy data again after removing it', async () => {
    await h.pglite.exec(seedFor(HEAD))
    expect(await count("select count(*)::int n from coach.gym_clients where gym_id = $1 and status = 'active'", [head.gymId])).toBe(11)
  })
})
