import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { programEnding, programEndingText } from '../src/compliance/program-ending.ts'
import { createHarness, type Harness } from './harness.ts'

// Task D09.3 slice S6: the "Program ending soon" automatic task (spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md
// 5.2, AC-DSH-08 to 12; CW-ADR-044). "Now" is Wed 2 Dec 2026, 10:30 in Kolkata. Synthetic data only.
const NOW = new Date('2026-12-02T05:00:00Z')
const TASKS = '/v1/coach/dashboard/tasks'

describe('the rule (pure)', () => {
  const base = { type: 'standard' as const, weeks: 2, startDate: '2026-11-23', startFromDay: 1, otherStarts: [], today: '2026-12-02' }

  it("uses the Programs tab's end day: start + weeks x 7 - start day", () => {
    // 2 weeks from Mon 23 Nov, Day 1: the last day is Sun 6 Dec, 4 days away
    expect(programEnding(base)).toEqual({ end: '2026-12-06', left: 4 })
    // started on Day 3: two days fewer to go
    expect(programEnding({ ...base, startFromDay: 3 })).toEqual({ end: '2026-12-04', left: 2 })
  })

  it('shows from 7 days before the last day to the last day itself, and never after', () => {
    expect(programEnding({ ...base, today: '2026-11-29' })?.left).toBe(7)
    expect(programEnding({ ...base, today: '2026-11-28' })).toBeNull() // 8 days left
    expect(programEnding({ ...base, today: '2026-12-06' })?.left).toBe(0)
    expect(programEnding({ ...base, today: '2026-12-07' })).toBeNull() // already ended
  })

  it('never fires for a Live program, a program without weeks, or when a next program starts after the end', () => {
    expect(programEnding({ ...base, type: 'live' })).toBeNull()
    expect(programEnding({ ...base, weeks: 0 })).toBeNull()
    expect(programEnding({ ...base, otherStarts: ['2026-12-07'] })).toBeNull()
    // another program that started earlier is not a next one
    expect(programEnding({ ...base, otherStarts: ['2026-11-01'] })).toEqual({ end: '2026-12-06', left: 4 })
  })

  it('words the task with the first name and the days left', () => {
    expect(programEndingText('Meera Iyer', 'Fat loss foundations', 3)).toBe('Meera\'s program "Fat loss foundations" ends in 3 days: assign the next one')
    expect(programEndingText('Meera Iyer', 'X', 1)).toBe('Meera\'s program "X" ends tomorrow: assign the next one')
    expect(programEndingText(null, 'X', 0)).toBe('This client\'s program "X" ends today: assign the next one')
  })
})

type Task = { id: string; kind: string; text: string; dueDate: string | null; client: { userId: string; name: string | null } | null; status: string; doneAt: string | null }
type Page = { tasks: Task[]; counts: { todo: number; done: number }; total: number }
type Person = { userId: string; token: string }

