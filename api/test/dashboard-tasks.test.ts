import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MAX_OPEN_TASKS } from '../src/routes/dashboard-tasks.ts'
import { createHarness, type Harness } from './harness.ts'

// Task D09.3, slice S1: the Dashboard's manual tasks (spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md,
// sections 5.1 and 7.1, AC-DSH-01 to 07). "Now" is Wed 2 Dec 2026, 10:30 in Kolkata. Synthetic data only.
const NOW = new Date('2026-12-02T05:00:00Z')
const TASKS = '/v1/coach/dashboard/tasks'

type Task = {
  id: string
  kind: 'manual'
  text: string
  dueDate: string | null
  client: { userId: string; name: string | null } | null
  formerClient: boolean
  status: 'todo' | 'done'
  doneAt: string | null
}
type Page = { tasks: Task[]; counts: { todo: number; done: number }; total: number }
type Person = { userId: string; token: string }

describe('Dashboard manual tasks', () => {
  let h: Harness
  let head: Person & { gymId: string }
  let otherHead: Person & { gymId: string }
  let neha: Person
  let arjun: Person
  const client: Record<string, string> = {}

  async function addCoach(subject: string, email: string): Promise<Person> {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(gymId: string, key: string, name: string, coachUserId: string) {
    const userId = await h.seedUser(key, `${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [gymId, userId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [gymId, coachUserId, userId])
    client[key] = userId
  }
  const add = async (token: string, body: object) => {
    const res = await h.post(TASKS, body, token)
    expect(res.statusCode, JSON.stringify(body)).toBe(200)
    return res.json<Task>()
  }
  const list = async (token: string, status: 'todo' | 'done' = 'todo') => {
    const res = await h.get(`${TASKS}?status=${status}`, token)
    expect(res.statusCode).toBe(200)
    return res.json<Page>()
  }
  const texts = (p: Page) => p.tasks.map((t) => t.text)
  /**
   * A task written straight to the table, for tests about listing rather than adding. Adding is limited to 30
   * requests a minute, and the whole file runs inside one minute.
   */
  const seed = async (p: Person, text: string, dueDate: string | null) => ({
    id: h.only(
      (
        await h.pglite.query<{ id: string }>('insert into coach.coach_tasks (gym_id, coach_user_id, text, due_date) values ($1, $2, $3, $4) returning id', [
          head.gymId,
          p.userId,
          text,
          dueDate,
        ])
      ).rows,
    ).id,
  })

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('t-head', 'head@example.test')
    otherHead = await h.seedHeadCoach('t-other', 'other@example.test', 'Other Gym')
    neha = await addCoach('t-neha', 'neha@example.test')
    arjun = await addCoach('t-arjun', 'arjun@example.test')
    await addClient(head.gymId, 'kabir', 'Kabir Shah', neha.userId)
    await addClient(head.gymId, 'dev', 'Dev Patel', arjun.userId)
    await addClient(otherHead.gymId, 'zoya', 'Zoya Other', otherHead.userId)
  })
  afterAll(async () => {
    await h.close()
  })

  it('adds a task with a due date and a client, and lists it in To do (AC-DSH-01)', async () => {
    const task = await add(neha.token, { text: "  Swap Kabir's Mon–Wed sessions  ", dueDate: '2026-12-04', clientId: client.kabir })
    expect(task).toMatchObject({
      kind: 'manual',
      text: "Swap Kabir's Mon–Wed sessions",
      dueDate: '2026-12-04',
      client: { userId: client.kabir, name: 'Kabir Shah' },
      formerClient: false,
      status: 'todo',
      doneAt: null,
    })
    const page = await list(neha.token)
    expect(texts(page)).toContain("Swap Kabir's Mon–Wed sessions")
    expect(page.counts.todo).toBe(page.total)
  })

  it('refuses a missing, blank or too long text, a bad date and unknown fields (AC-DSH-02)', async () => {
    for (const body of [{}, { text: '   ' }, { text: 'x'.repeat(301) }, { text: 'ok', dueDate: '2026-02-30' }, { text: 'ok', priority: 'high' }]) {
      const res = await h.post(TASKS, body, neha.token)
      expect(res.statusCode, JSON.stringify(body)).toBe(400)
      expect(h.errorCode(res)).toBe('VALIDATION_FAILED')
    }
    expect((await add(neha.token, { text: 'x'.repeat(300) })).text).toHaveLength(300)
  })

  it("lets a coach name only their own clients, and the head coach any client of the gym (AC-DSH-03)", async () => {
    expect((await h.post(TASKS, { text: 'Call Dev', clientId: client.dev }, neha.token)).statusCode).toBe(404)
    expect((await h.post(TASKS, { text: 'Call Zoya', clientId: client.zoya }, neha.token)).statusCode).toBe(404)
    expect((await h.post(TASKS, { text: 'Call Zoya', clientId: client.zoya }, head.token)).statusCode).toBe(404)
    expect((await add(head.token, { text: 'Call Dev', clientId: client.dev })).client?.name).toBe('Dev Patel')
  })

  it('orders To do: overdue first, then by due date, then without a due date (AC-DSH-06)', async () => {
    const p = await addCoach('t-order', 'order@example.test')
    await seed(p, 'no date', null)
    await seed(p, 'friday', '2026-12-04')
    await seed(p, 'overdue', '2026-11-30')
    await seed(p, 'today', '2026-12-02')
    expect(texts(await list(p.token))).toEqual(['overdue', 'today', 'friday', 'no date'])
  })

  it("lists only this week's work in To do: due by the week's last day, overdue and undated included (CW-ADR-054)", async () => {
    // the clock is Wed 2 Dec 2026; the gym week runs Mon 30 Nov to Sun 6 Dec
    const p = await addCoach('t-week', 'week@example.test')
    await seed(p, 'last week', '2026-11-25')
    await seed(p, 'sunday', '2026-12-06')
    await seed(p, 'next monday', '2026-12-07')
    await seed(p, 'next month', '2027-01-15')
    await seed(p, 'no date', null)
    const page = await list(p.token)
    expect(texts(page)).toEqual(['last week', 'sunday', 'no date'])
    expect(page.counts.todo).toBe(3)
  })

  it('marks several tasks done at once, and moves them back (AC-DSH-04)', async () => {
    const p = await addCoach('t-status', 'status@example.test')
    const a = await add(p.token, { text: 'a' })
    const b = await add(p.token, { text: 'b' })
    await add(p.token, { text: 'c' })

    const res = await h.post(`${TASKS}/status`, { ids: [a.id, b.id], done: true }, p.token)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ updated: 2 })
    expect(texts(await list(p.token))).toEqual(['c'])
    const done = await list(p.token, 'done')
    expect(texts(done).sort()).toEqual(['a', 'b'])
    expect(done.tasks.every((t) => t.status === 'done' && t.doneAt !== null)).toBe(true)
    expect(done.counts).toEqual({ todo: 1, done: 2 })

    expect((await h.post(`${TASKS}/status`, { ids: [a.id], done: false }, p.token)).statusCode).toBe(200)
    const back = (await list(p.token)).tasks.find((t) => t.id === a.id)
    expect(back).toMatchObject({ status: 'todo', doneAt: null })
  })

  it('refuses an empty or repeated id list', async () => {
    const t = await add(neha.token, { text: 'once' })
    for (const body of [{ ids: [], done: true }, { ids: [t.id, t.id], done: true }, { ids: [t.id] }]) {
      expect((await h.post(`${TASKS}/status`, body, neha.token)).statusCode, JSON.stringify(body)).toBe(400)
    }
  })

  it("keeps each person's tasks private, head coach included, and changes nothing on someone else's task (AC-DSH-05)", async () => {
    const mine = await add(arjun.token, { text: "Arjun's note" })
    const other = await add(arjun.token, { text: "Arjun's other note" })
    expect(texts(await list(head.token))).not.toContain("Arjun's note")
    expect(texts(await list(neha.token))).not.toContain("Arjun's note")

    for (const token of [head.token, neha.token, otherHead.token]) {
      expect((await h.patch(`${TASKS}/${mine.id}`, { text: 'changed' }, token)).statusCode).toBe(404)
      expect((await h.del(`${TASKS}/${mine.id}`, token)).statusCode).toBe(404)
    }
    // one foreign id in the list: 404, and the caller's own task in the same request is not changed either
    const own = await add(neha.token, { text: 'mixed' })
    expect((await h.post(`${TASKS}/status`, { ids: [own.id, other.id], done: true }, neha.token)).statusCode).toBe(404)
    expect((await list(neha.token)).tasks.find((t) => t.id === own.id)?.status).toBe('todo')
    expect((await list(arjun.token)).tasks.map((t) => t.text)).toEqual(expect.arrayContaining(["Arjun's note", "Arjun's other note"]))
  })

  it('edits text, due date and client with the same rules as adding (AC-DSH-04a)', async () => {
    const t = await add(neha.token, { text: 'draft' })
    const res = await h.patch(`${TASKS}/${t.id}`, { text: 'final', dueDate: '2026-12-10', clientId: client.kabir }, neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.json<Task>()).toMatchObject({ text: 'final', dueDate: '2026-12-10', client: { name: 'Kabir Shah' } })

    const cleared = await h.patch(`${TASKS}/${t.id}`, { dueDate: null, clientId: null }, neha.token)
    expect(cleared.json<Task>()).toMatchObject({ text: 'final', dueDate: null, client: null, formerClient: false })

    expect((await h.patch(`${TASKS}/${t.id}`, {}, neha.token)).statusCode).toBe(400)
    expect((await h.patch(`${TASKS}/${t.id}`, { text: '' }, neha.token)).statusCode).toBe(400)
    expect((await h.patch(`${TASKS}/${t.id}`, { clientId: client.dev }, neha.token)).statusCode).toBe(404)
  })

  it('deletes a task and answers it, so Undo can add it back unchanged (AC-DSH-04b)', async () => {
    const t = await add(neha.token, { text: 'oops', dueDate: '2026-12-05', clientId: client.kabir })
    const res = await h.del(`${TASKS}/${t.id}`, neha.token)
    expect(res.statusCode).toBe(200)
    const gone = res.json<Task>()
    expect(texts(await list(neha.token))).not.toContain('oops')

    const back = await add(neha.token, { text: gone.text, dueDate: gone.dueDate, clientId: gone.client?.userId ?? null })
    expect(back).toMatchObject({ text: 'oops', dueDate: '2026-12-05', client: { name: 'Kabir Shah' }, status: 'todo' })
    const doneBack = await add(neha.token, { text: 'was done', done: true })
    expect(doneBack.status).toBe('done')
  })

  it('lists in Done only the tasks done in the last 7 days, newest first (AC-DSH-07)', async () => {
    const p = await addCoach('t-window', 'window@example.test')
    const old = await seed(p, 'eight days ago', null)
    const recent = await seed(p, 'two days ago', null)
    const today = await seed(p, 'today', null)
    await h.pglite.query("update coach.coach_tasks set status = 'done', done_at = $2 where id = $1", [old.id, '2026-11-24T05:00:00Z'])
    await h.pglite.query("update coach.coach_tasks set status = 'done', done_at = $2 where id = $1", [recent.id, '2026-11-30T05:00:00Z'])
    await h.pglite.query("update coach.coach_tasks set status = 'done', done_at = $2 where id = $1", [today.id, '2026-12-02T04:00:00Z'])
    const done = await list(p.token, 'done')
    expect(texts(done)).toEqual(['today', 'two days ago'])
    expect(done.counts.done).toBe(2)
  })

  it('shows a former client, with no name, once the client is archived or moved away', async () => {
    const p = await addCoach('t-former', 'former@example.test')
    await addClient(head.gymId, 'meera', 'Meera Iyer', p.userId)
    await addClient(head.gymId, 'sana', 'Sana Ali', p.userId)
    const archived = await add(p.token, { text: 'about Meera', clientId: client.meera })
    const moved = await add(p.token, { text: 'about Sana', clientId: client.sana })
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [client.meera])
    await h.pglite.query("update coach.client_links set status = 'ended', ended_at = now(), end_reason = 'reassigned' where client_user_id = $1", [client.sana])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, neha.userId, client.sana])

    const tasks = (await list(p.token)).tasks
    for (const id of [archived.id, moved.id]) expect(tasks.find((t) => t.id === id)).toMatchObject({ client: null, formerClient: true })
  })

  it(`stops at ${MAX_OPEN_TASKS} open tasks a person`, async () => {
    const p = await addCoach('t-limit', 'limit@example.test')
    await h.pglite.query(
      "insert into coach.coach_tasks (gym_id, coach_user_id, text) select $1, $2, 'task ' || i from generate_series(1, $3) i",
      [head.gymId, p.userId, MAX_OPEN_TASKS],
    )
    const res = await h.post(TASKS, { text: 'one more' }, p.token)
    expect(res.statusCode).toBe(400)
    expect(h.errorCode(res)).toBe('VALIDATION_FAILED')
  })

  it('writes no audit row: a task is not a touchpoint', async () => {
    const before = await h.count('select count(*)::int as n from coach.audit_log')
    const t = await add(neha.token, { text: 'no audit', clientId: client.kabir })
    await h.patch(`${TASKS}/${t.id}`, { text: 'still none' }, neha.token)
    await h.post(`${TASKS}/status`, { ids: [t.id], done: true }, neha.token)
    await h.del(`${TASKS}/${t.id}`, neha.token)
    expect(await h.count('select count(*)::int as n from coach.audit_log')).toBe(before)
  })

  it('asks for sign-in and gym membership', async () => {
    expect((await h.get(TASKS)).statusCode).toBe(401)
    const loner = await h.seedUser('t-loner', 'loner@example.test')
    expect(loner).toBeTruthy()
    expect((await h.get(TASKS, await h.tokenFor('t-loner'))).statusCode).toBe(409)
  })
})
