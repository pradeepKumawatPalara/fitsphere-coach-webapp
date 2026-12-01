import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// Programs page API (task D08.3, spec docs/specs/D08-programs.md, AC-PRG-xx).

type Card = {
  id: string
  name: string
  type: string
  level: string
  isTemplate: boolean
  owner: { userId: string | null; name: string | null; initials: string } | null
  weeks: number | null
  daysPerWeek: { min: number; max: number } | null
  activeClients: number
  clientInitials: string[]
  canEdit: boolean
}
type List = {
  programs: Card[]
  total: number
  counts: { all: number; standard: number; live: number; own: number; templates: number }
}
type Detail = Card & {
  settings: Record<string, unknown>
  weekList: Array<{ weekNo: number; name: string | null }>
}

describe('programs (D08.3)', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let other: { userId: string; token: string; gymId: string }
  let templateId: string

  async function addCoach(subject: string, email: string, name: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [
      head.gymId,
      userId,
    ])
    await h.pglite.query('insert into coach.member_profiles (user_id, display_name) values ($1, $2)', [
      userId,
      name,
    ])
    return { userId, token: await h.tokenFor(subject) }
  }
  const create = (token: string, body: object) => h.post('/v1/coach/programs', body, token)
  const createOk = async (token: string, body: object) => {
    const res = await create(token, body)
    expect(res.statusCode).toBe(201)
    return res.json<{ program: Detail }>().program
  }
  const list = async (token: string, query = '') => {
    const res = await h.get(`/v1/coach/programs${query}`, token)
    expect(res.statusCode).toBe(200)
    return res.json<List>()
  }
  const names = (l: List) => l.programs.map((p) => p.name)

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('p-head', 'head@example.test')
    await h.pglite.query('insert into coach.member_profiles (user_id, display_name) values ($1, $2)', [
      head.userId,
      'Rahul Mehra',
    ])
    neha = await addCoach('p-neha', 'neha@example.test', 'Neha Kapoor')
    arjun = await addCoach('p-arjun', 'arjun@example.test', 'Arjun Rao')
    other = await h.seedHeadCoach('p-other', 'other@example.test', 'Other Gym')

    // A FitSphere template: 2 weeks, a workout with a superset and sets on 2 days, a rest day. Inserted as the
    // owner (no row level security), as the template data will be.
    const t = await h.pglite.query<{ id: string }>(
      "insert into coach.programs (gym_id, name, description, type, level, is_template) values (null, '5-to-8 strength', 'Rest-pause sets', 'standard', 'intermediate', true) returning id",
    )
    templateId = h.only(t.rows).id
    await h.pglite.query(
      'insert into coach.program_weeks (program_id, week_no, name) values ($1, 1, $2), ($1, 2, $3)',
      [templateId, 'Build', 'Push'],
    )
    const w = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.workout_templates (name) values ('Upper A') returning id",
        )
      ).rows,
    ).id
    const e1 = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.workout_exercises (workout_id, position, label, exercise_code, exercise_name, superset_group) values ($1, 0, 'A1', 'bench', 'Bench press', 1) returning id",
          [w],
        )
      ).rows,
    ).id
    const e2 = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.workout_exercises (workout_id, position, label, exercise_code, exercise_name, superset_group) values ($1, 1, 'A2', 'row', 'Chest-supported row', 1) returning id",
          [w],
        )
      ).rows,
    ).id
    await h.pglite.query(
      'insert into coach.exercise_sets (workout_exercise_id, position, reps, rest_seconds) values ($1, 0, 8, 120), ($1, 1, 8, 120), ($2, 0, 10, 90)',
      [e1, e2],
    )
    await h.pglite.query(
      'insert into coach.program_days (program_id, week_no, day_no, workout_id) values ($1, 1, 1, $2), ($1, 1, 3, $2), ($1, 2, 1, $2)',
      [templateId, w],
    )
    await h.pglite.query(
      "insert into coach.program_days (program_id, week_no, day_no, rest_note) values ($1, 1, 2, 'Walk 8,000 steps')",
      [templateId],
    )
  })
  afterAll(async () => h.close())

  it('AC-PRG-01: a coach creates a Standard program with Week 1 and no workouts yet', async () => {
    const p = await createOk(neha.token, {
      name: 'Hypertrophy Block A',
      description: 'Upper/lower split.',
      type: 'standard',
      level: 'intermediate',
    })
    expect(p).toMatchObject({
      name: 'Hypertrophy Block A',
      type: 'standard',
      level: 'intermediate',
      weeks: 1,
      daysPerWeek: null,
      activeClients: 0,
      canEdit: true,
    })
    expect(p.owner).toMatchObject({ userId: neha.userId, name: 'Neha Kapoor', initials: 'NK' })
    expect(p.weekList).toEqual([{ weekNo: 1, name: null }])
    expect(names(await list(neha.token))[0]).toBe('Hypertrophy Block A')
  })

  it('AC-PRG-02: a Live program has no weeks', async () => {
    const p = await createOk(head.token, { name: 'Iron Gym WOD', type: 'live', level: 'all' })
    expect(p).toMatchObject({ type: 'live', weeks: null, daysPerWeek: null })
    expect(p.weekList).toEqual([])
  })

  it('AC-PRG-03: name is required (1 to 80), description up to 1000, unknown fields refused', async () => {
    for (const body of [
      { name: '', type: 'standard', level: 'all' },
      { name: '   ', type: 'standard', level: 'all' },
      { name: 'x'.repeat(81), type: 'standard', level: 'all' },
      { name: 'Ok', description: 'x'.repeat(1001), type: 'standard', level: 'all' },
      { name: 'Ok', type: 'weekly', level: 'all' },
      { name: 'Ok', type: 'standard', level: 'pro' },
      { name: 'Ok', type: 'standard', level: 'all', gymId: other.gymId },
    ]) {
      const res = await create(neha.token, body)
      expect(res.statusCode).toBe(400)
      expect(h.errorCode(res)).toBe('VALIDATION_FAILED')
    }
    expect(
      (
        await create(neha.token, {
          name: 'x'.repeat(80),
          description: 'y'.repeat(1000),
          type: 'standard',
          level: 'all',
        })
      ).statusCode,
    ).toBe(201)
  })

  it("AC-PRG-04: another gym never sees or reaches this gym's programs", async () => {
    const mine = await createOk(head.token, { name: 'Head only plan', type: 'standard', level: 'beginner' })
    expect(names(await list(other.token))).not.toContain('Head only plan')
    expect((await h.get(`/v1/coach/programs/${mine.id}`, other.token)).statusCode).toBe(404)
    expect(
      (await h.patch(`/v1/coach/programs/${mine.id}`, { name: 'Hijacked' }, other.token)).statusCode,
    ).toBe(404)
    expect((await h.post(`/v1/coach/programs/${mine.id}/copy`, {}, other.token)).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/programs/${mine.id}/archive`, {}, other.token)).statusCode).toBe(404)
    expect(
      (await h.get('/v1/coach/programs/00000000-0000-4000-8000-000000000000', head.token)).statusCode,
    ).toBe(404)
    expect((await h.get('/v1/coach/programs/not-a-uuid', head.token)).statusCode).toBe(404)
  })

  it('AC-PRG-05 and 06: search, type and level filters; counts follow search and level, not type', async () => {
    await createOk(head.token, {
      name: 'Knee-friendly strength',
      description: 'Box squats, hinges, sled',
      type: 'standard',
      level: 'beginner',
    })
    expect(names(await list(head.token, '?q=SLED'))).toEqual(['Knee-friendly strength'])
    expect(names(await list(head.token, '?q=%25'))).toEqual([])
    const live = await list(head.token, '?type=live')
    expect(live.programs.every((p) => p.type === 'live')).toBe(true)
    expect(live.counts.standard).toBeGreaterThan(0)
    expect(live.total).toBe(live.counts.live)
    const beginner = await list(head.token, '?level=beginner')
    expect(beginner.programs.every((p) => p.level === 'beginner' || p.level === 'all')).toBe(true)
    expect(names(beginner)).toContain('Iron Gym WOD') // level "all" shows under every level
    expect(names(beginner)).not.toContain('Hypertrophy Block A')
    expect((await h.get('/v1/coach/programs?level=all', head.token)).statusCode).toBe(400)
  })

  it('AC-PRG-07: the head coach edits, changes settings of and archives any program', async () => {
    const p = await createOk(neha.token, { name: 'Neha plan', type: 'standard', level: 'beginner' })
    const res = await h.patch(
      `/v1/coach/programs/${p.id}`,
      { name: 'Neha plan v2', clientsCanUploadVideos: true },
      head.token,
    )
    expect(res.statusCode).toBe(200)
    expect(res.json<{ program: Detail }>().program).toMatchObject({
      name: 'Neha plan v2',
      settings: { clientsCanUploadVideos: true },
    })
    expect((await h.post(`/v1/coach/programs/${p.id}/archive`, {}, head.token)).statusCode).toBe(204)
    expect((await h.post(`/v1/coach/programs/${p.id}/restore`, {}, head.token)).statusCode).toBe(204)
  })

  it("AC-PRG-08 and 09: a coach edits only their own; opens and copies the head coach's, read-only", async () => {
    const hp = await createOk(head.token, { name: 'Head shared plan', type: 'standard', level: 'advanced' })
    const card = (await list(neha.token, '?q=Head shared')).programs[0]
    expect(card).toMatchObject({ name: 'Head shared plan', canEdit: false })
    expect(
      (await h.get(`/v1/coach/programs/${hp.id}`, neha.token)).json<{ program: Detail }>().program.canEdit,
    ).toBe(false)
    for (const res of [
      await h.patch(`/v1/coach/programs/${hp.id}`, { name: 'Mine now' }, neha.token),
      await h.patch(`/v1/coach/programs/${hp.id}`, { clientsCanComment: false }, neha.token),
      await h.post(`/v1/coach/programs/${hp.id}/archive`, {}, neha.token),
    ]) {
      expect(res.statusCode).toBe(403)
      expect(h.errorCode(res)).toBe('FORBIDDEN')
    }
    const copy = await h.post(`/v1/coach/programs/${hp.id}/copy`, {}, neha.token)
    expect(copy.statusCode).toBe(201)
    expect(copy.json<{ program: Detail }>().program).toMatchObject({
      name: 'Copy of Head shared plan',
      canEdit: true,
      owner: { userId: neha.userId },
    })
  })

  it("AC-PRG-21: a coach does not see another coach's programs; the head coach does", async () => {
    const ap = await createOk(arjun.token, {
      name: 'Arjun private plan',
      type: 'standard',
      level: 'beginner',
    })
    const before = (await list(neha.token)).counts.all
    expect(names(await list(neha.token, '?q=Arjun private'))).toEqual([])
    expect((await list(neha.token)).counts.all).toBe(before)
    expect((await h.get(`/v1/coach/programs/${ap.id}`, neha.token)).statusCode).toBe(404)
    expect((await h.post(`/v1/coach/programs/${ap.id}/copy`, {}, neha.token)).statusCode).toBe(404)
    expect((await h.patch(`/v1/coach/programs/${ap.id}`, { name: 'x' }, neha.token)).statusCode).toBe(404)
    expect(names(await list(head.token, '?q=Arjun private'))).toEqual(['Arjun private plan'])
    const summary = async (token: string) =>
      (await h.get('/v1/coach/summary', token)).json<{ programs: number }>().programs
    expect(await summary(head.token)).toBeGreaterThan(await summary(neha.token))
  })

  it("AC-PRG-22: a new head coach's programs become visible to coaches; a departed owner's only to the head coach", async () => {
    const ap = await createOk(arjun.token, {
      name: 'Arjun promoted plan',
      type: 'standard',
      level: 'beginner',
    })
    const headPlan = await createOk(head.token, {
      name: 'Old head plan',
      type: 'standard',
      level: 'beginner',
    })
    // One head coach per gym: handing over makes the old head a coach.
    await h.pglite.query("update coach.gym_members set role = 'coach' where user_id = $1", [head.userId])
    await h.pglite.query("update coach.gym_members set role = 'head_coach' where user_id = $1", [
      arjun.userId,
    ])
    expect(names(await list(neha.token, '?q=Arjun promoted'))).toEqual(['Arjun promoted plan'])
    expect((await h.get(`/v1/coach/programs/${headPlan.id}`, neha.token)).statusCode).toBe(404)
    await h.pglite.query(
      "update coach.gym_members set role = 'coach', status = 'deactivated', deactivated_at = now() where user_id = $1",
      [arjun.userId],
    )
    await h.pglite.query("update coach.gym_members set role = 'head_coach' where user_id = $1", [head.userId])
    expect((await h.get(`/v1/coach/programs/${ap.id}`, neha.token)).statusCode).toBe(404)
    const seen = (await list(head.token, '?q=Arjun promoted')).programs[0]
    expect(seen?.owner).toBeNull()
  })

  it('AC-PRG-10: the type cannot change after creation', async () => {
    const p = await createOk(neha.token, { name: 'Locked type', type: 'standard', level: 'all' })
    const res = await h.patch(`/v1/coach/programs/${p.id}`, { type: 'live' }, neha.token)
    expect(res.statusCode).toBe(400)
    expect(h.errorCode(res)).toBe('TYPE_LOCKED')
    expect((await h.patch(`/v1/coach/programs/${p.id}`, { type: 'standard' }, neha.token)).statusCode).toBe(
      200,
    )
  })

  it('AC-PRG-11: settings save and reload', async () => {
    const p = await createOk(neha.token, { name: 'Settings plan', type: 'standard', level: 'all' })
    const settings = {
      clientsCanComment: false,
      clientsCanMessageCoach: false,
      clientsCanUploadVideos: true,
      showPastDays: 0,
      showUpcomingDays: 7,
    }
    expect((await h.patch(`/v1/coach/programs/${p.id}`, settings, neha.token)).statusCode).toBe(200)
    expect(
      (await h.get(`/v1/coach/programs/${p.id}`, neha.token)).json<{ program: Detail }>().program.settings,
    ).toEqual(settings)
    expect(
      (
        await h.patch(
          `/v1/coach/programs/${p.id}`,
          { showPastDays: null, showUpcomingDays: null },
          neha.token,
        )
      ).json<{ program: Detail }>().program.settings,
    ).toMatchObject({ showPastDays: null, showUpcomingDays: null })
    expect(
      (await h.patch(`/v1/coach/programs/${p.id}`, { showUpcomingDays: -1 }, neha.token)).statusCode,
    ).toBe(400)
  })

  it('AC-PRG-12: Use a copy of a template copies weeks, days and workouts; the template stays read-only and unchanged', async () => {
    const withT = await list(neha.token, '?templates=true&q=5-to-8')
    expect(withT.programs[0]).toMatchObject({
      isTemplate: true,
      canEdit: false,
      owner: { name: 'FitSphere', initials: 'FS' },
      weeks: 2,
      daysPerWeek: { min: 1, max: 2 },
    })
    expect(names(await list(neha.token, '?q=5-to-8'))).toEqual([])

    const res = await h.post(`/v1/coach/programs/${templateId}/copy`, {}, neha.token)
    expect(res.statusCode).toBe(201)
    const copy = res.json<{ program: Detail }>().program
    expect(copy).toMatchObject({
      name: 'Copy of 5-to-8 strength',
      isTemplate: false,
      canEdit: true,
      weeks: 2,
      daysPerWeek: { min: 1, max: 2 },
    })
    expect(copy.weekList).toEqual([
      { weekNo: 1, name: 'Build' },
      { weekNo: 2, name: 'Push' },
    ])

    const gymOf = async (sql: string) => h.count(sql, [copy.id])
    expect(await gymOf('select count(*)::int as n from coach.program_days where program_id = $1')).toBe(4)
    expect(
      await gymOf(
        "select count(*)::int as n from coach.program_days where program_id = $1 and rest_note = 'Walk 8,000 steps'",
      ),
    ).toBe(1)
    expect(
      await gymOf(
        'select count(distinct workout_id)::int as n from coach.program_days where program_id = $1 and workout_id is not null',
      ),
    ).toBe(1)
    expect(
      await gymOf(
        'select count(*)::int as n from coach.workout_exercises e join coach.program_days d on d.workout_id = e.workout_id where d.program_id = $1 and d.week_no = 1 and d.day_no = 1 and e.superset_group = 1',
      ),
    ).toBe(2)
    expect(
      await gymOf(
        'select count(*)::int as n from coach.exercise_sets s join coach.workout_exercises e on e.id = s.workout_exercise_id join coach.program_days d on d.workout_id = e.workout_id where d.program_id = $1 and d.week_no = 1 and d.day_no = 1',
      ),
    ).toBe(3)
    // The copy's workout is a new row in the gym, not the template's.
    expect(
      await h.count(
        'select count(*)::int as n from coach.workout_templates w join coach.program_days d on d.workout_id = w.id where d.program_id = $1 and w.gym_id is null',
        [copy.id],
      ),
    ).toBe(0)

    // Template unchanged and read-only.
    expect(
      await h.count('select count(*)::int as n from coach.program_days where program_id = $1', [templateId]),
    ).toBe(4)
    for (const res2 of [
      await h.patch(`/v1/coach/programs/${templateId}`, { name: 'Mine' }, head.token),
      await h.post(`/v1/coach/programs/${templateId}/archive`, {}, head.token),
    ]) {
      expect(res2.statusCode).toBe(403)
      expect(h.errorCode(res2)).toBe('TEMPLATE_READ_ONLY')
    }
    expect(
      await h.count(
        "select count(*)::int as n from coach.audit_log where action = 'program.copy' and entity_id = $1",
        [copy.id],
      ),
    ).toBe(1)
  })

  it('AC-PRG-13: Duplicate copies no clients and is named "Copy of …" within 80 characters', async () => {
    const long = await createOk(neha.token, { name: 'L'.repeat(80), type: 'standard', level: 'all' })
    const c = (await h.post(`/v1/coach/programs/${long.id}/copy`, {}, neha.token)).json<{ program: Detail }>()
      .program
    expect(c.name).toHaveLength(80)
    expect(c.name.startsWith('Copy of ')).toBe(true)
    expect(c.activeClients).toBe(0)
  })

  it('AC-PRG-14: archive hides, restore brings back, both audited without names', async () => {
    const p = await createOk(neha.token, { name: 'Archive me', type: 'standard', level: 'all' })
    expect((await h.post(`/v1/coach/programs/${p.id}/archive`, {}, neha.token)).statusCode).toBe(204)
    expect(names(await list(neha.token, '?q=Archive me'))).toEqual([])
    expect((await h.patch(`/v1/coach/programs/${p.id}`, { name: 'x' }, neha.token)).statusCode).toBe(409)
    expect((await h.post(`/v1/coach/programs/${p.id}/restore`, {}, neha.token)).statusCode).toBe(204)
    expect(names(await list(neha.token, '?q=Archive me'))).toEqual(['Archive me'])
    const rows = await h.pglite.query<{ action: string; after: unknown }>(
      "select action, after from coach.audit_log where entity = 'program' and entity_id = $1 order by id",
      [p.id],
    )
    expect(rows.rows.map((r) => r.action)).toEqual(['program.archive', 'program.restore'])
    expect(JSON.stringify(rows.rows)).not.toContain('Archive me')
  })

  it('AC-PRG-15: with the switch on but no template matching, the list is the same', async () => {
    const off = await list(neha.token, '?q=Hypertrophy')
    const on = await list(neha.token, '?q=Hypertrophy&templates=true')
    expect(names(on)).toEqual(names(off))
    expect(on.counts.templates).toBe(0)
  })

  it('AC-PRG-16: days a week is the smallest and largest across weeks; active clients count active trainings', async () => {
    const p = await createOk(neha.token, { name: 'Days plan', type: 'standard', level: 'all' })
    await h.pglite.query('insert into coach.program_weeks (gym_id, program_id, week_no) values ($1, $2, 2)', [
      head.gymId,
      p.id,
    ])
    const w = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.workout_templates (gym_id, name) values ($1, 'W') returning id",
          [head.gymId],
        )
      ).rows,
    ).id
    for (const [week, day] of [
      [1, 1],
      [1, 2],
      [1, 4],
      [1, 4],
      [2, 1],
      [2, 3],
      [2, 5],
      [2, 6],
    ]) {
      await h.pglite.query(
        'insert into coach.program_days (gym_id, program_id, week_no, day_no, workout_id) values ($1, $2, $3, $4, $5)',
        [head.gymId, p.id, week, day, w],
      )
    }
    const client = await h.seedUser('p-client', 'client@example.test')
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [client, 'Rohan Sharma'])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [
      head.gymId,
      client,
    ])
    await h.pglite.query(
      "insert into coach.trainings (gym_id, client_user_id, program_id, start_date) values ($1, $2, $3, '2026-12-07')",
      [head.gymId, client, p.id],
    )
    await h.pglite.query(
      "insert into coach.trainings (gym_id, client_user_id, program_id, start_date, status, removed_at) values ($1, $2, $3, '2026-11-01', 'removed', now())",
      [head.gymId, client, p.id],
    )
    const card = (await list(neha.token, '?q=Days plan')).programs[0]
    expect(card).toMatchObject({
      weeks: 2,
      daysPerWeek: { min: 3, max: 4 },
      activeClients: 1,
      clientInitials: ['RS'],
    })
  })

  it('AC-PRG-19: copy is limited to 30 a minute per person', async () => {
    const p = await createOk(head.token, { name: 'Rate plan', type: 'live', level: 'all' })
    let last = 0
    for (let i = 0; i < 31; i += 1)
      last = (await h.post(`/v1/coach/programs/${p.id}/copy`, {}, head.token)).statusCode
    expect(last).toBe(429)
  })

  it('needs a signed-in member', async () => {
    expect((await h.get('/v1/coach/programs')).statusCode).toBe(401)
  })
})
