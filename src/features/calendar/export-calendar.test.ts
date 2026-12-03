import { describe, expect, it } from 'vitest'

import type { CalendarActivity, Habit } from '@/lib/api'
import { shownStatus } from './calendar-weeks'
import { calendarCsv, rangeProblem } from './export-calendar'

const activity = (over: Partial<CalendarActivity>): CalendarActivity => ({
  id: 'a',
  day: '2026-12-01',
  type: 'workout',
  position: 0,
  title: 'Upper A',
  status: 'planned',
  movedFromDay: null,
  coachNote: null,
  trainingId: null,
  commentCount: 0,
  state: 'published',
  exercises: [],
  ...over,
})

const lines = (csv: string) => csv.slice(1).trim().split('\r\n') // the first character is the byte-order mark

describe('shownStatus', () => {
  it('shows a past entry the client never marked as missed, but not a rest day, today or the future', () => {
    expect(shownStatus(activity({}), true)).toBe('missed')
    expect(shownStatus(activity({ type: 'meal' }), true)).toBe('missed')
    expect(shownStatus(activity({ type: 'rest' }), true)).toBe('planned')
    expect(shownStatus(activity({}), false)).toBe('planned')
    expect(shownStatus(activity({ status: 'done' }), true)).toBe('done')
  })
})

describe('calendarCsv', () => {
  const habit: Habit = {
    id: 'h1',
    name: 'Water',
    note: null,
    targetValue: 3,
    unit: 'L',
    tolerance: 0,
    repeatRule: 'daily',
  } as Habit

  it('has fixed columns and one row per entry in date order, with the status words of the cards', () => {
    const csv = calendarCsv({
      from: '2026-12-01',
      to: '2026-12-03',
      today: '2026-12-03',
      activities: [
        activity({ id: 'c', day: '2026-12-03', title: 'Full-Body', commentCount: 2 }),
        activity({
          id: 'b',
          day: '2026-12-01',
          exercises: [
            { id: 'x', label: 'A1', block: 'main', name: 'Bench Press', supersetGroup: null, setCount: 3, reps: 8, weightKg: 20 },
          ] as CalendarActivity['exercises'],
        }),
        activity({ id: 'd', day: '2026-12-02', status: 'done' }),
        activity({ id: 'out', day: '2026-12-09' }),
      ],
      habits: [{ habit, entry: { habitId: 'h1', day: '2026-12-01', value: 2.2, status: 'under' } }],
    })
    const rows = lines(csv)
    expect(rows[0]).toBe('"Date","Day","Type","Title","Status","Details","Comments","Coach note"')
    expect(rows).toHaveLength(5)
    expect(rows[1]).toContain('"2026-12-01","TUE","Workout","Upper A","Missed","A1 Bench Press 3 × 8 @ 20 kg"')
    expect(rows[2]).toContain('"Habit","Water","Under","2.2 of 3 L"')
    expect(rows[3]).toContain('"Done"')
    expect(rows[4]).toContain('"Due today"')
    expect(rows[4]).toContain('"2"')
  })

  it('writes a cell that starts like a formula with a leading apostrophe', () => {
    const csv = calendarCsv({
      from: '2026-12-01',
      to: '2026-12-01',
      today: '2026-12-03',
      activities: [activity({ title: '=SUM(A1)' })],
      habits: [],
    })
    expect(lines(csv)[1]).toContain(`"'=SUM(A1)"`)
  })
})

describe('rangeProblem', () => {
  it('accepts a sensible range and explains the others', () => {
    expect(rangeProblem('2026-12-01', '2026-12-07')).toBeNull()
    expect(rangeProblem('', '2026-12-07')).toMatch(/both days/)
    expect(rangeProblem('2026-12-07', '2026-12-01')).toMatch(/before/)
    expect(rangeProblem('2025-01-01', '2026-12-01')).toMatch(/at most/)
  })
})
