import { z } from 'zod'
import { dayDiff, type Day } from '../compliance/dates.ts'
import type { PeriodRange } from '../compliance/period.ts'
import { ApiError } from '../errors.ts'

// The Dashboard's date range (CW-ADR-054): `from` and `to`, both "YYYY-MM-DD" days in the gym's time zone, both
// included. Sent together or not at all; at most a year and a bit, so one request never reads unbounded history.

export const MAX_RANGE_DAYS = 366

export const rangeFields = { from: z.iso.date().optional(), to: z.iso.date().optional() }

/** The range a request asked for, or null when it asked for none. A half range, or one the wrong way round, is refused. */
export function rangeOf(q: { from?: Day | undefined; to?: Day | undefined }): PeriodRange | null {
  if (q.from === undefined && q.to === undefined) return null
  if (q.from === undefined || q.to === undefined) throw new ApiError('VALIDATION_FAILED')
  if (q.from > q.to || dayDiff(q.to, q.from) + 1 > MAX_RANGE_DAYS) throw new ApiError('VALIDATION_FAILED')
  return { start: q.from, end: q.to }
}
