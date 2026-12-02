import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, only, type Harness } from './harness.ts'

// D06.4 (CW-D-41), migration 0021: the program's "Show past workouts" and "Show upcoming" settings limit what
// coach.client_workouts_v1 gives the client app, and moving them (or a training) raises the plan version. Synthetic data only.
// Days are counted from the client's today (Asia/Kolkata, the gym's zone, as no client zone is set), so the test does not depend on the date it runs.

describe('client_workouts_v1 visibility window (D06.4)', () => {
  let h: Harness
  let head: { userId: string; gymId: string }
  const client: Record<string, string> = {}

  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)
  const TODAY = "(now() at time zone 'Asia/Kolkata')::date"

  async function addClient(key: string) {
    const id = await h.seedUser(key, `${key}@example.test`)
    await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, id])
    await q('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, head.userId, id])
    client[key] = id
    // one published workout on each day from -40 to +40 days around today, titled with its offset
    for (let n = -40; n <= 40; n++) {
      await q(
        `insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, position, published_at)
         values ($1, $2, ${TODAY} + $3::int, 'workout', $4, 0, now())`,
        [head.gymId, id, n, String(n)],
      )
    }
  }
  async function program(name: string, past: number | null, upcoming: number | null) {
    return only(
      await q<{ id: string }>(
        'insert into coach.programs (gym_id, name, show_past_days, show_upcoming_days) values ($1, $2, $3, $4) returning id',
        [head.gymId, name, past, upcoming],
      ),
    ).id
  }
  async function train(key: string, programId: string) {
    return only(
      await q<{ id: string }>(
        `insert into coach.trainings (gym_id, client_user_id, program_id, start_date) values ($1, $2, $3, ${TODAY}) returning id`,
        [head.gymId, client[key], programId],
      ),
    ).id
  }
  // the offsets (titles) the client app gets for the widest range it may ask: 120 days around today
  async function offsets(key: string) {
    const a = only(
      await q<{ a: { workouts: { title: string }[] } }>(
        `select coach.client_workouts_v1($1, ${TODAY} - 60, ${TODAY} + 59) as a`,
        [client[key]],
      ),
    ).a
    return a.workouts.map((w) => Number(w.title))
  }
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const counter = async (key: string) => {
    const v = only(await q<{ v: string }>('select coach.client_plan_version_v1($1) as v', [client[key]])).v
    return v === '0' ? 0 : v.split(',').reduce((sum, part) => sum + Number(part.split(':')[1]), 0)
  }

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('k-head', 'head@example.test')
    for (const key of ['none', 'week', 'two', 'both', 'swap', 'solo']) await addClient(key)
  }, 120_000)
  afterAll(async () => {
    await h.close()
  })

  it('has no limit for a client without an active program', async () => {
    expect(await offsets('none')).toEqual(range(-40, 40))
  })

  it('shows "upcoming 7" as today and the next 6 days, and past 14 as the 14 days before today', async () => {
    await train('week', await program('Week only', 14, 7))
    expect(await offsets('week')).toEqual(range(-14, 6))
  })

  it('treats null as all, and 0 past days as nothing before today', async () => {
    await train('solo', await program('All ahead, none behind', 0, null))
    expect(await offsets('solo')).toEqual(range(0, 40))
  })

  it('gives a client on two programs the most generous limit, where all beats any number of days', async () => {
    await train('two', await program('Narrow', 7, 7))
    await train('two', await program('Wider', 30, 14))
    expect(await offsets('two')).toEqual(range(-30, 13))
    await train('both', await program('Narrow too', 7, 7))
    await train('both', await program('Open ended', null, null))
    expect(await offsets('both')).toEqual(range(-40, 40))
  })

  it('ignores a program that is no longer active, and limits manual workouts like any other', async () => {
    const t = await train('swap', await program('Short', 3, 3))
    expect(await offsets('swap')).toEqual(range(-3, 2)) // these 81 days were all added without a program
    await q("update coach.trainings set status = 'removed', removed_at = now() where id = $1", [t])
    expect(await offsets('swap')).toEqual(range(-40, 40))
  })

  it('raises the plan version when a program\'s limit changes or a training starts, ends or is deleted, and not for other edits', async () => {
    const p = await program('Moving', 7, 7)
    const before = await counter('week')
    await q('update coach.programs set name = $2, description = $3 where id = $1', [p, 'Renamed', 'x'])
    expect(await counter('week')).toBe(before) // an unrelated edit does not move it

    const t = await train('week', p)
    expect(await counter('week')).toBe(before + 1) // a training starts
    await q('update coach.programs set show_upcoming_days = 30 where id = $1', [p])
    expect(await counter('week')).toBe(before + 2) // its limit changes
    await q('update coach.programs set show_upcoming_days = 30 where id = $1', [p])
    expect(await counter('week')).toBe(before + 2) // the same value again is not a change
    await q("update coach.trainings set status = 'completed' where id = $1", [t])
    expect(await counter('week')).toBe(before + 3) // it ends
    const t2 = await train('week', p)
    await q('delete from coach.trainings where id = $1', [t2])
    expect(await counter('week')).toBe(before + 5) // started and deleted, one raise each
  })

  it('moves the version once, not once per client, for a program with many clients (one transaction)', async () => {
    const p = await program('Shared', 7, 7)
    await train('none', p)
    await train('swap', p)
    const a = await counter('none')
    const b = await counter('swap')
    await q('update coach.programs set show_past_days = 3 where id = $1', [p])
    expect(await counter('none')).toBe(a + 1)
    expect(await counter('swap')).toBe(b + 1)
  })
})
