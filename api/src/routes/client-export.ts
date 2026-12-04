import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { audit } from './client-access.ts'
import { querySchema, type ClientLister } from './clients.ts'

// CSV export (task D05.1, CW-ADR-034, CW-D-12). Selected rows and the current page are built in the browser;
// "export all" is built here, from the same list the page reads, so nobody can export more than they can see.
// Both ways leave one audit row that holds the scope, the row count and the column names, never a name or a value.
// The columns come from a fixed list. A client's own details (email, height, weight, sex, birthday, phone, location,
// address) are offered because the FitSphere owner answered Q-059 (D-184): a coach reads an active client's profile.
// They are read here, in one query for the clients being exported, never put in the client list. A pending invitation
// or an archived client has none of them, so those cells stay empty.

export const EXPORT_FIELDS = [
  'clientId',
  'name',
  'coach',
  'coachEmail',
  'status',
  'started',
  'archived',
  'timezone',
  'referredBy',
  'bestStreak',
  'tags',
  'goal',
  'streak',
  'training',
  'nutrition',
  'clientEmail',
  'height',
  'weight',
  'sex',
  'birthday',
  'phone',
  'location',
  'address',
] as const
export type ExportField = (typeof EXPORT_FIELDS)[number]

const HEADINGS: Record<ExportField, string> = {
  clientId: 'Client ID',
  name: 'Client Name',
  coach: 'Coach',
  coachEmail: 'Coach Email',
  status: 'Status',
  started: 'Start Date',
  archived: 'Archive Date',
  timezone: 'Timezone',
  referredBy: 'Referred By',
  bestStreak: 'Highest Streak',
  tags: 'Tags',
  goal: 'Goal',
  streak: 'Streak (days)',
  training: 'Training % (30 days)',
  nutrition: 'Nutrition % (30 days)',
  clientEmail: 'Client Email',
  height: 'Height (cm)',
  weight: 'Weight (kg)',
  sex: 'Sex',
  birthday: 'Birthday',
  phone: 'Phone Number',
  location: 'Location',
  address: 'Address',
}

const PRIVATE_FIELDS = ['clientEmail', 'height', 'weight', 'sex', 'birthday', 'phone', 'location', 'address'] as const

const MAX_ROWS = 5000
const PAGE = 50

const fieldList = z
  .string()
  .max(200)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.enum(EXPORT_FIELDS)).min(1).max(EXPORT_FIELDS.length))

// `ids`: export only these clients (the ones on screen) instead of everyone that matches the filters.
const idList = z
  .string()
  .max(40 * 500)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.string().max(40)).min(1).max(500))

const exportQuery = querySchema.omit({ limit: true, offset: true }).extend({ fields: fieldList, ids: idList.optional() })
const auditBody = z.strictObject({
  scope: z.enum(['selected', 'page']),
  rowCount: z.number().int().min(0).max(MAX_ROWS),
  fields: z.array(z.enum(EXPORT_FIELDS)).min(1).max(EXPORT_FIELDS.length),
})

type Details = Partial<Record<(typeof PRIVATE_FIELDS)[number], string>>

type Item = {
  userId?: string | null
  invitationId?: string
  name: string | null
  email?: string
  goal: string | null
  status: string
  startedAt: string
  archivedAt?: string | null
  timeZone?: string | null
  referredBy?: string | null
  coach: { displayName: string | null; email: string } | null
  tags: Array<{ name: string }>
  details?: Details
  compliance?: { streak: { current: number; best: number } | null; training: { d30: number | null } | null; nutrition: { d30: number | null } | null } | null
}

const BOM = String.fromCharCode(0xfeff)

/** A cell a spreadsheet could read as a formula is written with a leading apostrophe. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

/** The same words the browser export uses, so the two files agree. */
const STATUS_WORDS: Record<string, string> = { active: 'Active', archived: 'Archived', pending: 'Invited', expired: 'Invite expired' }

const pct = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

function valueOf(item: Item, field: ExportField): string {
  switch (field) {
    case 'clientId':
      return item.userId ?? item.invitationId ?? ''
    case 'name':
      return item.name ?? item.email ?? ''
    case 'coach':
      return item.coach ? (item.coach.displayName ?? item.coach.email) : ''
    case 'coachEmail':
      return item.coach?.email ?? ''
    case 'archived':
      return item.archivedAt?.slice(0, 10) ?? ''
    case 'timezone':
      return item.timeZone ?? ''
    case 'referredBy':
      return item.referredBy ?? ''
    case 'bestStreak':
      return item.compliance?.streak ? String(item.compliance.streak.best) : ''
    case 'goal':
      return item.goal ?? ''
    case 'status':
      return STATUS_WORDS[item.status] ?? item.status
    case 'started':
      return item.startedAt.slice(0, 10)
    case 'tags':
      return item.tags.map((t) => t.name).join('; ')
    case 'streak':
      return item.compliance?.streak ? String(item.compliance.streak.current) : ''
    case 'training':
      return pct(item.compliance?.training?.d30)
    case 'nutrition':
      return pct(item.compliance?.nutrition?.d30)
    case 'clientEmail':
    case 'height':
    case 'weight':
    case 'sex':
    case 'birthday':
    case 'phone':
    case 'location':
    case 'address':
      return item.details?.[field] ?? (field === 'clientEmail' ? (item.email ?? '') : '')
  }
}