describe('Program ending soon in the to-do (API)', () => {
  let h: Harness
  let head: Person & { gymId: string }
  let neha: Person
  let arjun: Person
  const id: Record<string, string> = {}
  const training: Record<string, string> = {}

  async function addCoach(subject: string, email: string): Promise<Person> {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(key: string, name: string, coachUserId: string) {
    const userId = await h.seedUser(`pe-${key}`, `pe-${key}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, userId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachUserId, userId])
    id[key] = userId
  }
  /** A program of that type and number of weeks. */
  async function program(name: string, weeks: number, type: 'standard' | 'live' = 'standard') {
    const pid = h.only((await h.pglite.query<{ id: string }>('insert into coach.programs (gym_id, name, type) values ($1, $2, $3) returning id', [head.gymId, name, type])).rows).id
    for (let w = 1; w <= weeks; w += 1) await h.pglite.query('insert into coach.program_weeks (gym_id, program_id, week_no) values ($1, $2, $3)', [head.gymId, pid, w])
    return pid
  }
  async function assign(key: string, programId: string, start: string, label = key) {
    training[label] = h.only(
      (
        await h.pglite.query<{ id: string }>(
          "insert into coach.trainings (gym_id, client_user_id, program_id, start_date, status) values ($1, $2, $3, $4, 'active') returning id::text as id",
          [head.gymId, id[key], programId, start],
        )
      ).rows,
    ).id
  }
  const list = async (token: string, query = '') => {
    const res = await h.get(`${TASKS}${query}`, token)
    expect(res.statusCode, query).toBe(200)
    return res.json<Page>()
  }
  const autos = (p: Page) => p.tasks.filter((t) => t.kind === 'program_ending')
  const setStatus = (token: string, ids: string[], done: boolean) => h.post(`${TASKS}/status`, { ids, done }, token)

  beforeAll(async () => {
    h = await createHarness({ now: NOW })
    head = await h.seedHeadCoach('pe-head', 'pe-head@example.test')
    neha = await addCoach('pe-neha', 'pe-neha@example.test')
    arjun = await addCoach('pe-arjun', 'pe-arjun@example.test')
    for (const [key, name, coach] of [
      ['meera', 'Meera Iyer', neha.userId],
      ['rohan', 'Rohan Sharma', neha.userId],
      ['sana', 'Sana Ali', neha.userId],
      ['kabir', 'Kabir Shah', neha.userId],
      ['dev', 'Dev Patel', neha.userId],
      ['tara', 'Tara Bose', neha.userId],
      ['zaid', 'Zaid Khan', neha.userId],
      ['aisha', 'Aisha Khan', arjun.userId],
    ] as const)
      await addClient(key, name, coach)

    const twoWeeks = await program('Fat loss foundations', 2)
    const fourWeeks = await program('Hypertrophy block', 4)
    const live = await program('Iron Gym WOD', 2, 'live')
    await assign('meera', twoWeeks, '2026-11-23') // ends Sun 6 Dec: in 4 days
    await assign('rohan', twoWeeks, '2026-11-23') // ends in 4 days, but a next program is set
    await assign('rohan', fourWeeks, '2026-12-07', 'rohan-next')
    await assign('sana', fourWeeks, '2026-11-23') // ends 20 Dec: 18 days away
    await assign('kabir', live, '2026-11-23') // Live: never
    await assign('dev', twoWeeks, '2026-11-01') // ended 14 Nov
    await assign('tara', twoWeeks, '2026-11-23') // training switched off
    await h.pglite.query('update coach.gym_clients set training_enabled = false where client_user_id = $1', [id.tara])
    await assign('zaid', twoWeeks, '2026-11-23') // archived client
    await h.pglite.query("update coach.gym_clients set status = 'archived', archived_at = now() where client_user_id = $1", [id.zaid])
    await assign('aisha', twoWeeks, '2026-11-19') // ends today, Arjun's client
  })
  afterAll(async () => {
    await h.close()
  })

  it('adds the task 7 days or less before a Standard program ends, with no next program (AC-DSH-08, 10)', async () => {
    const p = await list(head.token)
    expect(autos(p).map((t) => t.text)).toEqual([
      'Aisha\'s program "Fat loss foundations" ends today: assign the next one',
      'Meera\'s program "Fat loss foundations" ends in 4 days: assign the next one',
    ])
    expect(autos(p)[1]).toMatchObject({ id: `program_ending:${training.meera}`, dueDate: '2026-12-06', client: { userId: id.meera, name: 'Meera Iyer' }, status: 'todo' })
    expect(p.counts.todo).toBe(2)
  })

  it('shows a coach their own clients only, and the head coach the coach chosen under Showing (AC-DSH-11)', async () => {
    expect(autos(await list(neha.token)).map((t) => t.client?.name)).toEqual(['Meera Iyer'])
    expect(autos(await list(arjun.token)).map((t) => t.client?.name)).toEqual(['Aisha Khan'])
    expect(autos(await list(head.token, `?coaches=${neha.userId}`)).map((t) => t.client?.name)).toEqual(['Meera Iyer'])
  })

  it('marking it done moves it to Done for that person only, and Move back returns it (AC-DSH-12)', async () => {
    const key = `program_ending:${training.meera}`
    expect((await setStatus(neha.token, [key], true)).statusCode).toBe(200)
    expect(autos(await list(neha.token))).toEqual([])
    const done = await list(neha.token, '?status=done')
    expect(autos(done)).toMatchObject([{ id: key, status: 'done' }])
    expect(done.counts).toEqual({ todo: 0, done: 1 })
    // the head coach still has it to do
    expect(autos(await list(head.token)).map((t) => t.id)).toContain(key)

    expect((await setStatus(neha.token, [key], false)).statusCode).toBe(200)
    expect(autos(await list(neha.token)).map((t) => t.id)).toEqual([key])
    // moving back one that was never marked is a 404
    expect((await setStatus(neha.token, [key], false)).statusCode).toBe(404)
  })

  it('refuses to mark a task that does not apply, or belongs to a client the caller cannot see', async () => {
    expect((await setStatus(neha.token, [`program_ending:${training.rohan}`], true)).statusCode).toBe(404)
    expect((await setStatus(neha.token, [`program_ending:${training.aisha}`], true)).statusCode).toBe(404)
    expect((await setStatus(neha.token, ['program_ending:not-a-uuid'], true)).statusCode).toBe(400)
  })

  it('keeps the hidden "marked done" rows out of the manual tasks', async () => {
    const key = `program_ending:${training.aisha}`
    expect((await setStatus(arjun.token, [key], true)).statusCode).toBe(200)
    const hidden = h.only((await h.pglite.query<{ id: string }>('select id::text as id from coach.coach_tasks where automatic = true and text = $1', [key])).rows).id
    expect((await h.patch(`${TASKS}/${hidden}`, { text: 'changed' }, arjun.token)).statusCode).toBe(404)
    expect((await h.del(`${TASKS}/${hidden}`, arjun.token)).statusCode).toBe(404)
    expect((await setStatus(arjun.token, [hidden], false)).statusCode).toBe(404)
    const done = await list(arjun.token, '?status=done')
    expect(done.tasks.filter((t) => t.kind === 'manual')).toEqual([])
    await setStatus(arjun.token, [key], false)
  })

  it('clears by itself once fixed: a next program is assigned (AC-DSH-09)', async () => {
    const twelve = await program('Strength 12', 12)
    await assign('meera', twelve, '2026-12-07', 'meera-next')
    expect(autos(await list(neha.token))).toEqual([])
    expect(autos(await list(head.token)).map((t) => t.client?.name)).toEqual(['Aisha Khan'])
  })

  it('clears by itself once the training is removed or the client archived (AC-DSH-09)', async () => {
    await h.pglite.query("update coach.trainings set status = 'removed', removed_at = now() where id = $1", [training.aisha])
    expect(autos(await list(head.token))).toEqual([])
  })

  it('puts automatic tasks first on the first page, and pages manual tasks after them', async () => {
    const p2 = await program('Two more', 2)
    await assign('sana', p2, '2026-11-24', 'sana-two') // ends 7 Dec: in 5 days; Sana's 4-week program started earlier
    for (let i = 1; i <= 3; i += 1) await h.post(TASKS, { text: `manual ${i}` }, neha.token)
    const first = await list(neha.token, '?limit=2')
    expect(first.tasks.map((t) => t.kind)).toEqual(['program_ending', 'manual', 'manual'])
    expect(first.total).toBe(4)
    const next = await list(neha.token, `?limit=2&offset=${first.tasks.length}`)
    expect(next.tasks.map((t) => t.text)).toEqual(['manual 1'])
  })
})
