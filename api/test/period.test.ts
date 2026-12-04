import { describe, expect, it } from 'vitest'
import { dayStartInstant, periodRange } from '../src/compliance/period.ts'

describe('periodRange (CW-ADR-054)', () => {
  // Friday 4 Dec 2026
  it('today is the one day', () => {
    expect(periodRange('today', '2026-12-04', 1)).toEqual({ start: '2026-12-04', end: '2026-12-04' })
  })
  it('the week starts on the gym week-start day', () => {
    expect(periodRange('week', '2026-12-04', 1)).toEqual({ start: '2026-11-30', end: '2026-12-06' })
    expect(periodRange('week', '2026-12-04', 0)).toEqual({ start: '2026-11-29', end: '2026-12-05' })
  })
  it('the month and the year are the calendar ones, including a leap February', () => {
    expect(periodRange('month', '2026-12-04', 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(periodRange('month', '2028-02-10', 1)).toEqual({ start: '2028-02-01', end: '2028-02-29' })
    expect(periodRange('year', '2026-12-04', 1)).toEqual({ start: '2026-01-01', end: '2026-12-31' })
  })
})

describe('dayStartInstant', () => {
  it('is 00:00 local: 18:30 UTC the evening before in India', () => {
    expect(dayStartInstant('2026-12-04', 'Asia/Kolkata').toISOString()).toBe('2026-12-03T18:30:00.000Z')
    expect(dayStartInstant('2026-12-04', 'UTC').toISOString()).toBe('2026-12-04T00:00:00.000Z')
  })
})
