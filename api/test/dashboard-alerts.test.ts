import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ALERT_KEYS } from '../src/compliance/alerts.ts'
import { createHarness, type Harness } from './harness.ts'

// Task D09.2: GET /v1/coach/dashboard/alerts and the snooze, with one test client per rule (CW-ADR-039).
// "Now" is Fri 27 Nov 2026, 10:30 in Kolkata. Synthetic data only.
const NOW = new Date('2026-11-27T05:00:00Z')

type Alert = { key: string; value: number | null; day: string | null }
type Item = { userId: string; name: string | null; alerts: Alert[]; snoozedUntil: string | null }
type Page = { total: number; all: number; snoozed: number; counts: Record<string, number>; clients: Item[] }

describe('Needs attention alerts', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const id: Record<string, string> = {}

  async function addCoach(subject: string, email: string) {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  /** A client with nothing wrong: joined 1 Nov, a meal on every day up to today, weighed in yesterday. */
  async function addClient(gymId: string, key: string, name: string, coachUserId: string, mealsUntil = '2026-11-27') {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, '2026-11-01T00:00:00+05:30')", [gymId, userId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    await meals(userId, '2026-11-01', mealsUntil, 150)
    await h.pglite.query("insert into app.weigh_ins (user_id, day, weight_grams) values ($1, '2026-11-26', 70000)", [userId])
    id[key] = userId
  }
  const meals = (userId: string, from: string, to: string, proteinG: number) =>
    h.pglite.query(
      'insert into app.meals (user_id, id, day, kcal, protein_g) select $1, gen_random_uuid(), d::date, 2000, $4 from generate_series($2::date, $3::date, interval \'1 day\') d',
      [userId, from, to, proteinG],
    )
  const workout = (key: string, day: string, status = 'planned') =>
    h.pglite.query("insert into coach.calendar_activities (gym_id, client_user_id, day, type, status) values ($1, $2, $3, 'workout', $4)", [head.gymId, id[key], day, status])
  const plan = (key: string, start: string, end: string) =>
    h.pglite.query("insert into coach.client_plans (gym_id, client_user_id, start_date, end_date, length_value, length_unit) values ($1, $2, $3, $4, 1, 'weeks')", [head.gymId, id[key], start, end])
  const page = async (token: string, query = '') => {
    const res = await h.get(`/v1/coach/dashboard/alerts${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<Page>()
  }
  const names = (p: Page) => p.clients.map((c) => c.name)
  const keysOf = (p: Page, name: string) => p.clients.find((c) => c.name === name)?.alerts.map((a) => a.key)

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('d-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('d-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('d-neha', 'neha@example.test')
    arjun = await addCoach('d-arjun', 'arjun@example.test')

    // Rohan: nothing wrong.
    await addClient(head.gymId, 'rohan', 'Rohan Das', neha.userId)
    // Aisha: missed Tuesday, never marked Thursday: rules 1, 2 and 4.
    await addClient(head.gymId, 'aisha', 'Aisha Khan', neha.userId)
    await workout('aisha', '2026-11-24', 'missed')
    await workout('aisha', '2026-11-26')
    // Dev: no meal since Tuesday, last weighed 18 Nov: rules 3 and 7.
    await addClient(head.gymId, 'dev', 'Dev Patel', neha.userId, '2026-11-24')
    await h.pglite.query("update app.weigh_ins set day = '2026-11-18' where user_id = $1", [id.dev])
    // Kabir: protein target 150 g, eats 100 g: rules 5 and 6.
    await addClient(head.gymId, 'kabir', 'Kabir Shah', arjun.userId)
    await h.pglite.query("delete from app.meals where user_id = $1 and day >= '2026-11-20'", [id.kabir])
    await meals(id.kabir ?? '', '2026-11-20', '2026-11-27', 100)
    await h.pglite.query("insert into app.targets (user_id, kind, day, value) values ($1, 'protein', '2026-11-01', 150)", [id.kabir])
    // Meera: her plan ends Monday and nothing follows: rule 8.
    await addClient(head.gymId, 'meera', 'Meera Iyer', arjun.userId)
    await plan('meera', '2026-11-03', '2026-11-30')
    // Sana: her plan ends Monday too, but the next one is set: nothing.
    await addClient(head.gymId, 'sana', 'Sana Ali', arjun.userId)
    await plan('sana', '2026-11-03', '2026-11-30')
    await plan('sana', '2026-12-01', '2026-12-28')
    // Another gym's client who would be flagged.
    await addClient(otherHead.gymId, 'stranger', 'Zed Stranger', otherHead.userId)
    await h.pglite.query('delete from app.weigh_ins where user_id = $1', [id.stranger])
  })
  afterAll(async () => h.close())

  it('flags each rule on its own test client, and nobody who is on track', async () => {
    const p = await page(head.token, '?limit=50')
    expect(names(p)).toEqual(['Aisha Khan', 'Dev Patel', 'Kabir Shah', 'Meera Iyer']) // most urgent first
    expect(keysOf(p, 'Aisha Khan')).toEqual(['missed_workouts_in_row', 'training_due', 'training_under_50'])
    expect(keysOf(p, 'Dev Patel')).toEqual(['no_food_logged', 'no_weigh_in'])
    expect(keysOf(p, 'Kabir Shah')).toEqual(['nutrition_under_50', 'protein_under_target'])
    expect(p.clients.find((c) => c.name === 'Meera Iyer')?.alerts).toEqual([{ key: 'plan_ends_soon', value: 3, day: '2026-11-30' }])
    expect(p.clients.find((c) => c.name === 'Dev Patel')?.alerts).toContainEqual({ key: 'no_weigh_in', value: 9, day: null })
    expect(p).toMatchObject({ total: 4, all: 4, snoozed: 0 })
    expect(p.counts).toEqual(Object.fromEntries(ALERT_KEYS.map((k) => [k, 1])))
  })

  it('carries the last 4 gym weeks and this week for the expanded row (D09.3 5.7)', async () => {
    type Recent = { days: Array<{ day: string; mark: string; today: boolean }>; thisWeek: { done: number; planned: number } }
    const p = await page(head.token, '?limit=50')
    const aisha = (p.clients.find((c) => c.name === 'Aisha Khan') as unknown as { recent: Recent }).recent
    expect(aisha.days).toHaveLength(28)
    expect(aisha.days[0]?.day).toBe('2026-11-02') // the Monday 3 weeks before this week
    const mark = (day: string) => aisha.days.find((d) => d.day === day)
    expect(mark('2026-11-24')?.mark).toBe('missed')
    expect(mark('2026-11-26')?.mark).toBe('missed') // never marked: due
    expect(mark('2026-11-25')?.mark).toBe('rest')
    expect(mark('2026-11-27')).toEqual({ day: '2026-11-27', mark: 'rest', today: true })
    expect(mark('2026-11-28')?.mark).toBe('coming')
    expect(aisha.thisWeek).toEqual({ done: 0, planned: 2 })

    await h.pglite.query('update coach.gym_clients set training_enabled = false where client_user_id = $1', [id.aisha])
    try {
      const off = await page(head.token, '?limit=50')
      const row = off.clients.find((c) => c.name === 'Aisha Khan') as unknown as { recent: Recent | null } | undefined
      if (row) expect(row.recent).toBeNull() // training off: no workout numbers, as with the training %
    } finally {
      await h.pglite.query('update coach.gym_clients set training_enabled = true where client_user_id = $1', [id.aisha])
    }
  })

  it('shows as many clients under each filter as its count says (FUNC-021)', async () => {
    const all = await page(head.token, '?limit=50')
    for (const key of ALERT_KEYS) {
      const one = await page(head.token, `?alerts=${key}&limit=50`)
      expect(one.total, key).toBe(all.counts[key])
      expect(one.clients.every((c) => c.alerts.some((a) => a.key === key)), key).toBe(true)
    }
  })

  it('with several filters, shows only clients with every one of them, and counts follow (D09.3 5.6, FUNC-021)', async () => {
    // Aisha has missed workouts in a row, a workout not logged and training under 50 %
    const both = await page(head.token, '?alerts=missed_workouts_in_row,training_due&limit=50')
    expect(names(both)).toEqual(['Aisha Khan'])
    expect(both.total).toBe(1)
    // each count is the rows that filter would add to the ones ticked: only Aisha's other rule is left
    expect(both.counts).toEqual({ ...Object.fromEntries(ALERT_KEYS.map((k) => [k, 0])), missed_workouts_in_row: 1, training_due: 1, training_under_50: 1 })
    expect(both.all).toBe(4)
    for (const key of ALERT_KEYS) {
      const three = await page(head.token, `?alerts=missed_workouts_in_row,training_due,${key}&limit=50`)
      expect(three.total, key).toBe(both.counts[key])
    }
    // Dev has no food logged, Meera's plan ends: nobody has both
    const none = await page(head.token, '?alerts=no_food_logged,plan_ends_soon')
    expect(none.clients).toEqual([])
    expect(none.total).toBe(0)
  })

  it('sorts by name or newest, and pages', async () => {
    expect(names(await page(head.token, '?sort=name&limit=50'))).toEqual(['Aisha Khan', 'Dev Patel', 'Kabir Shah', 'Meera Iyer'])
    const first = await page(head.token, '?limit=3')
    const rest = await page(head.token, '?limit=3&offset=3')
    expect([...names(first), ...names(rest)]).toEqual(['Aisha Khan', 'Dev Patel', 'Kabir Shah', 'Meera Iyer'])
    expect(rest.total).toBe(4)
  })

  it("lets the head coach show one coach's clients, with counts for them only", async () => {
    const p = await page(head.token, `?coaches=${neha.userId}`)
    expect(names(p)).toEqual(['Aisha Khan', 'Dev Patel'])
    expect(p.counts).toMatchObject({ missed_workouts_in_row: 1, no_food_logged: 1, protein_under_target: 0, plan_ends_soon: 0 })
    expect(p.all).toBe(2)
  })

  it('shows a coach only their own clients, even when they name another coach (FUNC-014)', async () => {
    expect(names(await page(neha.token))).toEqual(['Aisha Khan', 'Dev Patel'])
    expect(names(await page(neha.token, `?coaches=${arjun.userId}`))).toEqual([])
    expect(names(await page(otherHead.token))).toEqual(['Zed Stranger'])
  })

  it('searches by client name', async () => {
    expect(names(await page(head.token, '?q=dev'))).toEqual(['Dev Patel'])
  })

  it('refuses an unknown filter', async () => {
    const res = await h.get('/v1/coach/dashboard/alerts?alerts=checkin_due', head.token)
    expect(res.statusCode).toBe(400)
  })

  it('takes a date range on the alerts and the feed, and refuses a half, reversed or over-long one (CW-ADR-054)', async () => {
    const week = '?from=2026-11-23&to=2026-11-29'
    for (const bad of ['?from=2026-11-23', '?to=2026-11-29', '?from=2026-11-29&to=2026-11-23', '?from=2025-01-01&to=2026-11-29', '?from=nope&to=2026-11-29']) {
      expect((await h.get(`/v1/coach/dashboard/alerts${bad}`, head.token)).statusCode, bad).toBe(400)
      expect((await h.get(`/v1/coach/dashboard/feed${bad}`, head.token)).statusCode, bad).toBe(400)
    }
    const res = await h.get(`/v1/coach/dashboard/alerts${week}`, head.token)
    expect(res.statusCode).toBe(200)
    expect(Object.keys(res.json<{ counts: Record<string, number> }>().counts).sort()).toEqual([...ALERT_KEYS].sort())
    expect((await h.get(`/v1/coach/dashboard/feed${week}`, head.token)).statusCode).toBe(200)
  })

  it('judges a range that is already over as it stood when it ended', async () => {
    // 9 to 15 Nov: nobody had a workout planned or missed a meal, and nobody had weighed in by then
    const p = await page(head.token, '?limit=50&from=2026-11-09&to=2026-11-15')
    expect(p.counts).toEqual({ ...Object.fromEntries(ALERT_KEYS.map((k) => [k, 0])), no_weigh_in: 6 })
  })

  it('turns the cards into follow-up tasks for the chosen dates, and lets one be marked done (CW-ADR-054)', async () => {
    type T = { id: string; kind: string; text: string; dueDate: string; client: unknown }
    const week = '&from=2026-11-23&to=2026-11-29'
    const followUps = async (token: string, status = 'todo', range = week) =>
      (await h.get(`/v1/coach/dashboard/tasks?status=${status}${range}`, token)).json<{ tasks: T[] }>().tasks.filter((t) => t.kind === 'follow_up')
    // Fri 27 Nov 2026: Aisha missed and left a workout unmarked this week; Dev has not weighed in.
    const expected = [
      ['follow_up:missed_workouts_in_row:2026-11-23:2026-11-29', 'Follow up: 1 client missed workouts in a row', '2026-11-29', null],
      ['follow_up:training_due:2026-11-23:2026-11-29', 'Follow up: 1 client has workouts not logged', '2026-11-29', null],
      ['follow_up:no_weigh_in:2026-11-23:2026-11-29', 'Follow up: 1 client has not weighed in', '2026-11-29', null],
    ]
    expect((await followUps(head.token)).map((t) => [t.id, t.text, t.dueDate, t.client])).toEqual(expected)
    // with no dates the tasks are this week's, the same
    expect((await h.get('/v1/coach/dashboard/tasks?status=todo', head.token)).json<{ tasks: T[] }>().tasks.filter((t) => t.kind === 'follow_up').map((t) => t.id)).toEqual(expected.map((e) => e[0]))
    // a coach sees tasks about their own clients only: Arjun's clients have none of these three problems
    expect(await followUps(arjun.token)).toEqual([])
    expect((await followUps(neha.token)).length).toBe(3)
    // another range, another set: the days before anyone had weighed in
    expect((await followUps(head.token, 'todo', '&from=2026-11-09&to=2026-11-15')).map((t) => t.text)).toEqual(['Follow up: 6 clients have not weighed in'])

    const id = 'follow_up:no_weigh_in:2026-11-23:2026-11-29'
    expect((await h.post('/v1/coach/dashboard/tasks/status', { ids: [id], done: true }, head.token)).statusCode).toBe(200)
    expect((await followUps(head.token)).map((t) => t.id)).not.toContain(id)
    expect((await h.get('/v1/coach/dashboard/tasks?status=done', head.token)).json<{ tasks: T[] }>().tasks.map((t) => t.id)).toEqual([id])
    // a task that does not apply to its dates (no workouts were planned then) cannot be marked done
    expect((await h.post('/v1/coach/dashboard/tasks/status', { ids: ['follow_up:training_due:2026-11-02:2026-11-08'], done: true }, head.token)).statusCode).toBe(404)
    expect((await h.post('/v1/coach/dashboard/tasks/status', { ids: [id], done: false }, head.token)).statusCode).toBe(200)
    expect((await followUps(head.token)).map((t) => t.id)).toContain(id)
  })

  it('lists, over the chosen dates, the clients the coaches have not touched often enough (CW-ADR-054)', async () => {
    type Tp = { total: number; goal: number; required: number; clients: Array<{ name: string | null; touchpoints: number; lastContactAt: string | null }> }
    const touch = (key: string, at: string) =>
      h.pglite.query("insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at) values ($1, $2, 'comment.add', 'client', $3, $4)", [head.gymId, neha.userId, id[key], at])
    const get = async (query: string, token = head.token) => {
      const res = await h.get(`/v1/coach/dashboard/touchpoints${query}`, token)
      expect(res.statusCode, query).toBe(200)
      return res.json<Tp>()
    }
    // Neha touches Rohan on Wed 25 Nov (this week) and Aisha on Mon 2 Nov (this month, not this week)
    await touch('rohan', '2026-11-25T05:00:00Z')
    await touch('aisha', '2026-11-02T05:00:00Z')

    // this week (no dates asked, then the same dates written out): goal 1 a week, so 1 is asked; everyone but Rohan is short
    const week = await get('')
    expect(week).toMatchObject({ goal: 1, required: 1, total: 5 })
    expect(week.clients.map((c) => c.name)).not.toContain('Rohan Das')
    expect(await get('?from=2026-11-23&to=2026-11-29')).toEqual(week)
    // 1 to 30 Nov is 5 weeks: 5 touchpoints are asked, so even Rohan and Aisha (one each) are short
    const month = await get('?from=2026-11-01&to=2026-11-30&limit=50')
    expect(month).toMatchObject({ goal: 1, required: 5, total: 6 })
    expect(month.clients.find((c) => c.name === 'Rohan Das')?.touchpoints).toBe(1)
    // the fewest touchpoints come first: Rohan and Aisha (1 each) are last
    expect(month.clients.slice(-2).map((c) => c.touchpoints)).toEqual([1, 1])
    // a goal of 0 asks nothing of anybody
    await h.pglite.query('update coach.gym_settings set touchpoint_weekly_goal = 0 where gym_id = $1', [head.gymId])
    expect((await get('?from=2026-11-01&to=2026-11-30')).total).toBe(0)
    await h.pglite.query('update coach.gym_settings set touchpoint_weekly_goal = 1 where gym_id = $1', [head.gymId])
    // a coach sees their own clients only, and a bad range is refused
    expect((await get('', arjun.token)).clients.map((c) => c.name).sort()).toEqual(['Kabir Shah', 'Meera Iyer', 'Sana Ali'])
    expect((await h.get('/v1/coach/dashboard/touchpoints?from=2026-11-29&to=2026-11-23', head.token)).statusCode).toBe(400)
  })

  describe('snooze', () => {
    it("hides a client's alerts from the person who snoozed them, until 00:00 of the day in the gym's zone", async () => {
      const res = await h.post(`/v1/coach/clients/${id.dev}/snooze`, { until: '2026-11-28' }, neha.token)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ until: '2026-11-28', snoozedUntil: '2026-11-27T18:30:00.000Z' })

      const mine = await page(neha.token)
      expect(names(mine)).toEqual(['Aisha Khan'])
      expect(mine).toMatchObject({ all: 1, snoozed: 1 })
      expect(mine.counts.no_food_logged).toBe(0)
      const hidden = await page(neha.token, '?snoozed=true')
      expect(hidden.clients.map((c) => [c.name, c.snoozedUntil])).toEqual([['Dev Patel', '2026-11-27T18:30:00.000Z']])
      // the head coach did not snooze Dev
      expect(names(await page(head.token, `?coaches=${neha.userId}`))).toEqual(['Aisha Khan', 'Dev Patel'])

      expect((await h.del(`/v1/coach/clients/${id.dev}/snooze`, neha.token)).statusCode).toBe(200)
      expect(names(await page(neha.token))).toEqual(['Aisha Khan', 'Dev Patel'])
    })

    it('changes the day when snoozed again', async () => {
      await h.post(`/v1/coach/clients/${id.aisha}/snooze`, { until: '2026-11-28' }, head.token)
      const res = await h.post(`/v1/coach/clients/${id.aisha}/snooze`, { until: '2026-11-30' }, head.token)
      expect(res.json()).toMatchObject({ until: '2026-11-30' })
      expect(await h.count('select count(*)::int as n from coach.alert_snoozes where client_user_id = $1', [id.aisha])).toBe(1)
      await h.del(`/v1/coach/clients/${id.aisha}/snooze`, head.token)
    })

    it('takes a day from tomorrow to 30 days ahead only', async () => {
      for (const until of ['2026-11-27', '2026-12-28', '2026-02-30', 'tomorrow']) {
        const res = await h.post(`/v1/coach/clients/${id.dev}/snooze`, { until }, neha.token)
        expect(res.statusCode, until).toBe(400)
      }
      expect((await h.post(`/v1/coach/clients/${id.dev}/snooze`, { until: '2026-12-27' }, neha.token)).statusCode).toBe(200)
      await h.del(`/v1/coach/clients/${id.dev}/snooze`, neha.token)
    })

    it("refuses another coach's client and another gym's client with the same 404", async () => {
      for (const [who, client] of [
        [neha.token, id.meera],
        [head.token, id.stranger],
      ] as const) {
        expect((await h.post(`/v1/coach/clients/${client}/snooze`, { until: '2026-11-28' }, who)).statusCode).toBe(404)
        expect((await h.del(`/v1/coach/clients/${client}/snooze`, who)).statusCode).toBe(404)
      }
    })
  })

  it("narrows the tiles' overview to the chosen coaches", async () => {
    const all = (await h.get('/v1/coach/clients/overview', head.token)).json<{ compliance: { training: number | null } }>()
    const arjuns = (await h.get(`/v1/coach/clients/overview?coaches=${arjun.userId}`, head.token)).json<{ compliance: { training: number | null } }>()
    expect(all.compliance.training).toBe(0) // only Aisha has workouts
    expect(arjuns.compliance.training).toBeNull()
    expect((await h.get('/v1/coach/clients/overview?coaches=nope', head.token)).statusCode).toBe(400)
  })
})
