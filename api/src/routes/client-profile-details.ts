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
// PATCH /v1/coach/clients/:id/details   changes only the fields given. Targets are saved in coach.client_targets as new
//                                        values from today in India (CW-ADR-046); the profile (name, date of birth, sex,
//                                        height, phone, address) in coach.client_profiles (CW-ADR-048). Both raise the client's
//                                        plan version and the client app copies them at its next sync. The client's email
//                                        and photo cannot be changed. Values are never cleared, only changed.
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

type Targets = z.infer<typeof targetsSchema>
const TARGET_KINDS: Record<keyof Targets, string> = {
  calories: 'calories',
  protein: 'protein',
  carbs: 'carbs',
  fat: 'fat',
  fibre: 'fibre',
  steps: 'steps',
  weeklyWorkouts: 'weekly_workouts',
  water: 'water',
  bodyWeightKg: 'body_weight',
}
const KEY_OF_KIND = Object.fromEntries(Object.entries(TARGET_KINDS).map(([key, kind]) => [kind, key])) as Record<string, keyof Targets>

/**
 * A coach's targets are new values from today in India, one row per kind and day (the latest saved that day), in the
 * app's units (body weight in grams). One statement, so the client's plan version is raised once (CW-ADR-046, T3/T5).
 */
async function saveTargets(q: Queryable, gymId: string, clientId: string, coachId: string, targets: Targets) {
  const rows = (Object.keys(TARGET_KINDS) as Array<keyof Targets>)
    .filter((key) => targets[key] !== undefined)
    .map((key) => ({ kind: TARGET_KINDS[key], value: key === 'bodyWeightKg' ? Math.round((targets[key] ?? 0) * 1000) : targets[key] }))
  if (rows.length === 0) return
  await q.query(
    `insert into coach.client_targets (gym_id, client_user_id, kind, day, value, set_by_user_id)
     select $1, $2, t.kind, (now() at time zone 'Asia/Kolkata')::date, t.value, $3
       from jsonb_to_recordset($4::jsonb) as t(kind text, value integer)
     on conflict (gym_id, client_user_id, kind, day)
       do update set value = excluded.value, set_by_user_id = excluded.set_by_user_id, set_at = now()`,
    [gymId, clientId, coachId, JSON.stringify(rows)],
  )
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

type CoachProfileRow = {
  first_name: string | null
  last_name: string | null
  date_of_birth: string | null
  sex: string | null
  height_cm: number | null
  phone: string | null
  address_line1: string | null
  address_line2: string | null
  city: string | null
  state: string | null
  pin_code: string | null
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
  // What the coach filled (our own table, CW-ADR-048) comes first; a detail the coach left empty is the client's own.
  const mine = (
    await q.query<CoachProfileRow>(
      `select first_name, last_name, date_of_birth::text as date_of_birth, sex, height_cm, phone, address_line1, address_line2, city, state, pin_code
         from coach.client_profiles where client_user_id = $1`,
      [clientId],
    )
  ).rows[0]
  // The coach's latest value of each kind (our own table); for a kind the coach never set, the client's own value.
  const kinds = (
    await q.query<{ kind: string; value: number }>(
      `select distinct on (kind) kind, value from (
         select kind, value, 0 as source, day, set_at from coach.client_targets where client_user_id = $1
         union all
         select kind, value, 1 as source, day, set_at from coach_read.targets where client_user_id = $1
       ) t order by kind, source, day desc, set_at desc`,
      [clientId],
    )
  ).rows
  const history = (
    await q.query<{ kind: string; day: string; value: number; set_at: Date | string; set_by_user_id: string | null; display_name: string | null }>(
      `select e.kind, e.day::text as day, e.value, e.set_at, e.set_by_user_id, p.display_name
         from coach_read.effective_targets e
         left join coach.member_profiles p on p.user_id = e.set_by_user_id
        where e.client_user_id = $1
        order by e.day desc, e.set_at desc, e.kind
        limit 200`,
      [clientId],
    )
  ).rows
  const targetHistory = history.flatMap((h) => {
    const key = KEY_OF_KIND[h.kind]
    if (!key) return []
    const value = h.kind === 'body_weight' ? Number(h.value) / 1000 : Number(h.value)
    return [
      {
        kind: key,
        day: h.day,
        value,
        setAt: new Date(h.set_at).toISOString(),
        // who set it: the coach's name, or the client (their own value, set in their app)
        setBy: h.set_by_user_id === null ? ('client' as const) : (h.display_name ?? 'A coach'),
      },
    ]
  })
  const byKind = new Map(kinds.map((k) => [k.kind, Number(k.value)]))
  const targets: Record<string, number | null> = {}
  for (const [kind, key] of Object.entries(TARGET_KEYS)) targets[key] = byKind.get(kind) ?? null
  const bodyWeight = byKind.get('body_weight')
  const own = mine?.address_line1
    ? { line1: mine.address_line1, line2: mine.address_line2, city: mine.city, state: mine.state, pinCode: mine.pin_code }
    : null
  const theirs = row.address_line1
    ? { line1: row.address_line1, line2: row.address_line2, city: row.city, state: row.state, pinCode: row.pin_code }
    : null
  return {
    email: row.email,
    profile: {
      // the coach's name, when they typed one; null means the client's own name is the one shown
      firstName: mine?.first_name ?? null,
      lastName: mine?.last_name ?? null,
      dateOfBirth: mine?.date_of_birth ?? row.date_of_birth,
      sex: mine?.sex ?? row.sex,
      heightCm: mine?.height_cm ?? (row.height_mm === null ? null : Math.round(row.height_mm / 10)),
      phone: mine?.phone ? `+91${mine.phone}` : row.phone,
      address: own ?? theirs,
    },
    targets: { ...targets, bodyWeightKg: bodyWeight === undefined ? null : bodyWeight / 1000 },
    targetHistory,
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

    await deps.db.run(
      async (q) => {
        await assertVisible(q, id.data, onlyMine)
        if (body.data.targets) await saveTargets(q, membership.gymId, id.data, account.id, body.data.targets)
        // The profile is saved in our own table, merged with what is there; a blank means "leave as it is" (CW-ADR-048)
        if (given.profile) await q.query('select coach.save_client_profile($1, $2, $3, $4::jsonb)', [membership.gymId, id.data, account.id, JSON.stringify(given.profile)])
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
