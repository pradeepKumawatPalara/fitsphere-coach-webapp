import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { INVITE_COLUMNS, acceptLink, assertInvitable, inviteView, type InviteRow } from '../coach-invites.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { INVITE_TTL_DAYS, isUniqueViolation, newToken } from '../invites.ts'
import { DEFAULT_ALERTS } from './team.ts'

// The FitSphere admin's Gyms page (CW-ADR-052). The admin onboards gyms, invites each gym's one head
// coach and any coach, changes the head coach, and removes a coach who has no clients. The admin
// sees every gym, but only counts of clients: never a client's name, plan or log.
//
// Reading across gyms goes through coach.admin_gyms(), which checks the admin grant again. Every write
// runs scoped to one gym (row level security), set only after the access check has passed.
// Admin invitations are never emailed: the response carries the link and the admin shares it by hand
// (CLAUDE.md rule 10). There is no daily invitation limit for the admin; the per-minute limits stay.

const write = { config: { access: 'admin' as const, rateLimit: { max: 60, timeWindow: '1 minute' } } }
const read = { config: { access: 'admin' as const } }

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v)
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v)

// A phone number: digits with optional +, spaces, brackets or dashes; 10 to 13 digits.
const phone = z
  .string()
  .trim()
  .max(20)
  .regex(/^\+?[0-9 ()-]+$/)
  .refine((v) => {
    const digits = v.replace(/\D/g, '').length
    return digits >= 10 && digits <= 13
  })

const gymFields = {
  name: z.string().trim().min(1).max(80),
  phone,
  email: z.preprocess(blankToUndefined, z.email().max(254).optional()),
  addressLine: z.preprocess(blankToUndefined, z.string().trim().min(1).max(160).optional()),
  area: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(1).max(60),
  pinCode: z.string().trim().regex(/^[1-9][0-9]{5}$/),
  gstin: z.preprocess(blankToUndefined, z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z0-9]{13}$/).optional()),
  timezone: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
}

const personFields = {
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  email: z.email().max(254),
  phone: z.preprocess(blankToUndefined, phone.optional()),
}

const onboardSchema = z.strictObject({
  requestKey: z.uuid(),
  gym: z.strictObject(gymFields),
  headCoach: z.strictObject(personFields).optional(),
})

const updateSchema = z
  .strictObject({
    name: gymFields.name.optional(),
    phone: phone.optional(),
    email: z.preprocess(blankToNull, z.email().max(254).nullable().optional()),
    addressLine: z.preprocess(blankToNull, z.string().trim().min(1).max(160).nullable().optional()),
    area: gymFields.area.optional(),
    city: gymFields.city.optional(),
    state: gymFields.state.optional(),
    pinCode: gymFields.pinCode.optional(),
    gstin: z.preprocess(blankToNull, z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z0-9]{13}$/).nullable().optional()),
  })
  .refine((v) => Object.keys(v).length > 0)

const inviteSchema = z.strictObject({ role: z.enum(['head_coach', 'coach']), ...personFields })

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['all', 'active', 'pending', 'expired', 'none']).default('all'),
  since: z.enum(['any', '7', '30']).default('any'),
  sort: z.enum(['new', 'name', 'clients']).default('new'),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
})

const gymParams = z.strictObject({ gymId: z.uuid() })
const inviteParams = z.strictObject({ gymId: z.uuid(), id: z.uuid() })
const memberParams = z.strictObject({ gymId: z.uuid(), userId: z.uuid() })
const promoteSchema = z.strictObject({ userId: z.uuid() })

type GymRow = {
  gym_id: string
  name: string
  created_at: Date
  timezone: string
  phone: string | null
  email: string | null
  address_line: string | null
  area: string | null
  city: string | null
  state: string | null
  pin_code: string | null
  gstin: string | null
  head_user_id: string | null
  head_name: string | null
  head_email: string | null
  head_phone: string | null
  head_since: Date | null
  head_clients: number | null
  invite_id: string | null
  invite_name: string | null
  invite_email: string | null
  invite_sent_at: Date | null
  invite_expires_at: Date | null
  coaches: number
  clients: number
  open_invites: number
  status: 'active' | 'pending' | 'expired' | 'none'
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)

function gymSummary(r: GymRow) {
  return {
    id: r.gym_id,
    name: r.name,
    createdAt: new Date(r.created_at).toISOString(),
    status: r.status,
    area: r.area,
    city: r.city,
    coaches: r.coaches,
    clients: r.clients,
    openInvites: r.open_invites,
    headCoach: r.head_user_id ? { userId: r.head_user_id, name: r.head_name, email: r.head_email } : null,
    invite: r.invite_id
      ? { id: r.invite_id, name: r.invite_name, email: r.invite_email, sentAt: iso(r.invite_sent_at), expiresAt: iso(r.invite_expires_at) }
      : null,
  }
}

