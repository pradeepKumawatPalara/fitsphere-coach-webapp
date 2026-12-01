import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// Private coach notes about a client, with pin (task D05.2, CW-ADR-035). The assigned coach and the head coach
// read them; the client never does. The author edits their own note; the author or the head coach deletes one;
// anyone who can read the client can pin or unpin. The audit row says a note was added, edited, pinned or
// removed, and never holds the text.

const uuid = z.uuid()
const body = z.string().trim().min(1).max(2000)
const createSchema = z.strictObject({ body, pinned: z.boolean().optional() })
const patchSchema = z.strictObject({ body: body.optional(), pinned: z.boolean().optional() }).refine((v) => v.body !== undefined || v.pinned !== undefined)
const listSchema = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).default(0) })

type Row = { id: string; body: string; pinned: boolean; created_at: Date; edited_at: Date | null; author_user_id: string | null; author_name: string | null }

const SELECT = `select n.id, n.body, n.pinned, n.created_at, n.edited_at, n.author_user_id, t.display_name as author_name
                  from coach.client_notes n left join coach.team_members() t on t.user_id = n.author_user_id`

const view = (r: Row, me: string) => ({
  id: r.id,
  body: r.body,
  pinned: r.pinned,
  createdAt: new Date(r.created_at).toISOString(),
  editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
  // null when the author has left the team
  author: r.author_user_id ? { userId: r.author_user_id, name: r.author_name } : null,
  mine: r.author_user_id === me,
})

export function registerClientNoteRoutes(app: FastifyInstance, deps: Deps) {
  const ctx = (request: { account?: { id: string } | undefined; membership?: { gymId: string; role: string } | undefined }) => {
    if (!request.account || !request.membership) throw new Error('context missing')
    return { account: request.account, membership: request.membership }
  }

  app.get<{ Params: { id: string } }>('/v1/coach/clients/:id/notes', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const query = listSchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    return deps.db.run(async (tx) => {
      await accessibleClient(tx, id.data, onlyMine)
      const total = (await tx.query<{ n: number }>('select count(*)::int as n from coach.client_notes where client_user_id = $1', [id.data])).rows[0]?.n ?? 0
      const rows = await tx.query<Row>(`${SELECT} where n.client_user_id = $1 order by n.pinned desc, n.created_at desc, n.id limit $2 offset $3`, [id.data, query.data.limit, query.data.offset])
      return { total, notes: rows.rows.map((r) => view(r, account.id)) }
    }, membership.gymId, account.id)
  })

  app.post<{ Params: { id: string } }>('/v1/coach/clients/:id/notes', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const parsed = createSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const note = await deps.db.run(async (tx) => {
      const client = await accessibleClient(tx, id.data, onlyMine)
      if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
      const made = await tx.query<{ id: string }>(
        'insert into coach.client_notes (gym_id, client_user_id, author_user_id, body, pinned) values ($1, $2, $3, $4, $5) returning id',
        [membership.gymId, id.data, account.id, parsed.data.body, parsed.data.pinned ?? false],
      )
      const row = (await tx.query<Row>(`${SELECT} where n.id = $1`, [made.rows[0]?.id])).rows[0]
      await audit(tx, membership.gymId, account.id, 'client.note.add', id.data, {})
      return row
    }, membership.gymId, account.id)
    if (!note) throw new Error('note missing')
    void reply.status(201)
    return { note: view(note, account.id) }
  })

  app.patch<{ Params: { id: string; noteId: string } }>('/v1/coach/clients/:id/notes/:noteId', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    const noteId = uuid.safeParse(request.params.noteId)
    if (!id.success || !noteId.success) throw new ApiError('NOT_FOUND')
    const parsed = patchSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const note = await deps.db.run(async (tx) => {
      const client = await accessibleClient(tx, id.data, onlyMine)
      const current = (await tx.query<{ author_user_id: string | null }>('select author_user_id from coach.client_notes where id = $1 and client_user_id = $2 for update', [noteId.data, id.data])).rows[0]
      if (!current) throw new ApiError('NOT_FOUND')
      if (client.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
      const { body: text, pinned } = parsed.data
      if (text !== undefined && current.author_user_id !== account.id) throw new ApiError('FORBIDDEN')
      await tx.query(
        'update coach.client_notes set body = coalesce($2, body), pinned = coalesce($3, pinned), edited_at = case when $2::text is null then edited_at else now() end where id = $1',
        [noteId.data, text ?? null, pinned ?? null],
      )
      await audit(tx, membership.gymId, account.id, text !== undefined ? 'client.note.edit' : 'client.note.pin', id.data, {})
      return (await tx.query<Row>(`${SELECT} where n.id = $1`, [noteId.data])).rows[0]
    }, membership.gymId, account.id)
    if (!note) throw new ApiError('NOT_FOUND')
    return { note: view(note, account.id) }
  })

  app.delete<{ Params: { id: string; noteId: string } }>('/v1/coach/clients/:id/notes/:noteId', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = ctx(request)
    const id = uuid.safeParse(request.params.id)
    const noteId = uuid.safeParse(request.params.noteId)
    if (!id.success || !noteId.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    await deps.db.run(async (tx) => {
      await accessibleClient(tx, id.data, onlyMine)
      const current = (await tx.query<{ author_user_id: string | null }>('select author_user_id from coach.client_notes where id = $1 and client_user_id = $2 for update', [noteId.data, id.data])).rows[0]
      if (!current) throw new ApiError('NOT_FOUND')
      if (current.author_user_id !== account.id && membership.role !== 'head_coach') throw new ApiError('FORBIDDEN')
      await tx.query('delete from coach.client_notes where id = $1', [noteId.data])
      await audit(tx, membership.gymId, account.id, 'client.note.remove', id.data, {})
    }, membership.gymId, account.id)
    return reply.status(204).send()
  })
}
