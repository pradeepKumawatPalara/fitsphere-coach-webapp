// Applies every migration to an in-memory Postgres (PGlite) on top of a stub `app` schema, then
// checks the rules the design depends on: cascades, one head coach, one active coach per client,
// no overlapping plans, gym isolation for the API role, and the append-only audit log.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
let db

async function failsWith(promise, pattern) {
  let message = ''
  try {
    await promise
  } catch (error) {
    message = String(error.message)
  }
  expect(message).toMatch(pattern)
}

const one = async (sql, params) => (await db.query(sql, params)).rows[0]

async function newUser(email) {
  return (await one('insert into app.users (email) values ($1) returning id', [email])).id
}
async function newGym(name = 'Iron Gym') {
  return (await one('insert into coach.gyms (name) values ($1) returning id', [name])).id
}

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } })
  await db.exec(await readFile(join(root, 'test', 'app-stub.sql'), 'utf8'))
  const files = (await readdir(join(root, 'migrations'))).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()
  for (const file of files) await db.exec(await readFile(join(root, 'migrations', file), 'utf8'))
})
afterAll(async () => db.close())

describe('schema', () => {
  it('creates every table in schema coach', async () => {
    const names = (await db.query("select table_name from information_schema.tables where table_schema = 'coach' and table_type = 'BASE TABLE'")).rows.map((r) => r.table_name)
    for (const t of ['gyms', 'gym_members', 'invitations', 'client_links', 'gym_clients', 'client_tags', 'workout_templates',
      'workout_exercises', 'exercise_sets', 'programs', 'program_weeks', 'program_days', 'trainings', 'calendar_activities',
      'client_plans', 'diet_plans', 'activity_comments', 'activity_reactions', 'activity_attachments', 'lifestyle_targets',
      'habit_logs', 'coach_tasks', 'notifications', 'audit_log', 'ref_values']) {
      expect(names).toContain(t)
    }
  })

  it('seeds the built-in reference values', async () => {
    const row = await one("select count(*)::int as n from coach.ref_values where gym_id is null and category = 'client_goal'")
    expect(row.n).toBe(5)
  })
})

