import type { ClientCompliance, ClientListRow, NeedKey } from '@/lib/api'
import { toneFor } from '@/lib/avatar-tone'
import { coachName } from '@/features/coaches/coach-utils'
import type { Adherence, ClientCardData, Pill } from './client-types'

const DAY = 86_400_000
const daysSince = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY))
const sentText = (days: number) => (days === 0 ? 'sent today' : days === 1 ? 'sent 1 day ago' : `sent ${days} days ago`)
const dayMonth = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })

// Calendar days from the API are "YYYY-MM-DD" text. They are read as UTC dates, so no time zone moves them.
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)
const daysBetween = (later: string, earlier: string) => Math.round((utc(later) - utc(earlier)) / DAY)
const weekdayDate = (day: string) => `${new Date(utc(day)).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${Number(day.slice(8))}`
const dateMonth = (day: string) => new Date(utc(day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const NEED_ORDER: readonly NeedKey[] = ['overdue', 'due_soon', 'no_plan', 'no_touchpoint']

function adherence(w: { d7: number | null; d30: number | null; d90: number | null } | null, empty: string): Adherence {
  // null: the module is off for this client (shown as "not coached")
  if (w === null) return { percent: null, recent: null }
  const f = (n: number | null) => (n === null ? '—' : String(n))
  return { percent: w.d30, recent: `${f(w.d7)} · ${f(w.d90)}`, empty }
}

function aheadLabel(ahead: number) {
  return ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : `in ${ahead} days`
}

/** The most urgent thing about the client, as a pill. The text carries the meaning; colour is only a hint. */
function statusPill(c: ClientCompliance, needs: readonly NeedKey[]): Pill {
  const first = NEED_ORDER.find((n) => needs.includes(n))
  if (first === 'overdue') {
    const days = c.due?.oldestDay ? daysBetween(c.asOf, c.due.oldestDay) : 0
    return { kind: 'bad', label: days > 0 ? `Training overdue · ${plural(days, 'day')}` : 'Training overdue' }
  }
  if (first === 'due_soon' && c.nextDue) return { kind: 'warn', label: `Training due ${aheadLabel(daysBetween(c.nextDue.day, c.asOf))}` }
  if (first === 'no_plan') return { kind: 'none', label: 'No training plan' }
  if (first === 'no_touchpoint') return { kind: 'warn', label: 'No touchpoint this week' }
  // nothing to act on; "On track" only says something when the client is measured on training or touchpoints
  return c.training !== null || c.touchpoints !== null ? { kind: 'ok', label: 'On track' } : { kind: 'none', label: 'Active' }
}

/** When the next workout or meal is, or what is overdue. Null when the client is not measured on training. */
function nextPill(c: ClientCompliance): Pill | null {
  if (c.due && c.due.count > 0 && c.due.oldestDay) return { kind: 'bad', label: `Overdue · ${dateMonth(c.due.oldestDay)}` }
  if (c.nextDue) {
    const ahead = daysBetween(c.nextDue.day, c.asOf)
    const when = ahead === 0 ? 'Today' : ahead === 1 ? 'Tomorrow' : weekdayDate(c.nextDue.day)
    return { kind: ahead <= 2 ? 'warn' : 'ok', label: `Next: ${when}` }
  }
  return c.training !== null ? { kind: 'none', label: 'No training plan' } : null
}

/** Turns one API row into what the card and the list row show. */
export function toCardData(row: ClientListRow, now = Date.now()): ClientCardData {
  const coach = row.coach ? coachName(row.coach) : 'No coach yet'
  if (row.userId === null) {
    const expired = row.status === 'expired'
    return {
      id: row.invitationId,
      startedAt: row.startedAt,
      name: row.name ?? row.email,
      coachUserId: row.coach?.userId ?? null,
      coach,
      goal: '',
      tone: toneFor(row.invitationId),
      touchpointDone: null,
      streak: null,
      status: expired ? { kind: 'warn', label: 'Invite expired' } : { kind: 'review', label: `Invited · ${sentText(daysSince(row.startedAt, now))}` },
      nextDue: null,
      diet: null,
      training: null,
      nutrition: null,
      lastCheckIn: null,
      tags: [],
      invitation: { email: row.email, expired, expiryLabel: `${expired ? 'Expired' : 'Expires'} ${dayMonth(row.expiresAt)}` },
    }
  }

  const base = {
    id: row.userId,
    startedAt: row.startedAt,
    name: row.name ?? 'Unnamed client',
    coachUserId: row.coach?.userId ?? null,
    coach,
    goal: row.goal ?? 'No goal set',
    tone: toneFor(row.userId),
    diet: null, // diet plans are not built yet
    lastCheckIn: null, // check-ins are not tracked yet
    tags: row.tags.map((t) => t.name),
    archived: row.status === 'archived',
    coachEmail: row.coach?.email,
    archivedAt: row.archivedAt ?? undefined,
    timeZone: row.timeZone ?? undefined,
    referredBy: row.referredBy ?? undefined,
  }
  const c = row.compliance
  if (!c) {
    // an archived client is not measured; an older server may not send the numbers at all
    return { ...base, touchpointDone: null, streak: null, status: { kind: 'none', label: row.status === 'archived' ? 'Archived' : 'Active' }, nextDue: null, training: null, nutrition: null }
  }
  return {
    ...base,
    // the ring is green when this week's touchpoint goal is met (or, with no goal, when anything was done)
    touchpointDone: c.touchpoints === null ? null : (c.touchpoints.met ?? c.touchpoints.thisWeek > 0),
    streak: c.streak === null ? null : c.streak.current,
    bestStreak: c.streak === null ? null : c.streak.best,
    status: statusPill(c, row.needs ?? []),
    nextDue: nextPill(c),
    training: adherence(c.training, 'no plan'),
    nutrition: adherence(c.nutrition, 'nothing counted yet'),
  }
}
