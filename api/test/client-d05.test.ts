import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { csvCell, EXPORT_FIELDS, toCsv } from '../src/routes/client-export.ts'
import { createHarness, type Harness } from './harness.ts'

// Task D05.1 (tags, archive and restore, export audit) and D05.2 (client detail, private notes).
// CW-ADR-034 and CW-ADR-035 (Proposed).

type Person = { userId: string; token: string }

describe('clients: tags, archive, export, detail and notes', () => {
  let h: Harness
  let head: Person & { gymId: string }
  let neha: Person
  let arjun: Person
  let aisha: string // Neha's
  let rohan: string // Arjun's
  let leaver: Person
  let orphan: string // the leaver's, who is archived and whose coach then leaves

  async function addCoach(subject: string, email: string): Promise<Person> {
    const userId = await h.seedUser(subject, email)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(subject: string, name: string, coachUserId: string): Promise<string> {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query('insert into app.profiles (user_id, name) values ($1, $2)', [userId, name])
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id, goal) values ($1, $2, $3)', [head.gymId, userId, 'Fat loss'])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [head.gymId, coachUserId, userId])
    return userId
  }
  const audits = (action: string) => h.count('select count(*)::int as n from coach.audit_log where action = $1', [action])

  beforeAll(async () => {
    h = await createHarness()
    head = await h.seedHeadCoach('d5-head', 'head@example.test')
    neha = await addCoach('d5-neha', 'neha@example.test')
    arjun = await addCoach('d5-arjun', 'arjun@example.test')
    aisha = await addClient('d5-c1', 'Aisha Khan', neha.userId)
    rohan = await addClient('d5-c2', 'Rohan Das', arjun.userId)
    await addClient('d5-c3', '=HYPERLINK("x")', neha.userId) // Neha's, with a name that starts like a formula
    leaver = await addCoach('d5-leaver', 'leaver@example.test')
    orphan = await addClient('d5-c4', 'Leo Orphan', leaver.userId)
  })
  afterAll(async () => h.close())

  describe('tags', () => {
    let vip: string

    it('lets any member create a tag; names are unique ignoring case', async () => {
      const made = await h.post('/v1/coach/tags', { name: ' VIP ' }, neha.token)
      expect(made.statusCode).toBe(201)
      vip = made.json<{ tag: { id: string; name: string } }>().tag.id
      expect(made.json<{ tag: { name: string } }>().tag.name).toBe('VIP')
      const again = await h.post('/v1/coach/tags', { name: 'vip' }, arjun.token)
      expect(again.statusCode).toBe(409)
      expect(h.errorCode(again)).toBe('TAG_EXISTS')
    })

    it('refuses an empty or long name and unknown fields', async () => {
      expect((await h.post('/v1/coach/tags', { name: '   ' }, neha.token)).statusCode).toBe(400)
      expect((await h.post('/v1/coach/tags', { name: 'x'.repeat(41) }, neha.token)).statusCode).toBe(400)
      expect((await h.post('/v1/coach/tags', { name: 'ok', gymId: 'x' }, neha.token)).statusCode).toBe(400)
    })

    it('puts tags on a client the coach has, and the list shows them', async () => {
      const set = await h.patch(`/v1/coach/clients/${aisha}/tags`, { tagIds: [vip] }, neha.token)
      expect(set.statusCode).toBe(200)
      const list = await h.get('/v1/coach/clients?q=aisha', neha.token)
      expect(list.json<{ clients: Array<{ tags: Array<{ name: string }> }> }>().clients[0]?.tags.map((t) => t.name)).toEqual(['VIP'])
      expect(await audits('client.tags')).toBe(1)
    })

    it("gives a coach the same 404 for another coach's client", async () => {
      const res = await h.patch(`/v1/coach/clients/${rohan}/tags`, { tagIds: [vip] }, neha.token)
      expect(res.statusCode).toBe(404)
    })

    it('refuses a tag id that is not the gym\'s', async () => {
      const res = await h.patch(`/v1/coach/clients/${aisha}/tags`, { tagIds: ['00000000-0000-4000-8000-000000000000'] }, neha.token)
      expect(res.statusCode).toBe(400)
    })

    it('replaces the set: an empty list removes every tag', async () => {
      await h.patch(`/v1/coach/clients/${aisha}/tags`, { tagIds: [] }, neha.token)
      const list = await h.get('/v1/coach/clients?q=aisha', neha.token)
      expect(list.json<{ clients: Array<{ tags: unknown[] }> }>().clients[0]?.tags).toEqual([])
      await h.patch(`/v1/coach/clients/${aisha}/tags`, { tagIds: [vip] }, neha.token)
    })

    it('lets only the head coach rename or delete a tag', async () => {
      expect((await h.patch(`/v1/coach/tags/${vip}`, { name: 'Gold' }, neha.token)).statusCode).toBe(403)
      expect((await h.del(`/v1/coach/tags/${vip}`, neha.token)).statusCode).toBe(403)
      const renamed = await h.patch(`/v1/coach/tags/${vip}`, { name: 'Gold' }, head.token)
      expect(renamed.json<{ tag: { name: string } }>().tag.name).toBe('Gold')
      const clash = await h.post('/v1/coach/tags', { name: 'Other' }, head.token)
      const other = clash.json<{ tag: { id: string } }>().tag.id
      expect((await h.patch(`/v1/coach/tags/${other}`, { name: 'gold' }, head.token)).statusCode).toBe(409)
    })

    it('deletes a tag from every client', async () => {
      expect((await h.del(`/v1/coach/tags/${vip}`, head.token)).statusCode).toBe(204)
      expect(await h.count('select count(*)::int as n from coach.client_tag_links')).toBe(0)
      expect((await h.del(`/v1/coach/tags/${vip}`, head.token)).statusCode).toBe(404)
    })
  })

  describe('export', () => {
    it('builds a CSV of the columns chosen, for what the caller can see', async () => {
      const res = await h.get('/v1/coach/clients/export?fields=name,coach,goal,status', neha.token)
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toContain('text/csv')
      expect(res.body.charCodeAt(0)).toBe(0xfeff) // the byte-order mark, so Excel reads UTF-8
      const lines = res.body.slice(1).trim().split('\r\n')
      expect(lines[0]).toBe('"Client Name","Coach","Goal","Status"')
      expect(lines).toHaveLength(3) // header + Neha's two clients, never Rohan
      expect(res.body).not.toContain('Rohan')
    })

    it('never offers a client contact or health column, and refuses an unknown column', async () => {
      // One request only: "export all" is limited to 5 a minute and a later test counts them.
      expect((await h.get('/v1/coach/clients/export?fields=name,email', head.token)).statusCode).toBe(400)
      for (const banned of ['email', 'clientEmail', 'phone', 'birthday', 'height', 'weight', 'sex', 'address', 'location'])
        expect(EXPORT_FIELDS as readonly string[]).not.toContain(banned)
    })

    it('writes the id, coach email, archive date, timezone, referred by and highest streak', () => {
      const csv = toCsv(
        [
          {
            userId: '9b1d6a52-0000-4000-8000-000000000001',
            name: 'Aisha Khan',
            goal: null,
            status: 'archived',
            startedAt: '2026-03-02T00:00:00.000Z',
            archivedAt: '2026-05-01T08:00:00.000Z',
            timeZone: 'Asia/Kolkata',
            referredBy: 'Rohan',
            coach: { displayName: 'Neha', email: 'neha@gym.in' },
            tags: [],
            compliance: { streak: { current: 2, best: 9 }, training: null, nutrition: null },
          },
        ],
        ['clientId', 'name', 'coachEmail', 'archived', 'timezone', 'referredBy', 'bestStreak'],
      )
      expect(csv.slice(1)).toBe(
        '"Client ID","Client Name","Coach Email","Archive Date","Timezone","Referred By","Highest Streak"' + '\r\n' +
          '"9b1d6a52-0000-4000-8000-000000000001","Aisha Khan","neha@gym.in","2026-05-01","Asia/Kolkata","Rohan","9"' + '\r\n',
      )
    })

    it('writes a spreadsheet formula as plain text', async () => {
      expect(csvCell('=1+1')).toBe(`"'=1+1"`)
      expect(csvCell('+91 99')).toBe(`"'+91 99"`)
      expect(csvCell('a "b"')).toBe('"a ""b"""')
      const res = await h.get('/v1/coach/clients/export?fields=name', neha.token)
      expect(res.body).toContain(`"'=HYPERLINK(""x"")"`)
    })

    it('leaves one audit row per export with the scope, the count and the columns, and no names', async () => {
      const before = await audits('client.export')
      const made = await h.get('/v1/coach/clients/export?fields=name,tags', head.token)
      expect(made.statusCode, made.body).toBe(200)
      expect(await audits('client.export')).toBe(before + 1)
      const row = await h.pglite.query<{ after: { scope: string; rowCount: number; fields: string[] } }>("select after from coach.audit_log where action = 'client.export' order by id desc limit 1")
      expect(row.rows[0]?.after).toEqual({ scope: 'all', rowCount: 4, fields: ['name', 'tags'] })
      expect(JSON.stringify(row.rows[0])).not.toContain('Aisha')
    })

    it('limits "export all" to 5 a minute', async () => {
      // four were made above (one refused); the fifth passes, the sixth is stopped
      expect((await h.get('/v1/coach/clients/export?fields=name', head.token)).statusCode).toBe(200)
      const sixth = await h.get('/v1/coach/clients/export?fields=name', head.token)
      expect(sixth.statusCode).toBe(429)
    })

    it('records an export the browser built', async () => {
      const before = await audits('client.export')
      const ok = await h.post('/v1/coach/clients/export-audit', { scope: 'selected', rowCount: 2, fields: ['name'] }, neha.token)
      expect(ok.statusCode).toBe(204)
      expect(await audits('client.export')).toBe(before + 1)
      expect((await h.post('/v1/coach/clients/export-audit', { scope: 'all', rowCount: 2, fields: ['name'] }, neha.token)).statusCode).toBe(400)
      expect((await h.post('/v1/coach/clients/export-audit', { scope: 'page', rowCount: 2, fields: ['email'] }, neha.token)).statusCode).toBe(400)
    })
  })

  describe('archive and restore', () => {
    it("lets a coach archive their own client, not another coach's", async () => {
      expect((await h.post(`/v1/coach/clients/${rohan}/archive`, {}, neha.token)).statusCode).toBe(404)
      expect((await h.post(`/v1/coach/clients/${aisha}/archive`, {}, neha.token)).statusCode).toBe(204)
      expect(await h.count("select count(*)::int as n from coach.client_links where client_user_id = $1 and status = 'active'", [aisha])).toBe(0)
      expect(await h.count("select count(*)::int as n from coach.client_links where client_user_id = $1 and end_reason = 'archived'", [aisha])).toBe(1)
      expect(await audits('client.archive')).toBe(1)
    })

    it('shows the archived client under Archived, to the same coach, and not under Active', async () => {
      const archived = await h.get('/v1/coach/clients?status=archived', neha.token)
      expect(archived.json<{ clients: Array<{ userId: string }> }>().clients.map((c) => c.userId)).toEqual([aisha])
      const active = await h.get('/v1/coach/clients', neha.token)
      expect(active.json<{ clients: Array<{ userId: string }> }>().clients.some((c) => c.userId === aisha)).toBe(false)
    })

    it('refuses to archive twice, or to restore a client who is not archived', async () => {
      const twice = await h.post(`/v1/coach/clients/${aisha}/archive`, {}, neha.token)
      expect(h.errorCode(twice)).toBe('CLIENT_ARCHIVED')
      const notArchived = await h.post(`/v1/coach/clients/${rohan}/restore`, {}, head.token)
      expect(h.errorCode(notArchived)).toBe('CLIENT_NOT_ARCHIVED')
    })

    it("does not let a coach restore into another coach's name", async () => {
      const res = await h.post(`/v1/coach/clients/${aisha}/restore`, { coachUserId: arjun.userId }, neha.token)
      expect(res.statusCode).toBe(403)
    })

    it('restores to the previous coach', async () => {
      expect((await h.post(`/v1/coach/clients/${aisha}/restore`, {}, neha.token)).statusCode).toBe(204)
      const list = await h.get('/v1/coach/clients?q=aisha', neha.token)
      expect(list.json<{ clients: Array<{ coach: { userId: string } | null }> }>().clients[0]?.coach?.userId).toBe(neha.userId)
      expect(await audits('client.restore')).toBe(1)
    })

    it('asks for a coach when the previous coach has left, and lets the head coach pick one', async () => {
      await h.post(`/v1/coach/clients/${orphan}/archive`, {}, head.token)
      await h.pglite.query("update coach.gym_members set status = 'deactivated', deactivated_at = now() where user_id = $1", [leaver.userId])
      const none = await h.post(`/v1/coach/clients/${orphan}/restore`, {}, head.token)
      expect(h.errorCode(none)).toBe('COACH_REQUIRED')
      const bad = await h.post(`/v1/coach/clients/${orphan}/restore`, { coachUserId: leaver.userId }, head.token)
      expect(h.errorCode(bad)).toBe('INVALID_COACH')
      const ok = await h.post(`/v1/coach/clients/${orphan}/restore`, { coachUserId: neha.userId }, head.token)
      expect(ok.statusCode).toBe(204)
      expect(await h.count("select count(*)::int as n from coach.client_links where client_user_id = $1 and status = 'active' and coach_user_id = $2", [orphan, neha.userId])).toBe(1)
    })
  })

  describe('client detail', () => {
    it('returns the client with the services, for the coach who has them', async () => {
      const res = await h.get(`/v1/coach/clients/${aisha}`, neha.token)
      expect(res.statusCode).toBe(200)
      const body = res.json<{ client: { userId: string; name: string; goal: string; status: string }; services: { training: boolean; autonomy: boolean } }>()
      expect(body.client).toMatchObject({ userId: aisha, name: 'Aisha Khan', goal: 'Fat loss', status: 'active' })
      expect(body.services).toMatchObject({ training: true, autonomy: false })
    })

    it('gives the same 404 for another coach, another id, and a bad id', async () => {
      expect((await h.get(`/v1/coach/clients/${aisha}`, arjun.token)).statusCode).toBe(404)
      expect((await h.get('/v1/coach/clients/00000000-0000-4000-8000-000000000000', head.token)).statusCode).toBe(404)
      expect((await h.get('/v1/coach/clients/nope', head.token)).statusCode).toBe(404)
    })

    it('lets the head coach read any client, and does not call the fixed paths ids', async () => {
      expect((await h.get(`/v1/coach/clients/${rohan}`, head.token)).statusCode).toBe(200)
      expect((await h.get('/v1/coach/clients/counts', head.token)).statusCode).toBe(200)
    })

    it('never returns contact details', async () => {
      const res = await h.get(`/v1/coach/clients/${aisha}`, head.token)
      expect(res.body).not.toContain('d5-c1@example.test')
    })
  })

  describe('private notes', () => {
    let first: string
    let second: string

    it('adds notes, newest first, and shows who wrote them', async () => {
      const a = await h.post(`/v1/coach/clients/${aisha}/notes`, { body: '  Knee is sore on squats  ' }, neha.token)
      expect(a.statusCode).toBe(201)
      first = a.json<{ note: { id: string } }>().note.id
      expect(a.json<{ note: { body: string; mine: boolean } }>().note).toMatchObject({ body: 'Knee is sore on squats', mine: true })
      const b = await h.post(`/v1/coach/clients/${aisha}/notes`, { body: 'Prefers morning sessions' }, head.token)
      second = b.json<{ note: { id: string } }>().note.id
      const list = await h.get(`/v1/coach/clients/${aisha}/notes`, neha.token)
      const notes = list.json<{ total: number; notes: Array<{ id: string; mine: boolean }> }>()
      expect(notes.total).toBe(2)
      expect(notes.notes.map((n) => n.id)).toEqual([second, first])
      expect(notes.notes.map((n) => n.mine)).toEqual([false, true])
    })

    it('puts a pinned note first, and anyone who can read the client can pin', async () => {
      const pin = await h.patch(`/v1/coach/clients/${aisha}/notes/${first}`, { pinned: true }, head.token)
      expect(pin.statusCode).toBe(200)
      const list = await h.get(`/v1/coach/clients/${aisha}/notes`, neha.token)
      expect(list.json<{ notes: Array<{ id: string; pinned: boolean }> }>().notes.map((n) => [n.id, n.pinned])).toEqual([[first, true], [second, false]])
    })

    it('lets only the author edit the text, and marks it edited', async () => {
      expect((await h.patch(`/v1/coach/clients/${aisha}/notes/${first}`, { body: 'changed' }, head.token)).statusCode).toBe(403)
      const ok = await h.patch(`/v1/coach/clients/${aisha}/notes/${first}`, { body: 'Knee better now' }, neha.token)
      expect(ok.json<{ note: { body: string; editedAt: string | null } }>().note.editedAt).not.toBeNull()
    })

    it('keeps notes inside the coach who has the client, and the head coach', async () => {
      expect((await h.get(`/v1/coach/clients/${aisha}/notes`, arjun.token)).statusCode).toBe(404)
      expect((await h.post(`/v1/coach/clients/${aisha}/notes`, { body: 'x' }, arjun.token)).statusCode).toBe(404)
    })

    it('refuses an empty note, a long note and unknown fields', async () => {
      expect((await h.post(`/v1/coach/clients/${aisha}/notes`, { body: '  ' }, neha.token)).statusCode).toBe(400)
      expect((await h.post(`/v1/coach/clients/${aisha}/notes`, { body: 'x'.repeat(2001) }, neha.token)).statusCode).toBe(400)
      expect((await h.post(`/v1/coach/clients/${aisha}/notes`, { body: 'x', authorUserId: arjun.userId }, neha.token)).statusCode).toBe(400)
    })

    it('lets the author or the head coach delete, nobody else', async () => {
      const third = (await h.post(`/v1/coach/clients/${aisha}/notes`, { body: 'Third' }, neha.token)).json<{ note: { id: string } }>().note.id
      const other = await addCoach('d5-priya', 'priya@example.test')
      expect((await h.del(`/v1/coach/clients/${aisha}/notes/${third}`, other.token)).statusCode).toBe(404)
      expect((await h.del(`/v1/coach/clients/${aisha}/notes/${third}`, neha.token)).statusCode).toBe(204)
      expect((await h.del(`/v1/coach/clients/${aisha}/notes/${second}`, neha.token)).statusCode).toBe(403)
      expect((await h.del(`/v1/coach/clients/${aisha}/notes/${second}`, head.token)).statusCode).toBe(204)
    })

    it('does not add notes to an archived client, but still shows the ones there', async () => {
      await h.post(`/v1/coach/clients/${aisha}/archive`, {}, neha.token)
      const add = await h.post(`/v1/coach/clients/${aisha}/notes`, { body: 'late' }, neha.token)
      expect(h.errorCode(add)).toBe('CLIENT_ARCHIVED')
      const list = await h.get(`/v1/coach/clients/${aisha}/notes`, neha.token)
      expect(list.statusCode).toBe(200)
      expect(list.json<{ total: number }>().total).toBe(1)
      await h.post(`/v1/coach/clients/${aisha}/restore`, {}, neha.token)
    })

    it('keeps the note text out of the audit log', async () => {
      const rows = await h.pglite.query<{ after: unknown }>("select after from coach.audit_log where action like 'client.note.%'")
      expect(rows.rows.length).toBeGreaterThan(0)
      expect(JSON.stringify(rows.rows)).not.toContain('Knee')
    })

    it('is private to the gym: a coach of another gym cannot reach the client', async () => {
      const other = await h.seedHeadCoach('d5-other', 'other@example.test', 'Other Gym')
      expect((await h.get(`/v1/coach/clients/${aisha}/notes`, other.token)).statusCode).toBe(404)
      expect((await h.get(`/v1/coach/clients/${aisha}`, other.token)).statusCode).toBe(404)
    })
  })
})
