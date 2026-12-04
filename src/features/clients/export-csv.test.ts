import type { ClientCardData } from './client-types'
import { ALL_COLUMNS, csvCell, DEFAULT_EXPORT_KEYS, DIALOG_ORDER, EXPORT_COLUMNS, isPrivateKey, PRIVATE_COLUMNS, toCsv } from './export-csv'

const client = (over: Partial<ClientCardData>): ClientCardData => ({
  id: 'c1',
  name: 'Aisha Khan',
  coachUserId: 'u2',
  coach: 'Neha Kapoor',
  goal: 'Fat loss',
  tone: 'blue',
  touchpointDone: null,
  streak: 4,
  status: { kind: 'ok', label: 'On track' },
  nextDue: null,
  diet: null,
  training: { percent: 60, recent: '50 · 70' },
  nutrition: { percent: null, recent: null },
  lastCheckIn: null,
  tags: ['VIP', 'Prep'],
  startedAt: '2026-03-02T00:00:00.000Z',
  ...over,
})

describe('csvCell', () => {
  it('quotes a value and doubles a quote inside it', () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"')
  })

  it.each(['=1+1', '+91 99999', '-5', '@SUM(A1)'])('writes %s as plain text, never as a formula', (value) => {
    expect(csvCell(value)).toBe(`"'${value}"`)
  })
})

describe('toCsv', () => {
  it('writes only the columns asked for, in the order of the plan, behind a byte-order mark', () => {
    const csv = toCsv([client({})], ['tags', 'name'])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.slice(1)).toBe('"Tags","Client Name"\r\n"VIP; Prep","Aisha Khan"\r\n')
  })

  it('leaves a figure empty when it is not measured, never 0', () => {
    const csv = toCsv([client({ streak: null, training: null })], ['streak', 'training', 'nutrition'])
    expect(csv.slice(1)).toBe('"Streak (days)","Training % (30 days)","Nutrition % (30 days)"\r\n"","",""\r\n')
  })

  it('uses plain words for the status of an active, archived, invited and expired client', () => {
    const words = [client({}), client({ archived: true }), client({ invitation: { email: 'a@b.c', expired: false, expiryLabel: '' } }), client({ invitation: { email: 'a@b.c', expired: true, expiryLabel: '' } })]
    expect(toCsv(words, ['status']).slice(1).split('\r\n').slice(1, 5)).toEqual(['"Active"', '"Archived"', '"Invited"', '"Invite expired"'])
  })

  it('leaves the coach and goal empty when there is none', () => {
    expect(toCsv([client({ coachUserId: null, coach: 'No coach yet', goal: 'No goal set' })], ['coach', 'goal']).slice(1)).toBe('"Coach","Goal"\r\n"",""\r\n')
  })

  it("offers a client's own details as columns the browser never builds", () => {
    const labels = PRIVATE_COLUMNS.map((c) => c.label)
    for (const label of ['Client Email', 'Phone Number', 'Birthday', 'Height', 'Weight', 'Sex', 'Address', 'Location']) expect(labels).toContain(label)
    expect(EXPORT_COLUMNS.map((c) => c.label)).not.toContain('Client Email')
    expect(DEFAULT_EXPORT_KEYS.some(isPrivateKey)).toBe(false)
  })

  it('offers no column the system does not store, and shows every column once', () => {
    const all = ALL_COLUMNS.map((c) => c.label)
    for (const gone of ['Emergency Contact', 'T-Shirt Size', 'Workouts Completed', 'Last Consultation']) expect(DIALOG_ORDER as readonly string[]).not.toContain(gone)
    expect([...DIALOG_ORDER].sort()).toEqual([...all].sort())
  })

  it('writes the id, coach email, archive date, timezone, referred by and highest streak', () => {
    const csv = toCsv(
      [client({ coachEmail: 'neha@gym.in', archivedAt: '2026-05-01T08:00:00.000Z', timeZone: 'Asia/Kolkata', referredBy: 'Rohan', bestStreak: 9 })],
      ['clientId', 'coachEmail', 'archived', 'timezone', 'referredBy', 'bestStreak'],
    )
    expect(csv.slice(1)).toBe('"Client ID","Coach Email","Archive Date","Timezone","Referred By","Highest Streak"\r\n"c1","neha@gym.in","2026-05-01","Asia/Kolkata","Rohan","9"\r\n')
  })
})
