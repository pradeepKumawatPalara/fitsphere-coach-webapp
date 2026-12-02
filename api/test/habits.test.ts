import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scheduledOn, statusOf } from '../src/routes/habits.ts'
import { createHarness, only, type Harness } from './harness.ts'

// D08.2 (CW-D-42, Proposed): the habits API, /v1/coach/clients/:clientId/habits. Synthetic data only.
// "Today" in the harness is Fri 27 Nov 2026 (the client's own day, Asia/Kolkata).

const NOW = new Date('2026-11-27T05:00:00Z')

type Habit = {
  id: string
  name: string
  icon: string | null
  note: string | null
  targetValue: number
  unit: string
  tolerance: number
  metMin: number
  metMax: number
  startDate: string
  endDate: string | null
  reminderTime: string | null
  repeatRule: string
  repeatWeeks: number | null
}
type Entry = { habitId: string; day: string; value: number | null; status: string }
type List = { from: string; to: string; today: string; timeZone: string; habits: Habit[]; entries: Entry[] }

const WATER = { name: 'Water', targetValue: 3, unit: 'litres', tolerance: 0.5, startDate: '2026-11-23', repeatRule: 'daily', repeatWeeks: 4, reminderTime: '20:00' }

describe('scheduledOn and statusOf', () => {
  const h = (rule: string, start: string, end: string | null) => ({ start_date: start, end_date: end, repeat_rule: rule as never })

  it('applies each repeat rule from the start day and stops after the end day', () => {
    expect(scheduledOn(h('none', '2026-11-23', null), '2026-11-23')).toBe(true)
    expect(scheduledOn(h('none', '2026-11-23', null), '2026-11-24')).toBe(false)
    expect(scheduledOn(h('daily', '2026-11-23', '2026-11-25'), '2026-11-26')).toBe(false)
    expect(scheduledOn(h('daily', '2026-11-23', null), '2026-11-22')).toBe(false)
    expect([23, 24, 25, 26, 27].map((d) => scheduledOn(h('every_other_day', '2026-11-23', null), `2026-11-${d}`))).toEqual([true, false, true, false, true])
    expect([23, 30, 24].map((d) => scheduledOn(h('weekly', '2026-11-23', null), d === 30 ? '2026-11-30' : `2026-11-${d}`))).toEqual([true, true, false])
    // Mon 23 Nov 2026 to Sun 29 Nov: Monday to Friday only
    expect([23, 24, 25, 26, 27, 28, 29].map((d) => scheduledOn(h('weekdays', '2026-11-23', null), `2026-11-${d}`))).toEqual([true, true, true, true, true, false, false])
  })

  it('judges a value against target ± tolerance, and an empty day by where it falls against today', () => {
    const t = { target_value: 3, tolerance: 0.5 }
    expect(statusOf(t, 2.5, '2026-11-24', '2026-11-27')).toBe('met')
    expect(statusOf(t, 3.5, '2026-11-24', '2026-11-27')).toBe('met')
    expect(statusOf(t, 2.4, '2026-11-24', '2026-11-27')).toBe('under')
    expect(statusOf(t, 2.4, '2026-11-27', '2026-11-27')).toBe('due')
    expect(statusOf(t, 3.6, '2026-11-27', '2026-11-27')).toBe('over')
    expect(statusOf(t, 3.6, '2026-11-24', '2026-11-27')).toBe('over')
    expect(statusOf(t, null, '2026-11-26', '2026-11-27')).toBe('missed')
    expect(statusOf(t, null, '2026-11-27', '2026-11-27')).toBe('due')
    expect(statusOf(t, null, '2026-11-28', '2026-11-27')).toBe('planned')
    expect(statusOf({ target_value: 1, tolerance: 0 }, 1, '2026-11-24', '2026-11-27')).toBe('met')
  })
})

