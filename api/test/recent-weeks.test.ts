import { describe, expect, it } from 'vitest'
import { recentWeeks, recentWeeksStart } from '../src/compliance/recent-weeks.ts'
import type { Activity } from '../src/compliance/status.ts'

// The expanded Needs-attention row (D09.3 spec 5.7): the last 4 gym weeks and this week's workouts.
// 2026-12-03 is a Thursday; the gym week starts on Monday (1).
const asOf = '2026-12-03'
const w = (day: string, status: Activity['status']): Activity => ({ day, type: 'workout', status })

describe('recent weeks', () => {
  it('starts on the gym week 3 weeks before the current one and has 28 days', () => {
    expect(recentWeeksStart(asOf, 1)).toBe('2026-11-09')
    expect(recentWeeksStart(asOf, 0)).toBe('2026-11-08') // a Sunday week
    const r = recentWeeks([], asOf, 1)
    expect(r.days).toHaveLength(28)
    expect(r.days[0]?.day).toBe('2026-11-09')
    expect(r.days[27]?.day).toBe('2026-12-06')
  })

  it('marks done, missed, due as missed, rest, today and coming days', () => {
    const r = recentWeeks(
      [
        w('2026-11-30', 'done'),
        w('2026-12-01', 'missed'),
        w('2026-12-02', 'planned'), // its day ended without a mark: due, shown as missed
        w('2026-12-03', 'planned'), // today, not done yet
        w('2026-12-05', 'planned'),
        { day: '2026-11-29', type: 'meal', status: 'done' }, // not a workout: a rest day
      ],
      asOf,
      1,
    )
    const mark = (day: string) => r.days.find((d) => d.day === day)
    expect(mark('2026-11-29')).toEqual({ day: '2026-11-29', mark: 'rest', today: false })
    expect(mark('2026-11-30')?.mark).toBe('done')
    expect(mark('2026-12-01')?.mark).toBe('missed')
    expect(mark('2026-12-02')?.mark).toBe('missed')
    expect(mark('2026-12-03')).toEqual({ day: '2026-12-03', mark: 'coming', today: true })
    expect(mark('2026-12-04')?.mark).toBe('coming')
    expect(r.days.filter((d) => d.today)).toHaveLength(1)
  })

  it('a day is done only when every workout of it is done; today done shows done', () => {
    const r = recentWeeks([w('2026-12-02', 'done'), w('2026-12-02', 'missed'), w('2026-12-03', 'done')], asOf, 1)
    expect(r.days.find((d) => d.day === '2026-12-02')?.mark).toBe('missed')
    expect(r.days.find((d) => d.day === '2026-12-03')).toEqual({ day: '2026-12-03', mark: 'done', today: true })
  })

  it('this week counts every workout of the gym week, upcoming ones too, and the done ones', () => {
    const r = recentWeeks(
      [w('2026-11-29', 'done'), w('2026-11-30', 'done'), w('2026-12-01', 'missed'), w('2026-12-03', 'done'), w('2026-12-06', 'planned')],
      asOf,
      1,
    )
    expect(r.thisWeek).toEqual({ done: 2, planned: 4 }) // 29 Nov is last week
  })
})
