import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { audit } from './client-access.ts'
import { querySchema, type ClientLister } from './clients.ts'

// CSV export (task D05.1, CW-ADR-034, CW-D-12). Selected rows and the current page are built in the browser;
// "export all" is built here, from the same list the page reads, so nobody can export more than they can see.
// Both ways leave one audit row that holds the scope, the row count and the column names, never a name or a value.
// The columns come from a fixed list: no email, phone, date of birth or health detail is offered.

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
}

const MAX_ROWS = 5000
const PAGE = 50

const fieldList = z
  .string()
  .max(200)
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
  .pipe(z.array(z.enum(EXPORT_FIELDS)).min(1).max(EXPORT_FIELDS.length))

const exportQuery = querySchema.omit({ limit: true, offset: true }).extend({ fields: fieldList })
const auditBody = z.strictObject({
  scope: z.enum(['selected', 'page']),
  rowCount: z.number().int().min(0).max(MAX_ROWS),
  fields: z.array(z.enum(EXPORT_FIELDS)).min(1).max(EXPORT_FIELDS.length),
})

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
  }
}

export function toCsv(items: Item[], fields: readonly ExportField[]): string {
  const lines = [fields.map((f) => csvCell(HEADINGS[f])).join(',')]
  for (const item of items) lines.push(fields.map((f) => csvCell(valueOf(item, f))).join(','))
  // The leading byte-order mark makes Excel read the file as UTF-8 (names with accents stay right).
  return `${BOM}${lines.join('\r\n')}\r\n`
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
      const { fields, ...filters } = parsed.data

      const items: Item[] = []
      for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
        const page = await list(account, membership, { ...filters, limit: PAGE, offset })
        items.push(...(page.clients as Item[]))
        if (offset + PAGE >= page.total) break
      }

      await deps.db.run((tx) => audit(tx, membership.gymId, account.id, 'client.export', 'all', { scope: 'all', rowCount: items.length, fields }), membership.gymId, account.id)
      void reply.header('content-type', 'text/csv; charset=utf-8')
      void reply.header('content-disposition', 'attachment; filename="clients.csv"')
      void reply.header('cache-control', 'private, no-store')
      return toCsv(items, fields)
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