describe('habits API', () => {
  let h: Harness
  let head: { userId: string; token: string; gymId: string }
  let otherHead: { userId: string; token: string; gymId: string }
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  const client: Record<string, string> = {}

  const base = (key: string) => `/v1/coach/clients/${client[key]}/habits`
  const range = (key: string, from: string, to: string) => `${base(key)}?from=${from}&to=${to}`
  const count = async (sql: string, params: unknown[] = []) => Number(only((await h.pglite.query<{ n: string }>(sql, params)).rows).n)

  async function addClient(gymId: string, key: string, coachUserId: string | null) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query("insert into coach.gym_clients (gym_id, client_user_id, started_at) values ($1, $2, '2026-11-01T00:00:00+05:30')", [gymId, userId])
    if (coachUserId) await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    client[key] = userId
  }
  async function log(habitId: string, key: string, day: string, value: number) {
    await h.pglite.query('insert into coach.habit_logs (gym_id, client_user_id, target_id, day, value) values ($1, $2, $3, $4, $5)', [head.gymId, client[key], habitId, day, value])
  }
  async function create(key: string, body: object, token = neha.token) {
    const res = await h.post(base(key), body, token)
    expect(res.statusCode).toBe(201)
    return res.json<{ habit: Habit }>().habit
  }

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('k-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('k-other', 'other@example.test', 'Other Gym')
    for (const [key, email, who] of [['k-neha', 'neha@example.test', 'neha'], ['k-arjun', 'arjun@example.test', 'arjun']] as const) {
      const userId = await h.seedUser(key, email)
      await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
      const coach = { userId, token: await h.tokenFor(key) }
      if (who === 'neha') neha = coach
      else arjun = coach
    }
    await addClient(head.gymId, 'aisha', neha.userId)
    await addClient(head.gymId, 'rohan', arjun.userId)
    await addClient(otherHead.gymId, 'stranger', otherHead.userId)
  }, 120_000)
  afterAll(async () => {
    await h.close()
  })

  it('adds a habit, works the end day out from the weeks, and returns what counts as met', async () => {
    const habit = await create('aisha', { ...WATER, note: 'Sip through the day', icon: 'droplet' })
    expect(habit).toMatchObject({
      name: 'Water',
      note: 'Sip through the day',
      icon: 'droplet',
      targetValue: 3,
      unit: 'litres',
      tolerance: 0.5,
      metMin: 2.5,
      metMax: 3.5,
      startDate: '2026-11-23',
      endDate: '2026-12-20', // 4 weeks from Mon 23 Nov: the last day is Sun 20 Dec
      reminderTime: '20:00',
      repeatRule: 'daily',
      repeatWeeks: 4,
    })
    expect(await count("select count(*) as n from coach.audit_log where action = 'habit.create'")).toBeGreaterThan(0)
  })

  it('lists the habits that overlap the range with a status for every scheduled day, from the client\'s own today', async () => {
    const habit = only((await h.get(range('aisha', '2026-11-23', '2026-11-29'), neha.token)).json<List>().habits)
    await log(habit.id, 'aisha', '2026-11-23', 3.0)
    await log(habit.id, 'aisha', '2026-11-24', 2.2)
    await log(habit.id, 'aisha', '2026-11-25', 3.8)
    // 26 Nov has no value, 27 Nov is today with a partial value, 28 and 29 Nov are ahead
    await log(habit.id, 'aisha', '2026-11-27', 1.5)
    const res = await h.get(range('aisha', '2026-11-23', '2026-11-29'), neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    const body = res.json<List>()
    expect(body).toMatchObject({ from: '2026-11-23', to: '2026-11-29', today: '2026-11-27', timeZone: 'Asia/Kolkata' })
    expect(body.entries.map((e) => [e.day, e.value, e.status])).toEqual([
      ['2026-11-23', 3, 'met'],
      ['2026-11-24', 2.2, 'under'],
      ['2026-11-25', 3.8, 'over'],
      ['2026-11-26', null, 'missed'],
      ['2026-11-27', 1.5, 'due'], // still short, but today is not over: it can still be reached
      ['2026-11-28', null, 'planned'],
      ['2026-11-29', null, 'planned'],
    ])
    // a range before the habit starts or after it ends has none of it
    expect((await h.get(range('aisha', '2026-11-01', '2026-11-22'), neha.token)).json<List>().habits).toEqual([])
    expect((await h.get(range('aisha', '2026-12-21', '2026-12-31'), neha.token)).json<List>().habits).toEqual([])
    // the last day shows, the day after does not
    expect((await h.get(range('aisha', '2026-12-20', '2026-12-21'), neha.token)).json<List>().entries.map((e) => e.day)).toEqual(['2026-12-20'])
  })

  it('shows today as due when nothing is logged yet, and only the scheduled days of a weekday habit', async () => {
    const habit = await create('rohan', { name: 'Mobility', targetValue: 15, unit: 'min', startDate: '2026-11-23', repeatRule: 'weekdays', repeatWeeks: 1 }, arjun.token)
    const body = (await h.get(range('rohan', '2026-11-23', '2026-11-29'), arjun.token)).json<List>()
    expect(body.entries.filter((e) => e.habitId === habit.id).map((e) => [e.day, e.status])).toEqual([
      ['2026-11-23', 'missed'],
      ['2026-11-24', 'missed'],
      ['2026-11-25', 'missed'],
      ['2026-11-26', 'missed'],
      ['2026-11-27', 'due'],
    ])
    expect(habit.metMin).toBe(15) // no tolerance: only the target counts
  })

  it('moves a habit by a new start day (its length stays), and changes its other fields', async () => {
    const habit = await create('aisha', { name: 'Walk', targetValue: 20, unit: 'min', tolerance: 5, startDate: '2026-12-01', endDate: '2026-12-10', repeatRule: 'every_other_day' })
    const moved = await h.patch(`${base('aisha')}/${habit.id}`, { startDate: '2026-12-08' }, neha.token)
    expect(moved.statusCode).toBe(200)
    expect(moved.json<{ habit: Habit }>().habit).toMatchObject({ startDate: '2026-12-08', endDate: '2026-12-17', repeatWeeks: null })

    const changed = await h.patch(`${base('aisha')}/${habit.id}`, { name: 'Walk after dinner', targetValue: 25, note: null, reminderTime: '20:30' }, neha.token)
    expect(changed.json<{ habit: Habit }>().habit).toMatchObject({ name: 'Walk after dinner', targetValue: 25, note: null, reminderTime: '20:30', startDate: '2026-12-08', endDate: '2026-12-17' })

    // weeks replace the end day, and a new start day with weeks works the end out again
    const weeks = await h.patch(`${base('aisha')}/${habit.id}`, { repeatWeeks: 2 }, neha.token)
    expect(weeks.json<{ habit: Habit }>().habit).toMatchObject({ endDate: '2026-12-21', repeatWeeks: 2 })
    const shifted = await h.patch(`${base('aisha')}/${habit.id}`, { startDate: '2026-12-15' }, neha.token)
    expect(shifted.json<{ habit: Habit }>().habit).toMatchObject({ startDate: '2026-12-15', endDate: '2026-12-28', repeatWeeks: 2 })
    // 'none' drops the end; an end day replaces weeks
    const none = await h.patch(`${base('aisha')}/${habit.id}`, { repeatRule: 'none' }, neha.token)
    expect(none.json<{ habit: Habit }>().habit).toMatchObject({ repeatRule: 'none', endDate: null, repeatWeeks: null })
  })

  it('copies a habit to another start day, keeping its length, and leaves the original and its values alone', async () => {
    const original = await create('aisha', { name: 'Stretch', targetValue: 10, unit: 'min', startDate: '2026-12-01', endDate: '2026-12-07', repeatRule: 'daily' })
    await log(original.id, 'aisha', '2026-12-01', 10)
    const res = await h.post(`${base('aisha')}/${original.id}/copy`, { startDate: '2026-12-15' }, neha.token)
    expect(res.statusCode).toBe(201)
    const copy = res.json<{ habit: Habit }>().habit
    expect(copy).toMatchObject({ name: 'Stretch', startDate: '2026-12-15', endDate: '2026-12-21', repeatRule: 'daily' })
    expect(copy.id).not.toBe(original.id)
    expect(await count('select count(*) as n from coach.habit_logs where target_id = $1', [copy.id])).toBe(0) // values are not copied
    expect(await count('select count(*) as n from coach.habit_logs where target_id = $1', [original.id])).toBe(1)

    const weeks = await create('aisha', { ...WATER, name: 'Water 2', startDate: '2027-01-04', repeatWeeks: 2 })
    const copied = await h.post(`${base('aisha')}/${weeks.id}/copy`, { startDate: '2027-02-01' }, neha.token)
    expect(copied.json<{ habit: Habit }>().habit).toMatchObject({ startDate: '2027-02-01', endDate: '2027-02-14', repeatWeeks: 2 })
  })

  it('deletes a habit together with its logged values', async () => {
    const habit = await create('aisha', { name: 'Reading', targetValue: 20, unit: 'pages', startDate: '2026-12-01', repeatRule: 'daily' })
    await log(habit.id, 'aisha', '2026-12-01', 21)
    expect((await h.del(`${base('aisha')}/${habit.id}`, neha.token)).statusCode).toBe(204)
    expect(await count('select count(*) as n from coach.lifestyle_targets where id = $1', [habit.id])).toBe(0)
    expect(await count('select count(*) as n from coach.habit_logs where target_id = $1', [habit.id])).toBe(0)
    expect((await h.del(`${base('aisha')}/${habit.id}`, neha.token)).statusCode).toBe(404)
    expect(await count("select count(*) as n from coach.audit_log where action = 'habit.delete'")).toBe(1)
  })

  it('rejects details that are missing or do not fit together', async () => {
    const bad: object[] = [
      {},
      { ...WATER, name: '' },
      { ...WATER, name: 'x'.repeat(61) },
      { ...WATER, targetValue: -1 },
      { ...WATER, unit: '' },
      { ...WATER, repeatRule: 'monthly' },
      { ...WATER, startDate: 'tomorrow' },
      { ...WATER, reminderTime: '8 pm' },
      { ...WATER, repeatWeeks: 0 },
      { ...WATER, repeatWeeks: 53 },
      { ...WATER, endDate: '2026-12-31' }, // end day and weeks together
      { ...WATER, repeatRule: 'none' }, // 'none' has no weeks
      { ...WATER, repeatRule: 'daily', repeatWeeks: null, endDate: '2026-11-01' }, // ends before it starts
      { ...WATER, surprise: true },
    ]
    for (const body of bad) expect((await h.post(base('aisha'), body, neha.token)).statusCode, JSON.stringify(body)).toBe(400)
    const habit = await create('aisha', { name: 'Check', targetValue: 1, unit: 'x', startDate: '2026-12-01', repeatRule: 'none' })
    for (const body of [{}, { targetValue: 'a' }, { startDate: 'x' }, { repeatRule: 'daily', endDate: '2026-12-02', repeatWeeks: 1 }, { endDate: '2026-11-01', repeatRule: 'daily' }]) {
      expect((await h.patch(`${base('aisha')}/${habit.id}`, body, neha.token)).statusCode, JSON.stringify(body)).toBe(400)
    }
    for (const q of ['', '?from=2026-11-23', '?from=2026-11-29&to=2026-11-23', '?from=2026-01-01&to=2026-12-31']) {
      expect((await h.get(`${base('aisha')}${q}`, neha.token)).statusCode, q).toBe(400)
    }
    expect((await h.post(`${base('aisha')}/${habit.id}/copy`, { startDate: 'x' }, neha.token)).statusCode).toBe(400)
  })

  it('lets the head coach reach any client of the gym, a coach only their own, and nobody reach another gym', async () => {
    const habit = await create('rohan', { name: 'Private', targetValue: 1, unit: 'x', startDate: '2026-12-01', repeatRule: 'none' }, arjun.token)
    expect((await h.get(range('rohan', '2026-12-01', '2026-12-07'), head.token)).json<List>().habits.map((x) => x.id)).toContain(habit.id)
    expect((await h.get(range('rohan', '2026-12-01', '2026-12-07'), neha.token)).statusCode).toBe(404) // another coach's client
    expect((await h.post(base('rohan'), WATER, neha.token)).statusCode).toBe(404)
    expect((await h.patch(`${base('rohan')}/${habit.id}`, { name: 'Mine' }, neha.token)).statusCode).toBe(404)
    expect((await h.del(`${base('rohan')}/${habit.id}`, neha.token)).statusCode).toBe(404)
    expect((await h.post(`${base('rohan')}/${habit.id}/copy`, { startDate: '2026-12-08' }, neha.token)).statusCode).toBe(404)
    // another gym, an unknown id and a bad id all look the same
    expect((await h.get(range('stranger', '2026-12-01', '2026-12-07'), head.token)).statusCode).toBe(404)
    expect((await h.get(`/v1/coach/clients/6b6f0a3e-0000-4000-8000-000000000001/habits?from=2026-12-01&to=2026-12-07`, head.token)).statusCode).toBe(404)
    expect((await h.get('/v1/coach/clients/not-an-id/habits?from=2026-12-01&to=2026-12-07', head.token)).statusCode).toBe(404)
    // a habit of one client cannot be reached through another client's path
    const aishaHabit = await create('aisha', { name: 'Hers', targetValue: 1, unit: 'x', startDate: '2026-12-01', repeatRule: 'none' })
    expect((await h.patch(`${base('rohan')}/${aishaHabit.id}`, { name: 'x' }, head.token)).statusCode).toBe(404)
    expect((await h.del(`${base('rohan')}/${aishaHabit.id}`, head.token)).statusCode).toBe(404)
    expect((await h.get(range('aisha', '2026-12-01', '2026-12-07'))).statusCode).toBe(401)
  })

  it('makes an archived client\'s habits read-only', async () => {
    const habit = await create('rohan', { name: 'Before', targetValue: 1, unit: 'x', startDate: '2026-12-01', repeatRule: 'none' }, arjun.token)
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [client.rohan])
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'archived' where client_user_id = $1", [client.rohan])
    expect((await h.get(range('rohan', '2026-12-01', '2026-12-07'), arjun.token)).statusCode).toBe(200)
    expect((await h.post(base('rohan'), WATER, arjun.token)).statusCode).toBe(409)
    expect((await h.patch(`${base('rohan')}/${habit.id}`, { name: 'After' }, arjun.token)).statusCode).toBe(409)
    expect((await h.del(`${base('rohan')}/${habit.id}`, arjun.token)).statusCode).toBe(409)
    expect((await h.post(`${base('rohan')}/${habit.id}/copy`, { startDate: '2026-12-08' }, arjun.token)).statusCode).toBe(409)
  })
})