function gymDetail(r: GymRow) {
  const summary = gymSummary(r)
  return {
    ...summary,
    timezone: r.timezone,
    phone: r.phone,
    email: r.email,
    addressLine: r.address_line,
    state: r.state,
    pinCode: r.pin_code,
    gstin: r.gstin,
    headCoach: summary.headCoach
      ? { ...summary.headCoach, phone: r.head_phone, since: iso(r.head_since), clients: r.head_clients ?? 0 }
      : null,
  }
}

async function audit(q: Queryable, gymId: string, actorId: string, action: string, entity: string, entityId: string, after?: object) {
  await q.query(
    'insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, $3, $4, $5, $6::jsonb)',
    [gymId, actorId, action, entity, entityId, after ? JSON.stringify(after) : null],
  )
}

/** The gym set for this transaction exists (row level security shows only that one). */
async function gymName(q: Queryable, gymId: string): Promise<string> {
  const row = (await q.query<{ name: string }>('select name from coach.gyms where id = $1', [gymId])).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  return row.name
}

const escapeLike = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

export function registerAdminGymRoutes(app: FastifyInstance, deps: Deps) {
  const actorOf = (request: { account?: { id: string } }) => {
    const id = request.account?.id
    if (!id) throw new Error('account missing')
    return id
  }

  /** Creates a head coach or coach invitation in the gym set for the transaction; returns the row and the link token. */
  async function createInvite(
    q: Queryable,
    gymId: string,
    actor: string,
    input: { role: 'head_coach' | 'coach'; firstName: string; lastName: string; email: string; phone?: string | undefined },
  ) {
    const email = input.email.toLowerCase()
    await assertInvitable(q, gymId, email)
    // Invitations that ran out of time no longer block a new one.
    await q.query(
      "update coach.invitations set status = 'expired' where kind = 'coach' and status = 'pending' and expires_at <= now() and (email = $1 or role = 'head_coach')",
      [email],
    )
    if (input.role === 'head_coach') {
      const pending = await q.query("select 1 from coach.invitations where kind = 'coach' and role = 'head_coach' and status = 'pending'")
      if (pending.rows[0]) throw new ApiError('HEAD_COACH_ALREADY_INVITED')
    }
    const { token, hash } = newToken()
    let row: InviteRow | undefined
    try {
      row = (
        await q.query<InviteRow>(
          `insert into coach.invitations (gym_id, kind, email, invited_name, invited_phone, role, invited_by_user_id, token_hash, expires_at)
           values ($1, 'coach', $2, $3, $4, $5, $6, $7, now() + make_interval(days => $8))
           returning ${INVITE_COLUMNS}`,
          [gymId, email, `${input.firstName} ${input.lastName}`, input.role === 'head_coach' ? (input.phone ?? null) : null, input.role, actor, hash, INVITE_TTL_DAYS],
        )
      ).rows[0]
    } catch (error) {
      // The head coach check ran above, so a clash here is the same email already invited to this gym.
      if (isUniqueViolation(error)) throw new ApiError('ALREADY_INVITED')
      throw error
    }
    if (!row) throw new Error('invitation not created')
    await q.query('insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id) values ($1, $2, $3)', [gymId, row.id, actor])
    await audit(q, gymId, actor, 'admin.invitation.create', 'invitation', row.id, { role: input.role })
    return { row, token }
  }

  // Every gym, filtered, sorted and paged, with the numbers for the four tiles.
  app.get('/v1/coach/admin/gyms', read, async (request, reply) => {
    const actor = actorOf(request)
    const query = listSchema.safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const { q, status, since, sort, limit, offset } = query.data
    const like = q ? escapeLike(q) : null
    const days = since === 'any' ? null : Number(since)
    const where = `($2::text is null or g.name ilike $2 escape '\\' or g.head_name ilike $2 escape '\\' or g.head_email ilike $2 escape '\\'
        or g.invite_name ilike $2 escape '\\' or g.invite_email ilike $2 escape '\\' or g.city ilike $2 escape '\\')
      and ($3 = 'all' or g.status = $3)
      and ($4::int is null or g.created_at > now() - make_interval(days => $4::int))`
    const order = sort === 'name' ? 'lower(g.name), g.gym_id' : sort === 'clients' ? 'g.clients desc, lower(g.name), g.gym_id' : 'g.created_at desc, g.gym_id'

    const result = await deps.db.run(async (tx) => {
      const rows = await tx.query<GymRow>(`select * from coach.admin_gyms($1) g where ${where} order by ${order} limit $5 offset $6`, [actor, like, status, days, limit, offset])
      const total = await tx.query<{ n: number }>(`select count(*)::int as n from coach.admin_gyms($1) g where ${where}`, [actor, like, status, days])
      const tally = await tx.query<{ total: number; active: number; pending: number; expired: number; none: number; coaches: number; clients: number; recent: number }>(
        `select count(*)::int as total,
                (count(*) filter (where status = 'active'))::int as active,
                (count(*) filter (where status = 'pending'))::int as pending,
                (count(*) filter (where status = 'expired'))::int as expired,
                (count(*) filter (where status = 'none'))::int as none,
                coalesce(sum(coaches), 0)::int as coaches,
                coalesce(sum(clients), 0)::int as clients,
                (count(*) filter (where created_at > now() - interval '30 days'))::int as recent
           from coach.admin_gyms($1)`,
        [actor],
      )
      return { rows: rows.rows, total: total.rows[0]?.n ?? 0, tally: tally.rows[0] }
    })
    void reply.header('cache-control', 'private, no-store')
    const t = result.tally ?? { total: 0, active: 0, pending: 0, expired: 0, none: 0, coaches: 0, clients: 0, recent: 0 }
    return {
      gyms: result.rows.map(gymSummary),
      total: result.total,
      counts: { all: t.total, active: t.active, pending: t.pending, expired: t.expired, none: t.none, coaches: t.coaches, clients: t.clients, onboardedLast30Days: t.recent },
    }
  })

  // Whether another gym already has this name (a warning only: duplicate names are allowed).
  app.get('/v1/coach/admin/gyms/name-check', read, async (request) => {
    const actor = actorOf(request)
    const query = z.object({ name: z.string().trim().min(1).max(80), exceptId: z.uuid().optional() }).safeParse(request.query)
    if (!query.success) throw new ApiError('VALIDATION_FAILED')
    const found = await deps.db.run((tx) =>
      tx.query('select 1 from coach.admin_gyms($1) g where lower(g.name) = lower($2) and ($3::uuid is null or g.gym_id <> $3::uuid) limit 1', [
        actor,
        query.data.name,
        query.data.exceptId ?? null,
      ]),
    )
    return { taken: found.rows.length > 0 }
  })

  // One gym: its details, the head coach (with their mobile, if given), its coaches with how many
  // clients each has, and the open invitations.
  app.get('/v1/coach/admin/gyms/:gymId', read, async (request, reply) => {
    const actor = actorOf(request)
    const params = gymParams.safeParse(request.params)
    if (!params.success) throw new ApiError('NOT_FOUND')
    const gymId = params.data.gymId
    const row = (await deps.db.run((tx) => tx.query<GymRow>('select * from coach.admin_gyms($1) where gym_id = $2', [actor, gymId]))).rows[0]
    if (!row) throw new ApiError('NOT_FOUND')
    const inside = await deps.db.run(async (tx) => {
      const people = await tx.query<{ user_id: string; role: string; display_name: string | null; email: string }>(
        "select user_id, role, display_name, email from coach.team_members() where status = 'active'",
      )
      const counts = await tx.query<{ coach_user_id: string; n: number }>(
        "select coach_user_id, count(*)::int as n from coach.client_links where status = 'active' group by coach_user_id",
      )
      const invites = await tx.query<InviteRow>(
        `select ${INVITE_COLUMNS} from coach.invitations where kind = 'coach' and status in ('pending', 'expired') order by sent_at desc`,
      )
      return { people: people.rows, counts: new Map(counts.rows.map((c) => [c.coach_user_id, c.n])), invites: invites.rows }
    }, gymId)
    void reply.header('cache-control', 'private, no-store')
    return {
      gym: gymDetail(row),
      coaches: inside.people
        .map((p) => ({ userId: p.user_id, name: p.display_name, email: p.email, role: p.role, clients: inside.counts.get(p.user_id) ?? 0 }))
        .sort((a, b) => (a.role === b.role ? 0 : a.role === 'head_coach' ? -1 : 1)),
      invitations: inside.invites.map(inviteView),
    }
  })

  // Onboard a gym, and optionally invite its head coach in the same transaction. A retried request
  // with the same requestKey returns the gym it already made instead of making a second one.
  app.post('/v1/coach/admin/gyms', write, async (request, reply) => {
    const actor = actorOf(request)
    const parsed = onboardSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const { requestKey, gym, headCoach } = parsed.data

    const replay = async () => {
      const found = (await deps.db.run((tx) => tx.query<{ id: string; name: string }>('select id, name from coach.admin_gym_by_request_key($1, $2)', [actor, requestKey]))).rows[0]
      return found ? reply.status(200).send({ gym: found, replayed: true }) : null
    }
    const earlier = await replay()
    if (earlier) return earlier

    const gymId = randomUUID()
    let created: { invite: { row: InviteRow; token: string } | null }
    try {
      created = await deps.db.run(
        async (tx) => {
          await tx.query(
            `insert into coach.gyms (id, name, timezone, phone, email, address_line, area, city, state, pin_code, gstin, created_by_user_id, request_key)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [gymId, gym.name, gym.timezone, gym.phone, gym.email?.toLowerCase() ?? null, gym.addressLine ?? null, gym.area, gym.city, gym.state, gym.pinCode, gym.gstin ?? null, actor, requestKey],
          )
          await tx.query('insert into coach.gym_settings (gym_id) values ($1)', [gymId])
          for (const [rule, threshold] of DEFAULT_ALERTS) {
            await tx.query('insert into coach.alert_settings (gym_id, rule, threshold) values ($1, $2, $3)', [gymId, rule, threshold])
          }
          await audit(tx, gymId, actor, 'admin.gym.create', 'gym', gymId)
          const invite = headCoach ? await createInvite(tx, gymId, actor, { role: 'head_coach', ...headCoach }) : null
          return { invite }
        },
        gymId,
        actor,
      )
    } catch (error) {
      // Two identical requests at the same moment: the second hits the unique request_key.
      if (isUniqueViolation(error)) {
        const again = await replay()
        if (again) return again
      }
      throw error
    }

    return reply.status(201).send({
      gym: { id: gymId, name: gym.name },
      ...(created.invite ? { invitation: inviteView(created.invite.row), delivery: 'link', inviteLink: acceptLink(deps, created.invite.token) } : {}),
    })
  })

  // Edit a gym's details. The audit row lists which fields changed, not their values.
  app.patch('/v1/coach/admin/gyms/:gymId', write, async (request) => {
    const actor = actorOf(request)
    const params = gymParams.safeParse(request.params)
    if (!params.success) throw new ApiError('NOT_FOUND')
    const parsed = updateSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const columns: Record<string, string> = {
      name: 'name', phone: 'phone', email: 'email', addressLine: 'address_line', area: 'area', city: 'city', state: 'state', pinCode: 'pin_code', gstin: 'gstin',
    }
    const entries = Object.entries(parsed.data).filter(([, v]) => v !== undefined)
    const sets = entries.map(([k], i) => `${columns[k]} = $${i + 2}`)
    const values = entries.map(([k, v]) => (k === 'email' && typeof v === 'string' ? v.toLowerCase() : v))
    const gymId = params.data.gymId
    await deps.db.run(
      async (tx) => {
        const updated = await tx.query(`update coach.gyms set ${sets.join(', ')} where id = $1 returning id`, [gymId, ...values])
        if (updated.rows.length === 0) throw new ApiError('NOT_FOUND')
        await audit(tx, gymId, actor, 'admin.gym.update', 'gym', gymId, { fields: entries.map(([k]) => k) })
      },
      gymId,
      actor,
    )
    return { ok: true }
  })

  // Invite a head coach (one pending per gym; replaces the current head coach when accepted) or a coach.
  app.post('/v1/coach/admin/gyms/:gymId/invitations', write, async (request, reply) => {
    const actor = actorOf(request)
    const params = gymParams.safeParse(request.params)
    if (!params.success) throw new ApiError('NOT_FOUND')
    const parsed = inviteSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const gymId = params.data.gymId
    const made = await deps.db.run(
      async (tx) => {
        await gymName(tx, gymId)
        return createInvite(tx, gymId, actor, parsed.data)
      },
      gymId,
      actor,
    )
    return reply.status(201).send({ invitation: inviteView(made.row), delivery: 'link', inviteLink: acceptLink(deps, made.token) })
  })

  // A new link and 7 more days; the old link stops working.
  app.post('/v1/coach/admin/gyms/:gymId/invitations/:id/resend', write, async (request) => {
    const actor = actorOf(request)
    const params = inviteParams.safeParse(request.params)
    if (!params.success) throw new ApiError('NOT_FOUND')
    const { gymId, id } = params.data
    const { token, hash } = newToken()
    const row = await deps.db.run(
      async (tx) => {
        const found = (await tx.query<InviteRow>(`select ${INVITE_COLUMNS} from coach.invitations where id = $1 and kind = 'coach'`, [id])).rows[0]
        if (!found) throw new ApiError('NOT_FOUND')
        if (found.status === 'accepted' || found.status === 'cancelled') throw new ApiError('INVITE_INVALID')
        await assertInvitable(tx, gymId, found.email)
        let updated: InviteRow | undefined
        try {
          updated = (
            await tx.query<InviteRow>(
              `update coach.invitations set token_hash = $2, status = 'pending', sent_at = now(),
                 expires_at = now() + make_interval(days => $3), resend_count = resend_count + 1
               where id = $1 returning ${INVITE_COLUMNS}`,
              [id, hash, INVITE_TTL_DAYS],
            )
          ).rows[0]
        } catch (error) {
          if (isUniqueViolation(error)) throw new ApiError(found.role === 'head_coach' ? 'HEAD_COACH_ALREADY_INVITED' : 'ALREADY_INVITED')
          throw error
        }
        if (!updated) throw new Error('invitation not updated')
        await tx.query('insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id) values ($1, $2, $3)', [gymId, id, actor])
        await audit(tx, gymId, actor, 'admin.invitation.resend', 'invitation', id)
        return updated
      },
      gymId,
      actor,
    )
    return { invitation: inviteView(row), delivery: 'link', inviteLink: acceptLink(deps, token) }
  })

  app.post('/v1/coach/admin/gyms/:gymId/invitations/:id/cancel', write, async (request) => {
    const actor = actorOf(request)
    const params = inviteParams.safeParse(request.params)
    if (!params.success) throw new ApiError('NOT_FOUND')
    const { gymId, id } = params.data
    await deps.db.run(
      async (tx) => {
        const result = await tx.query(
          "update coach.invitations set status = 'cancelled', cancelled_at = now() where id = $1 and kind = 'coach' and status in ('pending', 'expired') returning id",
          [id],
        )
        if (result.rows.length === 0) throw new ApiError('INVITE_INVALID')
        await audit(tx, gymId, actor, 'admin.invitation.cancel', 'invitation', id)
      },
      gymId,
      actor,
    )
    return { ok: true }
  })

  // Make one of the gym's coaches its head coach. The current head coach, if any, becomes a coach and keeps their clients.
  app.post('/v1/coach/admin/gyms/:gymId/head-coach', write, async (request) => {
    const actor = actorOf(request)
    const params = gymParams.safeParse(request.params)
    const body = promoteSchema.safeParse(request.body)
    if (!params.success) throw new ApiError('NOT_FOUND')
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const { gymId } = params.data
    await deps.db.run(
      async (tx) => {
        const target = (await tx.query<{ role: string }>("select role from coach.gym_members where user_id = $1 and status = 'active'", [body.data.userId])).rows[0]
        if (!target || target.role !== 'coach') throw new ApiError('INVALID_COACH')
        // The old head goes first: a gym may have only one head coach at any moment.
        const old = await tx.query<{ user_id: string }>(
          "update coach.gym_members set role = 'coach' where role = 'head_coach' and status <> 'deactivated' returning user_id",
        )
        try {
          await tx.query("update coach.gym_members set role = 'head_coach' where user_id = $1", [body.data.userId])
        } catch (error) {
          if (isUniqueViolation(error)) throw new ApiError('HEAD_COACH_TAKEN')
          throw error
        }
        await audit(tx, gymId, actor, 'admin.head_coach.promote', 'coach', body.data.userId, { from: old.rows[0]?.user_id ?? null })
      },
      gymId,
      actor,
    )
    return { ok: true }
  })

  // Remove a coach from the gym, which frees them to join another. Only a coach with no active clients.
  app.post('/v1/coach/admin/gyms/:gymId/coaches/:userId/remove', write, async (request) => {
    const actor = actorOf(request)
    const params = memberParams.safeParse(request.params)
    if (!params.success) throw new ApiError('NOT_FOUND')
    const { gymId, userId } = params.data
    await deps.db.run(
      async (tx) => {
        const member = (await tx.query<{ role: string }>("select role from coach.gym_members where user_id = $1 and status = 'active'", [userId])).rows[0]
        if (!member) throw new ApiError('NOT_FOUND')
        if (member.role === 'head_coach') throw new ApiError('CANNOT_DEACTIVATE_HEAD')
        const clients = await tx.query("select 1 from coach.client_links where coach_user_id = $1 and status = 'active' limit 1", [userId])
        if (clients.rows[0]) throw new ApiError('COACH_HAS_CLIENTS')
        await tx.query("update coach.gym_members set status = 'deactivated', deactivated_at = now() where user_id = $1", [userId])
        await audit(tx, gymId, actor, 'admin.coach.remove', 'coach', userId)
      },
      gymId,
      actor,
    )
    return { ok: true }
  })
}
