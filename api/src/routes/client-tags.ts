import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Role } from '../accounts.ts'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// Tags (task D05.1, CW-ADR-034). Tags belong to the gym. Any member creates a tag and puts it on, or takes
// it off, a client they can see; only the head coach renames or deletes one. Reading the list is in clients.ts.

const uuid = z.uuid()
const nameSchema = z.string().trim().min(1).max(40)
const createSchema = z.strictObject({ name: nameSchema })
const renameSchema = z.strictObject({ name: nameSchema })
const setSchema = z.strictObject({ tagIds: z.array(uuid).max(30) })

const isDuplicate = (e: unknown) => typeof e === 'object' && e !== null && 'code' in e && (e as { code?: string }).code === '23505'

export function registerClientTagRoutes(app: FastifyInstance, deps: Deps) {
  const head: { config: { access: 'member'; roles: Role[] } } = { config: { access: 'member', roles: ['head_coach'] } }

  app.post('/v1/coach/tags', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const body = createSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const tag = await deps.db
      .run(async (tx) => {
        const r = await tx.query<{ id: string; name: string }>('insert into coach.client_tags (gym_id, name) values ($1, $2) returning id, name', [membership.gymId, body.data.name])
        return r.rows[0]
      }, membership.gymId, account.id)
      .catch((e: unknown) => {
        if (isDuplicate(e)) throw new ApiError('TAG_EXISTS')
        throw e
      })
    void reply.status(201)
    return { tag: { id: tag?.id, name: tag?.name, clientCount: 0 } }
  })

  app.patch<{ Params: { id: string } }>('/v1/coach/tags/:id', head, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = uuid.safeParse(request.params.id)
    const body = renameSchema.safeParse(request.body)
    if (!id.success) throw new ApiError('NOT_FOUND')
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const tag = await deps.db
      .run(async (tx) => (await tx.query<{ id: string; name: string }>('update coach.client_tags set name = $2 where id = $1 returning id, name', [id.data, body.data.name])).rows[0], membership.gymId, account.id)
      .catch((e: unknown) => {
        if (isDuplicate(e)) throw new ApiError('TAG_EXISTS')
        throw e
      })
    if (!tag) throw new ApiError('NOT_FOUND')
    return { tag }
  })

  app.delete<{ Params: { id: string } }>('/v1/coach/tags/:id', head, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const gone = await deps.db.run(async (tx) => (await tx.query('delete from coach.client_tags where id = $1 returning id', [id.data])).rows.length, membership.gymId, account.id)
    if (gone === 0) throw new ApiError('NOT_FOUND')
    return reply.status(204).send()
  })

  // Replaces a client's tags with the list sent. Tags that are not the gym's are refused (row level security
  // hides them, so they count as missing).
  app.patch<{ Params: { id: string } }>('/v1/coach/clients/:id/tags', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = uuid.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = setSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const wanted = [...new Set(body.data.tagIds)]
    return deps.db.run(async (tx) => {
      await accessibleClient(tx, id.data, onlyMine)
      const found = await tx.query<{ id: string; name: string }>('select id, name from coach.client_tags where id = any($1::uuid[]) order by lower(name)', [wanted])
      if (found.rows.length !== wanted.length) throw new ApiError('VALIDATION_FAILED')
      await tx.query('delete from coach.client_tag_links where client_user_id = $1 and not (tag_id = any($2::uuid[]))', [id.data, wanted])
      await tx.query(
        'insert into coach.client_tag_links (gym_id, client_user_id, tag_id) select $1, $2, t from unnest($3::uuid[]) t on conflict do nothing',
        [membership.gymId, id.data, wanted],
      )
      await audit(tx, membership.gymId, account.id, 'client.tags', id.data, { count: wanted.length })
      return { tags: found.rows }
    }, membership.gymId, account.id)
  })
}