describe('integrity', () => {
  it('deletes a user\'s coach rows with the user', async () => {
    const gym = await newGym()
    const coach = await newUser('cascade-coach@example.test')
    const client = await newUser('cascade-client@example.test')
    await db.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [gym, coach])
    await db.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gym, client])
    await db.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gym, coach, client])
    await db.query('delete from app.users where id = $1', [client])
    expect((await one('select count(*)::int as n from coach.gym_clients where client_user_id = $1', [client])).n).toBe(0)
    expect((await one('select count(*)::int as n from coach.client_links where client_user_id = $1', [client])).n).toBe(0)
  })

  it('makes every foreign key to a user either cascade or an authorship link set to null', async () => {
    const rows = (
      await db.query(`
        select c.relname as table_name, a.attname as column_name, con.confdeltype as rule
        from pg_constraint con
        join pg_class c on c.oid = con.conrelid
        join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'coach'
        join pg_class rc on rc.oid = con.confrelid
        join pg_namespace rn on rn.oid = rc.relnamespace and rn.nspname = 'app' and rc.relname = 'users'
        join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
        where con.contype = 'f'`)
    ).rows
    // Columns that only name who wrote or did something: the row outlives that person's account.
    const authorship = [
      'activity_attachments.uploaded_by_user_id', 'activity_comments.author_user_id', 'audit_log.actor_user_id',
      'calendar_activities.created_by_user_id', 'client_links.ended_by_user_id', 'client_notes.author_user_id', 'client_plans.created_by_user_id', 'client_profiles.set_by_user_id', 'client_targets.set_by_user_id',
      'diet_plans.set_by_user_id', 'exercises.owner_user_id', 'gyms.created_by_user_id', 'invitations.accepted_user_id', 'invitations.coach_user_id',
      'invitations.invited_by_user_id', 'lifestyle_targets.created_by_user_id', 'programs.owner_user_id',
      'trainings.assigned_by_user_id', 'workout_templates.owner_user_id',
    ]
    expect(rows.length).toBeGreaterThan(20)
    for (const r of rows) expect(['c', 'n'], `${r.table_name}.${r.column_name}`).toContain(r.rule)
    const setNull = rows.filter((r) => r.rule === 'n').map((r) => `${r.table_name}.${r.column_name}`).sort()
    expect(setNull).toEqual([...authorship].sort())
  })

  it('allows only one head coach per gym', async () => {
    const gym = await newGym()
    const a = await newUser('head-a@example.test')
    const b = await newUser('head-b@example.test')
    await db.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'head_coach')", [gym, a])
    await failsWith(db.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'head_coach')", [gym, b]), /gym_members_one_head_coach|duplicate/)
  })

  it('allows one active coach per client, and a new one after the old link ends', async () => {
    const gym = await newGym()
    const c1 = await newUser('coach1@example.test')
    const c2 = await newUser('coach2@example.test')
    const client = await newUser('client1@example.test')
    await db.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gym, client])
    const link = await one('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3) returning id', [gym, c1, client])
    await failsWith(db.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gym, c2, client]), /client_links_one_active_coach|duplicate/)
    await db.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'reassigned' where id = $1", [link.id])
    await db.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gym, c2, client])
  })

  it('rejects an ended link without a reason', async () => {
    const gym = await newGym()
    const coach = await newUser('coach3@example.test')
    const client = await newUser('client2@example.test')
    await failsWith(db.query("insert into coach.client_links (gym_id, coach_user_id, client_user_id, status) values ($1, $2, $3, 'ended')", [gym, coach, client]), /check/)
  })

  it('rejects overlapping client plans but allows back-to-back ones', async () => {
    const gym = await newGym()
    const client = await newUser('client3@example.test')
    await db.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gym, client])
    const plan = (start, end) => db.query("insert into coach.client_plans (gym_id, client_user_id, start_date, end_date, length_value, length_unit) values ($1, $2, $3, $4, 4, 'weeks')", [gym, client, start, end])
    await plan('2026-12-01', '2026-12-28')
    await failsWith(plan('2026-12-20', '2027-01-10'), /exclusion|conflict/)
    await plan('2026-12-29', '2027-01-25')
  })

  it('keeps a calendar workout\'s exercises separate from the template', async () => {
    const gym = await newGym()
    const client = await newUser('client4@example.test')
    await db.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gym, client])
    const activity = await one("insert into coach.calendar_activities (gym_id, client_user_id, day, type) values ($1, $2, '2026-12-01', 'workout') returning id", [gym, client])
    await db.query("insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name) values ($1, $2, 0, 'barbell-flat-bench-press', 'Barbell Flat Bench Press')", [gym, activity.id])
    // neither a template nor an activity: refused
    await failsWith(db.query("insert into coach.workout_exercises (gym_id, position, exercise_code, exercise_name) values ($1, 1, 'x', 'X')", [gym]), /check/)
  })

  it('requires a program day to use either week and day, or a date', async () => {
    const program = await one("insert into coach.programs (name, is_template) values ('Ready-made', true) returning id")
    await failsWith(db.query("insert into coach.program_days (program_id, rest_note) values ($1, 'Walk')", [program.id]), /check/)
    await db.query("insert into coach.program_days (program_id, calendar_date, rest_note) values ($1, '2026-12-01', 'Walk')", [program.id])
  })
})

