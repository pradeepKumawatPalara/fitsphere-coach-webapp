import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

// Task D09.3 slice S2: the gym's weekly touchpoint goal and week start (spec
// docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.5 and 7.4, AC-DSH-22 to 24). Synthetic data only.
const NOW = new Date('2026-12-02T05:00:00Z')
const SETTINGS = '/v1/coach/gym-settings'

type Settings = { touchpointWeeklyGoal: number; weekResetDay: number }
type Person = { userId: string; token: string }

describe('gym touchpoint settings', () => {
  let h: Harness
  let head: Person & { gymId: string }
  let otherHead: Person & { gymId: string }
  let coach: Person
  let client = ''

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('g-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('g-other', 'other@example.test', 'Other Gym')
    const coachId = await h.seedUser('g-coach', 'coach@example.test')
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, coachId])
    coach = { userId: coachId, token: await h.tokenFor('g-coach') }
    client = await h.seedUser('g-client', 'client@example.test')
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, client])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachId, client])
  })
  afterAll(async () => {
    await h.close()
  })

  it('starts at one touchpoint a week, the week starting on Monday, for every member to read', async () => {
    for (const token of [head.token, coach.token]) {
      const res = await h.get(SETTINGS, token)
      expect(res.statusCode).toBe(200)
      expect(res.json<Settings>()).toEqual({ touchpointWeeklyGoal: 1, weekResetDay: 1 })
    }
  })

  it('lets the head coach change both, records before and after, and the client summary follows (AC-DSH-22)', async () => {
    const res = await h.patch(SETTINGS, { touchpointWeeklyGoal: 2, weekResetDay: 0 }, head.token)
    expect(res.statusCode).toBe(200)
    expect(res.json<Settings>()).toEqual({ touchpointWeeklyGoal: 2, weekResetDay: 0 })
    expect((await h.get(SETTINGS, coach.token)).json<Settings>()).toEqual({ touchpointWeeklyGoal: 2, weekResetDay: 0 })

    const audit = h.only(
      (
        await h.pglite.query<{ actor: string; before: Settings; after: Settings }>(
          "select actor_user_id::text as actor, before, after from coach.audit_log where action = 'gym.settings' and entity = 'gym' and entity_id = $1",
          [head.gymId],
        )
      ).rows,
    )
    expect(audit).toEqual({ actor: head.userId, before: { touchpointWeeklyGoal: 1, weekResetDay: 1 }, after: { touchpointWeeklyGoal: 2, weekResetDay: 0 } })

    const summary = await h.get(`/v1/coach/clients/${client}/summary`, head.token)
    expect(summary.json<{ touchpoints: { goal: number } }>().touchpoints.goal).toBe(2)

    // one field at a time keeps the other
    expect((await h.patch(SETTINGS, { touchpointWeeklyGoal: 0 }, head.token)).json<Settings>()).toEqual({ touchpointWeeklyGoal: 0, weekResetDay: 0 })
  })

  it('refuses values out of range, fractions, an empty change and unknown fields (AC-DSH-23)', async () => {
    for (const body of [
      { touchpointWeeklyGoal: 51 },
      { touchpointWeeklyGoal: -1 },
      { touchpointWeeklyGoal: 1.5 },
      { weekResetDay: 7 },
      { weekResetDay: -1 },
      {},
      { touchpointWeeklyGoal: 2, perClient: true },
      { touchpointWeeklyGoal: '2' },
    ]) {
      const res = await h.patch(SETTINGS, body, head.token)
      expect(res.statusCode, JSON.stringify(body)).toBe(400)
      expect(h.errorCode(res)).toBe('VALIDATION_FAILED')
    }
    expect((await h.patch(SETTINGS, { touchpointWeeklyGoal: 50 }, head.token)).statusCode).toBe(200)
  })

  it('refuses a coach, and changes nothing (AC-DSH-24)', async () => {
    const before = (await h.get(SETTINGS, head.token)).json<Settings>()
    const res = await h.patch(SETTINGS, { touchpointWeeklyGoal: 3 }, coach.token)
    expect(res.statusCode).toBe(403)
    expect(h.errorCode(res)).toBe('FORBIDDEN')
    expect((await h.get(SETTINGS, head.token)).json<Settings>()).toEqual(before)
  })

  it("keeps each gym's settings to itself", async () => {
    await h.patch(SETTINGS, { touchpointWeeklyGoal: 7 }, otherHead.token)
    expect((await h.get(SETTINGS, otherHead.token)).json<Settings>().touchpointWeeklyGoal).toBe(7)
    expect((await h.get(SETTINGS, head.token)).json<Settings>().touchpointWeeklyGoal).not.toBe(7)
  })

  it('writes no touchpoint: the audit action is not a calendar, lifestyle, comment or reaction one', async () => {
    const n = await h.count("select count(*)::int as n from coach.audit_log where action ~ '^(calendar|lifestyle|comment|reaction)[.]'")
    expect(n).toBe(0)
  })
})
