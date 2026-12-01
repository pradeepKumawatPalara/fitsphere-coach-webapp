import type { ClientCardData } from './client-types'

// The columns of the CSV export (CW-ADR-034, CW-D-12). The API builds "export all" with the same names and words,
// so the two files agree. The dialog lists every column of the Export CSV design, but a column can be ticked only
// when the system holds the data and the client's privacy rule allows it. The others are in UNAVAILABLE_COLUMNS,
// shown switched off and never exported blank: the client's own profile stays private until Q-059 is decided,
// and the rest are not stored or defined yet.

export const EXPORT_COLUMNS = [
  { key: 'clientId', label: 'Client ID' },
  { key: 'name', label: 'Client Name' },
  { key: 'coach', label: 'Coach' },
  { key: 'coachEmail', label: 'Coach Email' },
  { key: 'status', label: 'Status' },
  { key: 'started', label: 'Start Date' },
  { key: 'archived', label: 'Archive Date' },
  { key: 'timezone', label: 'Timezone' },
  { key: 'referredBy', label: 'Referred By' },
  { key: 'bestStreak', label: 'Highest Streak' },
  { key: 'tags', label: 'Tags' },
  { key: 'goal', label: 'Goal' },
  { key: 'streak', label: 'Streak (days)' },
  { key: 'training', label: 'Training % (30 days)' },
  { key: 'nutrition', label: 'Nutrition % (30 days)' },
] as const

/** `why`: 'private' = the client's profile (open question Q-059); 'missing' = no data or no rule yet. */
export const UNAVAILABLE_COLUMNS = [
  { label: 'Client Email', why: 'private' },
  { label: 'Height', why: 'private' },
  { label: 'Weight', why: 'private' },
  { label: 'Sex', why: 'private' },
  { label: 'Birthday', why: 'private' },
  { label: 'Phone Number', why: 'private' },
  { label: 'Location', why: 'private' },
  { label: 'Emergency Contact', why: 'missing' },
  { label: 'T-Shirt Size', why: 'missing' },
  { label: 'Address', why: 'private' },
  { label: 'Workouts Completed', why: 'missing' },
  { label: 'Lifestyle Rx’s Completed', why: 'missing' },
  { label: 'Last Consultation', why: 'missing' },
] as const

/** The order of the Export CSV design (two columns, read across), then the older columns. */
export const DIALOG_ORDER = [
  'Client ID',
  'Client Name',
  'Client Email',
  'Coach',
  'Coach Email',
  'Status',
  'Start Date',
  'Archive Date',
  'Height',
  'Weight',
  'Sex',
  'Birthday',
  'Phone Number',
  'Timezone',
  'Location',
  'Emergency Contact',
  'T-Shirt Size',
  'Referred By',
  'Address',
  'Workouts Completed',
  'Lifestyle Rx’s Completed',
  'Highest Streak',
  'Tags',
  'Last Consultation',
  'Goal',
  'Streak (days)',
  'Training % (30 days)',
  'Nutrition % (30 days)',
] as const

export type ExportKey = (typeof EXPORT_COLUMNS)[number]['key']
export const DEFAULT_EXPORT_KEYS: ExportKey[] = EXPORT_COLUMNS.map((c) => c.key)

const BOM = String.fromCharCode(0xfeff)

/** A cell a spreadsheet could read as a formula is written with a leading apostrophe. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

const statusWord = (c: ClientCardData) => (c.archived ? 'Archived' : c.invitation ? (c.invitation.expired ? 'Invite expired' : 'Invited') : 'Active')
const num = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

function valueOf(c: ClientCardData, key: ExportKey): string {
  switch (key) {
    case 'clientId':
      return c.id
    case 'name':
      return c.name
    case 'coach':
      return c.coachUserId === null ? '' : c.coach
    case 'coachEmail':
      return c.coachEmail ?? ''
    case 'goal':
      return c.goal === 'No goal set' ? '' : c.goal
    case 'status':
      return statusWord(c)
    case 'started':
      return c.startedAt?.slice(0, 10) ?? ''
    case 'archived':
      return c.archivedAt?.slice(0, 10) ?? ''
    case 'timezone':
      return c.timeZone ?? ''
    case 'referredBy':
      return c.referredBy ?? ''
    case 'bestStreak':
      return num(c.bestStreak)
    case 'tags':
      return c.tags.join('; ')
    case 'streak':
      return num(c.streak)
    case 'training':
      return num(c.training?.percent)
    case 'nutrition':
      return num(c.nutrition?.percent)
  }
}

export function toCsv(clients: readonly ClientCardData[], keys: readonly ExportKey[]): string {
  const heading = keys.map((k) => csvCell(EXPORT_COLUMNS.find((c) => c.key === k)?.label ?? k)).join(',')
  const rows = clients.map((c) => keys.map((k) => csvCell(valueOf(c, k))).join(','))
  // The leading byte-order mark makes Excel read the file as UTF-8 (names with accents stay right).
  return `${BOM}${[heading, ...rows].join('\r\n')}\r\n`
}

/** Hands a text file to the browser as a download. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
