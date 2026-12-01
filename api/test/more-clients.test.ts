// Runs seed/more-clients.sql (20 extra dummy clients) on top of seed/dummy-data.sql against the real
// migrations on an in-memory Postgres, and checks it adds them once, and that removal takes them out.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, type Harness } from './harness.ts'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const HEAD = 'head@example.test'
const forHead = (sql: string) => sql.replace("v_head_email constant text := 'unatisharma@appbaytech.com'", `v_head_email constant text := '${HEAD}'`)

let h: Harness
let gym: string
let more: string

const activeClients = () => h.count("select count(*)::int n from coach.gym_clients where gym_id = $1 and status = 'active'", [gym])

beforeAll(async () => {
  h = await createHarness()
  gym = (await h.seedHeadCoach('m-head', HEAD)).gymId
  more = forHead(await readFile(join(root, 'seed', 'more-clients.sql'), 'utf8'))
  await h.pglite.exec(forHead(await readFile(join(root, 'seed', 'dummy-data.sql'), 'utf8')))
}, 120_000)
afterAll(async () => h.close())

describe('20 more dummy clients', () => {
  it('asks for the sample coaches first when they are missing', async () => {
    const other = await createHarness()
    await other.seedHeadCoach('m-head2', HEAD)
    let message = ''
    try {
      await other.pglite.exec(more)
    } catch (error) {
      message = (error as Error).message
    }
    await other.close()
    expect(message).toContain('Run seed/dummy-data.sql first')
  })

  it('adds 20 active clients with a coach, a profile and logs, and adding twice changes nothing', async () => {
    const before = await activeClients()
    await h.pglite.exec(more)
    expect(await activeClients()).toBe(before + 20)
    expect(await h.count("select count(*)::int n from app.profiles p join app.users u on u.id = p.user_id where u.email in (select 'client' || g || '@seed.fitsphere.test' from generate_series(13, 32) g)")).toBe(20)
    expect(await h.count("select count(distinct w.user_id)::int n from app.workouts w join app.users u on u.id = w.user_id where u.email in (select 'client' || g || '@seed.fitsphere.test' from generate_series(13, 32) g)")).toBeGreaterThan(10)
    await h.pglite.exec(more)
    expect(await activeClients()).toBe(before + 20)
  })

  it('spreads them over the head coach and the three sample coaches', async () => {
    const rows = await h.pglite.query<{ n: number }>(
      `select count(*)::int n from coach.client_links l join app.users u on u.id = l.client_user_id
       where l.gym_id = $1 and l.status = 'active' and u.email in (select 'client' || g || '@seed.fitsphere.test' from generate_series(13, 32) g)
       group by l.coach_user_id`,
      [gym],
    )
    expect(rows.rows).toHaveLength(4)
    expect(rows.rows.every((r) => r.n === 5)).toBe(true)
  })

  it('is removed by the normal removal script', async () => {
    await h.pglite.exec(await readFile(join(root, 'seed', 'remove-dummy-data.sql'), 'utf8'))
    expect(await h.count("select count(*)::int n from app.users where email like '%@seed.fitsphere.test'")).toBe(0)
  })
})
