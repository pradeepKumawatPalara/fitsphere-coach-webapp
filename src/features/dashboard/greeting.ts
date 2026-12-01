/** Default when the person has not chosen a time zone (CLAUDE.md: display in the gym's time zone). */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

/** "Good morning" before noon, "Good afternoon" until 5 pm, then "Good evening", in the given time zone. */
export function greetingFor(now: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now))
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/** The date line above the greeting, as in the design: "Wednesday · 25 Nov". */
export function dateLineFor(now: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...options, timeZone }).format(now)
  return `${part({ weekday: 'long' })} · ${part({ day: 'numeric', month: 'short' })}`
}

/** First word of the saved name, or null when none is saved. */
export function firstName(displayName: string | null | undefined): string | null {
  const first = displayName?.trim().split(/\s+/)[0]
  return first ? first : null
}
