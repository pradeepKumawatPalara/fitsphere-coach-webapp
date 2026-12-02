import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { profileSchema, storedDetails, targetsSchema } from '../client-details.ts'
import { ApiError } from '../errors.ts'

// A client's profile details and daily targets on the Profile and settings tab (CW-ADR-045, Proposed).
//
// GET   /v1/coach/clients/:id/details   email, date of birth, sex, height, phone, address, the latest target of
//                                        each kind and the latest weigh-in. Read through coach_read.client_details
//                                        (migration 0023) and coach_read.targets. Writes an audit entry with no values.
// PATCH /v1/coach/clients/:id/details   changes only the fields given, through the client repo's function (in
//                                        development its stand-in coach_dev.update_client_details). The client's name and
//                                        email cannot be changed here.
//
// Who may call: the assigned coach for their own client, the head coach for any active client of the gym. Anyone else,
// another gym, an archived client or an unknown id gets the same 404. Values are never logged: the audit entries name
// the kinds of detail only.

const idSchema = z.uuid()

const patchSchema = z
  .strictObject({ profile: profileSchema.optional(), targets: targetsSchema.optional() })
  .refine((v) => Object.keys(storedDetails(v)).length > 0, 'Send at least one detail.')

const TARGET_KEYS = {
  calories: 'calories',
  protein: 'protein',
  carbs: 'carbs',
  fat: 'fat',
  fibre: 'fibre',
  steps: 'steps',
  weekly_workouts: 'weeklyWorkouts',
  water: 'water',
} as const

async function assertVisible(q: Queryable, clientId: string, onlyMine: string | null) {
  const row = (
    await q.query(
      `select 1 from coach.gym_clients c
        where c.client_user_id = $1 and c.status = 'active'
          and ($2::uuid is null or exists (select 1 from coach.client_links l
                                           where l.client_user_id = c.client_user_id and l.status = 'active' and l.coach_user_id = $2))`,
      [clientId, onlyMine],
    )
  ).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
}

type DetailsRow = {
  email: string
  date_of_birth: string | null
  sex: string | null
  height_mm: number | null
  phone: string | null
  address_line1: string | null
  address_line2: string | null
  city: string | null
  state: string | null
  pin_code: string | null
  latest_weight_grams: number | null
}

async function readDetails(q: Queryable, clientId: string) {
  const row = (
    await q.query<DetailsRow>(
      `select email, date_of_birth::text as date_of_birth, sex, height_mm, phone, address_line1, address_line2, city, state, pin_code, latest_weight_grams
         from coach_read.client_details where client_user_id = $1`,
      [clientId],
    )
  ).rows[0]
  if (!row) throw new ApiError('NOT_FOUND')
  const kinds = (
    await q.query<{ kind: string; value: number }>(
      'select distinct on (kind) kind, value from coach_read.targets where client_user_id = $1 order by kind, day desc, set_at desc',
      [clientId],
    )
  ).rows
  const byKind = new Map(kinds.map((k) => [k.kind, Number(k.value)]))
  const targets: Record<string, number | null> = {}
  for (const [kind, key] of Object.entries(TARGET_KEYS)) targets[key] = byKind.get(kind) ?? null
  const bodyWeight = byKind.get('body_weight')
  const address = row.address_line1
    ? { line1: row.address_line1, line2: row.address_line2, city: row.city, state: row.state, pinCode: row.pin_code }
    : null
  return {
    email: row.email,
    profile: {
      dateOfBirth: row.date_of_birth,
      sex: row.sex,
      heightCm: row.height_mm === null ? null : Math.round(row.height_mm / 10),
      phone: row.phone,
      address,
    },
    targets: { ...targets, bodyWeightKg: bodyWeight === undefined ? null : bodyWeight / 1000 },
    currentWeightKg: row.latest_weight_grams === null ? null : Math.round(row.latest_weight_grams / 100) / 10,
  }
}

export function registerClientProfileDetailsRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { id: string } }>('/v1/coach/clients/:id/details', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const details = await deps.db.run(
      async (q) => {
        await assertVisible(q, id.data, onlyMine)
        const found = await readDetails(q, id.data)
        await q.query(
          "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id) values ($1, $2, 'client.details.read', 'client', $3)",
          [membership.gymId, account.id, id.data],
        )
        return found
      },
      membership.gymId,
      account.id,
    )
    return { details }
  })

  app.patch<{ Params: { id: string } }>('/v1/coach/clients/:id/details', { config: { access: 'member' } }, async (request) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const id = idSchema.safeParse(request.params.id)
    if (!id.success) throw new ApiError('NOT_FOUND')
    const body = patchSchema.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    const onlyMine = membership.role === 'head_coach' ? null : account.id
    const given = storedDetails(body.data)

    // Without the client repo's function (production today) nothing is changed. The stand-in is for development.
    if (!deps.config.allowSimulatedAccept) throw new ApiError('DETAILS_UNAVAILABLE')

    await deps.db.run(
      async (q) => {
        await assertVisible(q, id.data, onlyMine)
        try {
          await q.query('select coach_dev.update_client_details($1, $2, $3::jsonb)', [id.data, account.id, JSON.stringify(given)])
        } catch (error) {
          // 42883: the function is missing; 3F000: its schema is missing. Run `npm run dev:install`.
          const code = typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined
          if (code === '42883' || code === '3F000') throw new ApiError('DETAILS_UNAVAILABLE')
          throw error
        }
        // only which kinds were changed, never their values (they are personal data)
        await q.query(
          "insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after) values ($1, $2, 'client.details', 'client', $3, $4::jsonb)",
          [membership.gymId, account.id, id.data, JSON.stringify({ kinds: Object.keys(given).sort() })],
        )
      },
      membership.gymId,
      account.id,
    )
    return { saved: Object.keys(given).sort() }
  })
}
