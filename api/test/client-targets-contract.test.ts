import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHarness, only, type Harness } from './harness.ts'

// CW-ADR-046 (Proposed), migration 0024: coach.client_targets and coach.client_targets_v1, the contract FitSphere's API
// reads (FitSphere decision D-183). Covers T2 (table and ranges), T3 (the route), T4 (the function), T5 (plan version)
// and T6 (starting targets). Synthetic data only.

type Target = { kind: string; day: string; value: number; setAt: string; setByName?: string; setByUserId?: string }
type Answer = { version: string; coach: { name: string | null } | null; services?: { nutrition: boolean }; targets: Target[] }

describe('client_targets_v1 and coach.client_targets (CW-ADR-046)', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let client: string
  let seq = 0
  const q = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => h.pglite.query<R>(sql, params).then((r) => r.rows)
  const read = async (id = client) => only(await q<{ a: Answer }>('select coach.client_targets_v1($1) as a', [id])).a
  const version = async (id = client) => only(await q<{ v: string }>('select coach.client_plan_version_v1($1) as v', [id])).v
  const counter = (v: string) => (v === '0' ? 0 : v.split(',').reduce((sum, part) => sum + Number(part.split(':')[1]), 0))
  const today = async () => only(await q<{ d: string }>("select ((now() at time zone 'Asia/Kolkata')::date)::text d")).d
  const put = (kind: string, value: number, day: string, by: string | null = neha.userId, at = '2026-12-01T03:42:00Z', id = client, gym = head.gymId) =>
    q('insert into coach.client_targets (gym_id, client_user_id, kind, day, value, set_by_user_id, set_at) values ($1, $2, $3, $4::date, $5, $6, $7)', [gym, id, kind, day, value, by, at])

  async function newClient(coach: { userId: string }, gymId = head.gymId) {
    seq += 1
    const id = await h.seedUser(`t-client-${seq}`, `t-client-${seq}@example.test`)
    await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gymId, id])
    await q('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coach.userId, id])
    return id
  }

  beforeAll(async () => {
    h = await createHarness({ allowSimulatedAccept: true, installDevSql: true })
    head = await h.seedHeadCoach('t-head', 'head@example.test')
    const nehaId = await h.seedUser('t-neha', 'neha@example.test')
    await q("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, nehaId])
    await q("insert into coach.member_profiles (user_id, display_name) values ($1, 'Neha Rao')", [nehaId])
    neha = { userId: nehaId, token: await h.tokenFor('t-neha') }
    client = await newClient(neha)
  }, 180_000)
  afterAll(async () => h.close())

  describe('T4 the read function', () => {
    it('gives the empty answer to a client with no coach, and to an unknown id', async () => {
      const lonely = await h.seedUser('t-lonely', 'lonely@example.test')
      expect(await read(lonely)).toEqual({ version: '0', coach: null, targets: [] })
      expect(await read('00000000-0000-4000-8000-000000000000')).toEqual({ version: '0', coach: null, targets: [] })
    })

    it('gives the version, the coach, the nutrition switch and no targets before the coach sets any', async () => {
      const a = await read()
      expect(a.version).toBe(await version())
      expect(a.coach).toEqual({ name: 'Neha Rao' })
      expect(a.services).toEqual({ nutrition: true })
      expect(a.targets).toEqual([])
    })

    it('lists every value the coach set, oldest first, in the shape FitSphere reads', async () => {
      await put('protein', 140, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z')
      await put('calories', 2200, '2026-11-20', null, '2026-11-20T05:00:00Z')
      await put('protein', 150, '2026-11-25', neha.userId, '2026-11-25T05:00:00Z')
      const { targets } = await read()
      expect(targets.map((t) => [t.kind, t.day, t.value])).toEqual([
        ['calories', '2026-11-20', 2200],
        ['protein', '2026-11-25', 150],
        ['protein', '2026-12-01', 140],
      ])
      // setByName and setByUserId only when the coach is known; ISO with an offset
      expect(targets[2]).toEqual({ kind: 'protein', day: '2026-12-01', value: 140, setAt: '2026-12-01T03:42:00Z', setByName: 'Neha Rao', setByUserId: neha.userId })
      expect(targets[0]).toEqual({ kind: 'calories', day: '2026-11-20', value: 2200, setAt: '2026-11-20T05:00:00Z' })
    })

    it('leaves out a day that is after today in India, never errors', async () => {
      await put('steps', 9000, '2999-01-01')
      expect((await read()).targets.some((t) => t.kind === 'steps')).toBe(false)
      await q("delete from coach.client_targets where kind = 'steps'")
    })

    it('never returns other clients, gym ids or notes', async () => {
      const other = await newClient(neha)
      await put('fat', 70, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', other)
      // the version text holds the gym id by contract (client_plan_version_v1); nothing else may
      const answer = await read()
      const text = JSON.stringify({ ...answer, version: undefined })
      expect(text).not.toContain(other)
      expect(text).not.toContain(head.gymId)
      expect(text).not.toContain('"fat"')
    })

    it('leaves out food targets, but not steps, workouts or body weight, while the coach\'s nutrition switch is off', async () => {
      await put('steps', 8000, '2026-12-01')
      await put('weekly_workouts', 4, '2026-12-01')
      await put('body_weight', 70000, '2026-12-01')
      await put('water', 3000, '2026-12-01')
      await q('update coach.gym_clients set nutrition_enabled = false where client_user_id = $1', [client])
      const off = await read()
      expect(off.services).toEqual({ nutrition: false })
      expect(new Set(off.targets.map((t) => t.kind))).toEqual(new Set(['steps', 'weekly_workouts', 'body_weight']))
      await q('update coach.gym_clients set nutrition_enabled = true where client_user_id = $1', [client])
      expect(new Set((await read()).targets.map((t) => t.kind))).toEqual(new Set(['calories', 'protein', 'steps', 'weekly_workouts', 'body_weight', 'water']))
    })

    it('says no coach again, with version 0, when the link ends or the client is archived', async () => {
      const gone = await newClient(neha)
      await put('protein', 100, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', gone)
      expect((await read(gone)).targets).toHaveLength(1)
      await q("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'switched' where client_user_id = $1", [gone])
      expect(await read(gone)).toEqual({ version: '0', coach: null, targets: [] })
      expect(await version(gone)).toBe('0')
    })

    it('with two gyms, reads only the gym of the most recently started link', async () => {
      const other = await h.seedHeadCoach('t-head-2', 'head2@example.test')
      const both = await newClient(neha)
      await q('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [other.gymId, both])
      await q("insert into coach.client_links (gym_id, coach_user_id, client_user_id, started_at) values ($1, $2, $3, now() + interval '1 minute')", [other.gymId, other.userId, both])
      await put('protein', 111, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', both)
      await put('protein', 222, '2026-12-01', other.userId, '2026-12-01T03:42:00Z', both, other.gymId)
      expect((await read(both)).targets.map((t) => t.value)).toEqual([222])
    })
  })

  describe('T2 the table', () => {
    it('refuses an unknown kind and a value outside the app\'s range', async () => {
      await expect(put('mood', 5, '2026-12-02')).rejects.toThrow()
      await expect(put('protein', 501, '2026-12-02')).rejects.toThrow()
      await expect(put('weekly_workouts', 0, '2026-12-02')).rejects.toThrow()
      await expect(put('body_weight', 19999, '2026-12-02')).rejects.toThrow()
      await expect(put('water', 499, '2026-12-02')).rejects.toThrow()
    })

    it('keeps one row per gym, client, kind and day', async () => {
      await expect(put('protein', 141, '2026-12-01')).rejects.toThrow()
    })

    it('removes a client\'s targets with the client', async () => {
      const temp = await newClient(neha)
      await put('protein', 100, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', temp)
      await q('delete from coach.gym_clients where client_user_id = $1', [temp])
      expect(await q('select 1 from coach.client_targets where client_user_id = $1', [temp])).toHaveLength(0)
    })
  })

  describe('T5 the plan version', () => {
    it('is raised once when a coach is renamed, for their own clients and for clients whose targets they set', async () => {
      const id = await newClient(neha)
      await q("insert into coach.member_profiles (user_id, display_name) values ($1, 'Head Coach') on conflict (user_id) do nothing", [head.userId])
      await put('steps', 9000, '2026-12-01', head.userId, '2026-12-01T03:42:00Z', id) // the head coach set it; Neha is the coach
      const before = counter(await version(id))
      await q("update coach.member_profiles set display_name = 'Head Coach Two' where user_id = $1", [head.userId])
      expect(counter(await version(id)) - before).toBe(1)
      expect((await read(id)).targets.find((t) => t.kind === 'steps')?.setByName).toBe('Head Coach Two')
      // Neha is the coach and set nothing here: still one raise, from the 0020 trigger
      await q("update coach.member_profiles set display_name = 'Neha R' where user_id = $1", [neha.userId])
      expect(counter(await version(id)) - before).toBe(2)
      await q("update coach.member_profiles set display_name = 'Neha Rao' where user_id = $1", [neha.userId])
    })

    it('is raised by a new value and a changed value, once per save, and not by an unchanged one', async () => {
      const id = await newClient(neha)
      const before = counter(await version(id))
      await put('protein', 120, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', id)
      expect(counter(await version(id)) - before).toBe(1)
      await q("update coach.client_targets set value = 130 where client_user_id = $1 and kind = 'protein'", [id])
      expect(counter(await version(id)) - before).toBe(2)
      await q("update coach.client_targets set value = 130, set_at = now() where client_user_id = $1 and kind = 'protein'", [id])
      expect(counter(await version(id)) - before).toBe(2)
      // several kinds in one statement are one raise
      await q(
        "insert into coach.client_targets (gym_id, client_user_id, kind, day, value) select $1, $2, k, '2026-12-02', 1000 from unnest(array['carbs','fat']) k",
        [head.gymId, id],
      )
      expect(counter(await version(id)) - before).toBe(3)
      expect((await read(id)).version).toBe(await version(id))
    })
  })

  describe('T3 the route', () => {
    const url = () => `/v1/coach/clients/${client}/details`
    const stored = async (kind: string) => q<{ value: number; day: string }>("select value, day::text as day from coach.client_targets where client_user_id = $1 and kind = $2 order by day desc", [client, kind])

    it('saves a coach\'s target as a new value from today in India and raises the version', async () => {
      const before = counter(await version())
      const res = await h.patch(url(), { targets: { fibre: 30, bodyWeightKg: 68.5 } }, neha.token)
      expect(res.statusCode).toBe(200)
      expect(await stored('fibre')).toEqual([{ value: 30, day: await today() }])
      expect((await stored('body_weight'))[0]?.value).toBe(68500)
      expect(counter(await version()) - before).toBe(1)
      const answer = await read()
      expect(answer.targets.find((t) => t.kind === 'fibre')).toMatchObject({ value: 30, setByName: 'Neha Rao', setByUserId: neha.userId })
    })

    it('changes a value again on the same day without a second row', async () => {
      await h.patch(url(), { targets: { fibre: 35 } }, neha.token)
      expect(await stored('fibre')).toEqual([{ value: 35, day: await today() }])
    })

    it('lets the gym\'s head coach set a target for any active client, and not another coach', async () => {
      expect((await h.patch(url(), { targets: { steps: 7000 } }, head.token)).statusCode).toBe(200)
      const otherCoach = await h.seedUser('t-arjun', 'arjun@example.test')
      await q("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, otherCoach])
      expect((await h.patch(url(), { targets: { steps: 7100 } }, await h.tokenFor('t-arjun'))).statusCode).toBe(404)
    })

    it('refuses an archived client with the same 404, and values outside the ranges with 400', async () => {
      expect((await h.patch(url(), { targets: { water: 100 } }, neha.token)).statusCode).toBe(400)
      expect((await h.patch(url(), { targets: { weeklyWorkouts: 0 } }, neha.token)).statusCode).toBe(400)
      const gone = await newClient(neha)
      await q("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [gone])
      expect((await h.patch(`/v1/coach/clients/${gone}/details`, { targets: { steps: 9000 } }, neha.token)).statusCode).toBe(404)
    })

    it('has no way to clear a target through the API', async () => {
      expect((await h.patch(url(), { targets: { protein: null } }, neha.token)).statusCode).toBe(400)
      expect((await h.patch(url(), { targets: { protein: 0 } }, neha.token)).statusCode).toBe(200) // zero is a value, not a clear
    })
  })

  describe('T6 starting targets', () => {
    it('become the client\'s first coach rows when the client is added directly', async () => {
      seq += 1
      const res = await h.post('/v1/coach/clients', { firstName: 'Kabir', lastName: `Shah${"abcdefghij"[seq % 10]}`, email: `kabir${seq}@seed.fitsphere.test`, details: { targets: { calories: 2400, weeklyWorkouts: 5, bodyWeightKg: 80 } } }, neha.token)
      expect(res.statusCode).toBe(201)
      const id = res.json<{ client: { userId: string } }>().client.userId
      const a = await read(id)
      expect(a.targets.map((t) => [t.kind, t.value, t.setByUserId]).sort()).toEqual(
        [['body_weight', 80000, neha.userId], ['calories', 2400, neha.userId], ['weekly_workouts', 5, neha.userId]].sort(),
      )
    })
  })

  describe('T10 the stub', () => {
    it('runs alone (coach-targets-contract-stub.sql) and has the same keys as the real answer', async () => {
      const stub = new PGlite()
      try {
        await stub.exec(readFileSync(new URL('./coach-targets-contract-stub.sql', import.meta.url), 'utf8'))
        const sample = (await stub.query<{ a: Answer }>("select coach.client_targets_v1('6b6f0a3e-0000-4000-8000-000000000001') as a")).rows[0]?.a
        const id = await newClient(neha)
        await put('protein', 140, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', id)
        const real = await read(id)
        const keys = (o: object) => Object.keys(o).sort()
        expect(keys(sample ?? {})).toEqual(keys(real))
        expect(keys(sample?.coach ?? {})).toEqual(keys(real.coach ?? {}))
        expect(keys(sample?.services ?? {})).toEqual(keys(real.services ?? {}))
        // the most complete sample target has every key the real one can have
        expect(keys(sample?.targets[2] ?? {})).toEqual(keys(real.targets[0] ?? {}))
        expect(sample?.targets.map((t) => t.day)).toEqual([...(sample?.targets.map((t) => t.day) ?? [])].sort())
        expect((await stub.query<{ v: string }>("select coach.client_plan_version_v1('6b6f0a3e-0000-4000-8000-000000000001') as v")).rows[0]?.v).toBe(sample?.version)
      } finally {
        await stub.close()
      }
    })
  })

  describe('T7 what compliance reads', () => {
    it('shows the coach\'s value first and the client\'s own value for a kind the coach never set', async () => {
      const id = await newClient(neha)
      await put('protein', 140, '2026-12-01', neha.userId, '2026-12-01T03:42:00Z', id)
      await q("insert into app.targets (user_id, kind, day, value) values ($1, 'protein', '2026-12-01', 99), ($1, 'steps', '2026-12-01', 6000)", [id])
      const rows = await h.get(`/v1/coach/clients/${id}/details`, neha.token)
      const { details } = rows.json<{ details: { targets: Record<string, number | null> } }>()
      expect(details.targets.protein).toBe(140)
      expect(details.targets.steps).toBe(6000)
    })
  })
})
