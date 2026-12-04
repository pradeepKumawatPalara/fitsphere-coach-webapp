import type { ClientCardData } from './client-types'

// The columns of the CSV export (CW-ADR-034, CW-D-12). The API builds "export all" with the same names and words,
// so the two files agree. Only columns the system holds are listed: ones it does not store (emergency contact,
// T-shirt size, workouts completed, lifestyle Rx's completed, last consultation) are not offered at all.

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

/**
 * A client's own details. The browser holds none of them (the client list never carries them), so a file with any of
 * these columns is always built by the API, for active clients only (Q-059 answered, FitSphere D-184).
 */
export const PRIVATE_COLUMNS = [
  { key: 'clientEmail', label: 'Client Email' },
  { key: 'height', label: 'Height' },
  { key: 'weight', label: 'Weight' },
  { key: 'sex', label: 'Sex' },
  { key: 'birthday', label: 'Birthday' },
  { key: 'phone', label: 'Phone Number' },
  { key: 'location', label: 'Location' },
  { key: 'address', label: 'Address' },
] as const

export type PrivateKey = (typeof PRIVATE_COLUMNS)[number]['key']
export const ALL_COLUMNS = [...EXPORT_COLUMNS, ...PRIVATE_COLUMNS]
export type ColumnKey = ExportKey | PrivateKey

/** The order in the dialog (three columns, read across). Every column appears once. */
export const DIALOG_ORDER = [
  'Client ID',
  'Client Name',
  'Client Email',
  'Coach',
  'Coach Email',
  'Status',
  'Start Date',
  'Archive Date',
  'Timezone',
  'Height',
  'Weight',
  'Sex',
  'Birthday',
  'Phone Number',
  'Location',
  'Address',
  'Referred By',
  'Highest Streak',
  'Tags',
  'Goal',
  'Streak (days)',
  'Training % (30 days)',
  'Nutrition % (30 days)',
] as const

export function isPrivateKey(key: ColumnKey): key is PrivateKey {
  return PRIVATE_COLUMNS.some((c) => c.key === key)
}

export type ExportKey = (typeof EXPORT_COLUMNS)[number]['key']
/** Ticked when the dialog opens; a client's own details are ticked by the coach. */
export const DEFAULT_EXPORT_KEYS: ColumnKey[] = EXPORT_COLUMNS.map((c) => c.key)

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