export function toCsv(items: Item[], fields: readonly ExportField[]): string {
  const lines = [fields.map((f) => csvCell(HEADINGS[f])).join(',')]
  for (const item of items) lines.push(fields.map((f) => csvCell(valueOf(item, f))).join(','))
  // The leading byte-order mark makes Excel read the file as UTF-8 (names with accents stay right).
  return `${BOM}${lines.join('\r\n')}\r\n`
}

type DetailRow = {
  client_user_id: string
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
  c_date_of_birth: string | null
  c_sex: string | null
  c_height_cm: number | null
  c_phone: string | null
  c_line1: string | null
  c_line2: string | null
  c_city: string | null
  c_state: string | null
  c_pin: string | null
}

const joined = (parts: Array<string | null | undefined>) => parts.filter((p): p is string => !!p && p.trim() !== '').join(', ')

/**
 * The private columns of the active clients in `userIds`, in one query. What the coach typed (coach.client_profiles,
 * CW-ADR-048) comes first; a detail the coach left empty is the client's own, the same rule as the Profile tab.
 */
async function readDetails(q: Queryable, userIds: string[]): Promise<Map<string, Details>> {
  const out = new Map<string, Details>()
  if (userIds.length === 0) return out
  const rows = (
    await q.query<DetailRow>(
      `select d.client_user_id, d.email, d.date_of_birth::text as date_of_birth, d.sex, d.height_mm, d.phone,
              d.address_line1, d.address_line2, d.city, d.state, d.pin_code, d.latest_weight_grams,
              c.date_of_birth::text as c_date_of_birth, c.sex as c_sex, c.height_cm as c_height_cm, c.phone as c_phone,
              c.address_line1 as c_line1, c.address_line2 as c_line2, c.city as c_city, c.state as c_state, c.pin_code as c_pin
         from coach_read.client_details d
         join coach.gym_clients g on g.client_user_id = d.client_user_id and g.status = 'active'
         left join coach.client_profiles c on c.client_user_id = d.client_user_id
        where d.client_user_id = any($1::uuid[])`,
      [userIds],
    )
  ).rows
  for (const r of rows) {
    const own = !!r.c_line1
    const [line1, line2, city, state, pin] = own ? [r.c_line1, r.c_line2, r.c_city, r.c_state, r.c_pin] : [r.address_line1, r.address_line2, r.city, r.state, r.pin_code]
    const height = r.c_height_cm ?? (r.height_mm === null ? null : Math.round(r.height_mm / 10))
    out.set(r.client_user_id, {
      clientEmail: r.email,
      height: height === null ? '' : String(height),
      weight: r.latest_weight_grams === null ? '' : String(Math.round(r.latest_weight_grams / 100) / 10),
      sex: r.c_sex ?? r.sex ?? '',
      birthday: (r.c_date_of_birth ?? r.date_of_birth ?? '').slice(0, 10),
      phone: r.c_phone ? `+91${r.c_phone}` : (r.phone ?? ''),
      location: joined([city, state]),
      address: joined([line1, line2, city, state, pin]),
    })
  }
  return out
}

export function registerClientExportRoutes(app: FastifyInstance, deps: Deps, list: ClientLister) {
  // Registered with the other fixed paths of /v1/coach/clients, before any /:id route.
  app.get(
    '/v1/coach/clients/export',
    { config: { access: 'member', rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const parsed = exportQuery.safeParse(request.query)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      const { fields, ids, ...filters } = parsed.data

      const items: Item[] = []
      for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
        const page = await list(account, membership, { ...filters, limit: PAGE, offset })
        items.push(...(page.clients as Item[]))
        if (offset + PAGE >= page.total) break
      }

      // "page": only the clients named in `ids` (and only if the caller can see them: the list above is the limit).
      const wanted = ids ? new Set(ids) : null
      const rows = wanted ? items.filter((i) => wanted.has(i.userId ?? i.invitationId ?? '')) : items
      const scope = wanted ? 'page' : 'all'

      await deps.db.run(
        async (tx) => {
          if (fields.some((f) => (PRIVATE_FIELDS as readonly string[]).includes(f))) {
            const details = await readDetails(tx, rows.flatMap((i) => (i.userId ? [i.userId] : [])))
            for (const item of rows) if (item.userId) item.details = details.get(item.userId)
          }
          await audit(tx, membership.gymId, account.id, 'client.export', scope, { scope, rowCount: rows.length, fields })
        },
        membership.gymId,
        account.id,
      )
      void reply.header('content-type', 'text/csv; charset=utf-8')
      void reply.header('content-disposition', 'attachment; filename="clients.csv"')
      void reply.header('cache-control', 'private, no-store')
      return toCsv(rows, fields)
    },
  )

  // A file the browser built from rows already on the page: the API only records that it happened.
  app.post('/v1/coach/clients/export-audit', { config: { access: 'member' } }, async (request, reply) => {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const body = auditBody.safeParse(request.body)
    if (!body.success) throw new ApiError('VALIDATION_FAILED')
    await deps.db.run((tx) => audit(tx, membership.gymId, account.id, 'client.export', body.data.scope, body.data), membership.gymId, account.id)
    return reply.status(204).send()
  })
}