describe('gym isolation for the API role', () => {
  let gymA
  let gymB
  let clientA
  let clientB

  beforeAll(async () => {
    gymA = await newGym('Gym A')
    gymB = await newGym('Gym B')
    clientA = await newUser('iso-a@example.test')
    clientB = await newUser('iso-b@example.test')
    await db.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2), ($3, $4)', [gymA, clientA, gymB, clientB])
    await db.query("insert into app.workouts (user_id, id, day, exercises) values ($1, gen_random_uuid(), '2026-12-01', '[]'), ($2, gen_random_uuid(), '2026-12-01', '[]')", [clientA, clientB])
    await db.query("insert into app.profiles (user_id, name) values ($1, 'Secret A')", [clientA])
  })

  async function asGym(gym, sql, params = []) {
    await db.exec('begin')
    try {
      await db.query('set local role coach_api')
      await db.query("select set_config('coach.gym_id', $1, true)", [gym])
      return (await db.query(sql, params)).rows
    } finally {
      await db.exec('rollback')
    }
  }

  it('shows a gym only its own clients', async () => {
    const rows = await asGym(gymA, 'select client_user_id from coach.gym_clients')
    expect(rows.map((r) => r.client_user_id)).toEqual([clientA])
  })

  it('shows nothing when no gym is set', async () => {
    const rows = await asGym('', 'select * from coach.gym_clients')
    expect(rows).toHaveLength(0)
  })

  it('refuses to write a row for another gym', async () => {
    await failsWith(asGym(gymA, "insert into coach.client_tags (gym_id, name) values ($1, 'x')", [gymB]), /row-level security/)
  })

  it('reads a client\'s logs through the views, only for the gym\'s clients', async () => {
    const rows = await asGym(gymA, 'select client_user_id from coach_read.workouts')
    expect(rows.map((r) => r.client_user_id)).toEqual([clientA])
  })

  it('reads the client app\'s water log through a view, only for the gym\'s clients', async () => {
    await db.query("insert into app.water_logs (user_id, day, water_ml) values ($1, '2026-12-01', 2500), ($2, '2026-12-01', 900)", [clientA, clientB])
    const rows = await asGym(gymA, 'select client_user_id, water_ml from coach_read.water_logs')
    expect(rows).toEqual([{ client_user_id: clientA, water_ml: 2500 }])
  })

  it('reads a client\'s coach-workout progress through a view, only for the gym\'s clients', async () => {
    const workoutId = '11111111-1111-1111-1111-111111111111'
    await db.query("insert into app.coach_workout_progress (user_id, day, workout_id, logs) values ($1, '2026-12-01', $3, '{\"e1\":{\"mark\":\"complete\",\"comment\":\"\",\"files\":[]}}'), ($2, '2026-12-01', $3, '{}')", [clientA, clientB, workoutId])
    const rows = await asGym(gymA, 'select client_user_id, workout_id, logs from coach_read.coach_workout_progress')
    expect(rows).toEqual([{ client_user_id: clientA, workout_id: workoutId, logs: { e1: { mark: 'complete', comment: '', files: [] } } }])
    await failsWith(asGym(gymA, 'select * from app.coach_workout_progress'), /permission denied/)
    expect(await asGym('', 'select * from coach_read.coach_workout_progress')).toHaveLength(0)
  })

  it('cannot read app tables directly', async () => {
    await failsWith(asGym(gymA, 'select * from app.workouts'), /permission denied/)
  })

  it('cannot read client profiles until that view is granted', async () => {
    await failsWith(asGym(gymA, 'select * from coach_read.client_profiles'), /permission denied/)
  })

  it('lets every gym read built-in workouts and programs but not write them', async () => {
    const program = await one("insert into coach.programs (name, is_template) values ('Built-in', true) returning id")
    const rows = await asGym(gymA, 'select id from coach.programs where id = $1', [program.id])
    expect(rows).toHaveLength(1)
    // row level security hides the built-in row from an update, so nothing is changed
    const changed = await asGym(gymA, "update coach.programs set name = 'Hacked' where id = $1 returning id", [program.id])
    expect(changed).toHaveLength(0)
    const after = await one('select name from coach.programs where id = $1', [program.id])
    expect(after.name).toBe('Built-in')
  })

  it('keeps the audit log append-only', async () => {
    const added = await asGym(gymA, "insert into coach.audit_log (gym_id, action, entity) values ($1, 'test', 'gym') returning id", [gymA])
    expect(added).toHaveLength(1)
    await failsWith(asGym(gymA, "update coach.audit_log set action = 'x'"), /permission denied/)
    await failsWith(asGym(gymA, 'delete from coach.audit_log'), /permission denied/)
  })
})
