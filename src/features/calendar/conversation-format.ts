// Small text helpers of the workout conversation (task D07.2, board "02c").

const ZONE = 'Asia/Kolkata' // the gym's time zone unless it sets another (CLAUDE.md)
const DAY_MS = 86_400_000

/** "Mon 6:40 pm" within the last week, "12 Nov, 6:40 pm" before that, in the gym's time zone. */
export function whenText(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  const time = at
    .toLocaleTimeString('en-GB', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hour12: true })
    .toLowerCase()
  if (now.getTime() - at.getTime() < 6 * DAY_MS) {
    const weekday = at.toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'short' })
    return `${weekday} ${time}`
  }
  const date = at.toLocaleDateString('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short' })
  return `${date}, ${time}`
}

/** "Neha Kapoor" → "NK"; one name → its first two letters; nothing → "?". */
export function initials(name: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return (parts[0] as string).slice(0, 2).toUpperCase()
  return `${(parts[0] as string)[0]}${(parts[parts.length - 1] as string)[0]}`.toUpperCase()
}
