import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { factsOf, tileFactsOf, urgencyFrom, needsOf } from '../src/compliance/needs.ts'
import type { Queryable } from '../src/db.ts'
import { loadLight, loadSummaries } from '../src/routes/client-summary.ts'
import { createHarness, type Harness } from './harness.ts'

// The Clients list ranks and filters a whole gym from a light query (loadLight) and shows a page from the
// full one (loadSummaries). They must give the same answer for every client. 24 generated clients, with
// different plans, marks, meals, targets, time zones, week start days and switched-off modules.
const NOW = new Date('2026-11-27T05:00:00Z')

describe('the light loader gives the same answers as the full summary', () => {
  let h: Harness
  let gymId: string
  let ids: string[] = []

  /** Runs work the way the API does: as the restricted role, scoped to the gym. */
  async function asApi<T>(work: (q: Queryable) => Promise<T>): Promise<T> {
    await h.pglite.exec('begin')
    try {
      await h.pglite.exec('set local role coach_api')
      await h.pglite.query("select set_config('coach.gym_id', $1, true)", [gymId])
      const q: Queryable = { query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await h.pglite.query(sql, params)).rows as R[] }) }
      const result = await work(q)
      await h.pglite.exec('commit')
      return result
    } catch (error) {
      await h.pglite.exec('rollback')
      throw error
    }
  }

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    const head = await h.seedHeadCoach('c-eq', 'eq@example.test')
    gymId = head.gymId
    await h.pglite.query("update coach.gym_settings set week_reset_day = 3, touchpoint_weekly_goal = 2 where gym_id = $1", [gymId])
    await h.pglite.query("insert into app.users (auth_subject, email) select 'eq-' || g, 'eq' || g || '@example.test' from generate_series(1, 24) g")
    // the client number is the row number of the email: 1..24 (a stand-in for a seed)
    await h.pglite.query(
      `insert into coach.gym_clients (gym_id, client_user_id, started_at, time_zone, training_enabled, nutrition_enabled, touchpoints_enabled)
       select $1, u.id, ('2026-0' || (1 + n % 9) || '-1' || (n % 9) || 'T00:00:00Z')::timestamptz,
              case n % 4 when 0 then 'America/Los_Angeles' when 1 then 'Asia/Kolkata' when 2 then 'Pacific/Auckland' else null end,
              n % 7 <> 0, n % 5 <> 0, n % 6 <> 0
         from (select id, row_number() over (order by email)::int as n from app.users where auth_subject like 'eq-%') u`,
      [gymId],
    )
    // workouts: a pattern that changes with the client, the day of the year and the day of the week
    await h.pglite.query(
      `insert into coach.calendar_activities (gym_id, client_user_id, day, type, status, position)
       select $1, u.id, d::date, case when extract(dow from d) = 0 then 'rest' when extract(dow from d) = 3 and u.n % 3 = 0 then 'meal' else 'workout' end,
              case when d::date > '2026-11-27' then 'planned'
                   when (extract(doy from d)::int + u.n) % 6 = 0 then 'missed'
                   when (extract(doy from d)::int + u.n) % 11 = 0 then 'planned'
                   else 'done' end, 0
         from (select id, row_number() over (order by email)::int as n from app.users where auth_subject like 'eq-%') u,
              generate_series('2026-01-01'::date, '2026-12-05'::date, interval '1 day') d
        where not (u.n % 8 = 0 and d::date > '2026-11-20')        -- some clients have no plan ahead
          and not (u.n % 9 = 0 and d::date < '2026-10-01')        -- some start planning late`,
      [gymId],
    )
    await h.pglite.query(
      `insert into app.meals (user_id, id, day, kcal, protein_g)
       select u.id, gen_random_uuid(), d::date, 500 + (extract(doy from d)::int * u.n) % 900, 25 + (extract(doy from d)::int + u.n) % 40
         from (select id, row_number() over (order by email)::int as n from app.users where auth_subject like 'eq-%') u,
              generate_series('2026-08-01'::date, '2026-11-27'::date, interval '1 day') d, generate_series(1, 2) m
        where (extract(doy from d)::int + u.n) % 5 <> 0`,
    )
    await h.pglite.query(
      `insert into app.targets (user_id, kind, day, value)
       select u.id, k.kind, k.day::date, k.value from app.users u,
              (values ('calories', '2026-08-01', 1900), ('calories', '2026-10-15', 2300), ('protein', '2026-09-01', 80)) as k(kind, day, value)
        where u.auth_subject like 'eq-%' and (u.id::text > '8' or k.kind = 'calories')`,
    )
    // coach actions this week and last, by two coaches, some within 10 minutes of each other
    const actors = [head.userId, await h.seedUser('eq-actor', 'eq-actor@example.test')]
    await h.pglite.query(
      `insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at)
       select $1, $2::uuid, 'calendar.workout.edit', 'client', u.id::text, ('2026-11-' || (18 + (u.n * g) % 10) || 'T0' || (g % 9) || ':' || (10 + g * 4) || ':00Z')::timestamptz
         from (select id, row_number() over (order by email)::int as n from app.users where auth_subject like 'eq-%') u, generate_series(1, 4) g
        where (u.n + g) % 3 <> 0`,
      [gymId, actors[0]],
    )
    ids = (await h.pglite.query<{ id: string }>("select id from app.users where auth_subject ~ '^eq-[0-9]+$' order by email")).rows.map((r) => r.id)
  })
  afterAll(async () => h.close())

  it('has the same needs, urgency, 30-day figures and touchpoint goal for every client', async () => {
    const { light, full } = await asApi(async (q) => ({ light: await loadLight(q, ids, NOW), full: await loadSummaries(q, ids, NOW) }))
    expect(light.size).toBe(24)
    expect(full.size).toBe(24)
    const seen = { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0, trainingOff: 0, nutritionOff: 0, touchOff: 0 }
    for (const id of ids) {
      const l = light.get(id)
      const f = full.get(id)
      if (!l || !f) throw new Error('a client is missing')
      const needs = needsOf(f.input, f.summary)
      expect(l.needs, id).toEqual(needs)
      expect(l.facts, id).toEqual(factsOf(f.input, f.summary))
      expect(l.urgency, id).toEqual(urgencyFrom(factsOf(f.input, f.summary), needs))
      expect(l.tile, id).toEqual(tileFactsOf(f.input, f.summary))
      for (const n of needs) seen[n] += 1
      if (f.summary.training === null) seen.trainingOff += 1
      if (f.summary.nutrition === null) seen.nutritionOff += 1
      if (f.summary.touchpoints === null) seen.touchOff += 1
    }
    // the generated data really does exercise every need and every switched-off module, in both directions
    for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0)
    for (const [what, n] of Object.entries(seen)) expect(n, `${what} is not true of everyone`).toBeLessThan(24)
    // and the figures are not all empty
    expect([...full.values()].filter((f) => f.summary.training?.d30 != null).length).toBeGreaterThan(10)
    expect([...full.values()].filter((f) => f.summary.nutrition?.d30 != null).length).toBeGreaterThan(10)
  })

  it('does not depend on how many clients are asked for at once', async () => {
    const all = await asApi((q) => loadLight(q, ids, NOW))
    const one = await asApi((q) => loadLight(q, [ids[5] ?? ''], NOW))
    expect(one.get(ids[5] ?? '')).toEqual(all.get(ids[5] ?? ''))
    expect((await asApi((q) => loadLight(q, [], NOW))).size).toBe(0)
    expect((await asApi((q) => loadLight(q, ['6b6f0a3e-0000-4000-8000-000000000001'], NOW))).size).toBe(0) // not a client of the gym
  })
})
