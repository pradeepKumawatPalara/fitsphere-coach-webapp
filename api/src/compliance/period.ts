import { addDays, weekStart, type Day } from './dates.ts'

// The Dashboard's period filter (Today / Week / Month / Year, CW-ADR-054). A period is a calendar period that
// contains today in the person's time zone: the week starts on the gym's week-start day, the month on the 1st
// and the year on 1 January. Pure: no database, no clock.

export const PERIODS = ['today', 'week', 'month', 'year'] as const
export type Period = (typeof PERIODS)[number]

/** The first and last day of the period that contains `asOf`. The last day may still be in the future. */
export type PeriodRange = { start: Day; end: Day }

export function periodRange(period: Period, asOf: Day, weekResetDay: number): PeriodRange {
  const [y, m] = asOf.split('-').map(Number) as [number, number]
  switch (period) {
    case 'today':
      return { start: asOf, end: asOf }
    case 'week': {
      const start = weekStart(asOf, weekResetDay)
      return { start, end: addDays(start, 6) }
    }
    case 'month': {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
      const mm = String(m).padStart(2, '0')
      return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` }
    }
    case 'year':
      return { start: `${y}-01-01`, end: `${y}-12-31` }
  }
}

/** The instant a calendar day begins (00:00) in a time zone, for cutting an instant-based list at a period start. */
export function dayStartInstant(day: Day, timeZone: string): Date {
  const guess = Date.parse(`${day}T00:00:00Z`)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(guess))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const local = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
  return new Date(guess - (local - guess))
}
