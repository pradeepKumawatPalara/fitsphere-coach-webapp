import type { Plan } from '@/lib/api'
import {
  endOf,
  lengthFor,
  notesFilled,
  parsePriorities,
  planNoteOn,
  planOn,
  planProgress,
  planRange,
  planWeek,
  prioritiesText,
  weekdayKey,
} from './plan-helpers'

// D08.1: which plan covers a day, the note it gives that weekday, and the words of the list and the form.

const plan = (over: Partial<Plan> = {}): Plan => ({
  id: 'p1',
  startDate: '2026-11-23',
  endDate: '2026-12-20',
  lengthValue: 4,
  lengthUnit: 'weeks',
  days: 28,
  priorities: ['Single-arm push', 'Slow tempo on squats'],
  dailyNotes: { mon: 'Tempo squats 3-1-1', fri: 'Walk 8,000 steps' },
  status: 'current',
  ...over,
})

describe('plan helpers', () => {
  it('finds the plan that covers a day, including its first and last day', () => {
    const plans = [plan(), plan({ id: 'p2', startDate: '2027-01-04', endDate: '2027-01-10', days: 7 })]
    expect(planOn(plans, '2026-11-22')).toBeNull()
    expect(planOn(plans, '2026-11-23')?.id).toBe('p1')
    expect(planOn(plans, '2026-12-20')?.id).toBe('p1')
    expect(planOn(plans, '2026-12-21')).toBeNull()
    expect(planOn(plans, '2027-01-05')?.id).toBe('p2')
  })

  it('names the weekday of a day', () => {
    expect(weekdayKey('2026-11-23')).toBe('mon')
    expect(weekdayKey('2026-11-29')).toBe('sun')
    expect(weekdayKey('2026-12-01')).toBe('tue')
  })

  it("gives the note of the day's weekday, and none where the weekday has no note", () => {
    expect(planNoteOn(plan(), '2026-11-23')).toBe('Tempo squats 3-1-1')
    expect(planNoteOn(plan(), '2026-12-14')).toBe('Tempo squats 3-1-1') // repeats every week
    expect(planNoteOn(plan(), '2026-11-24')).toBeNull()
    expect(planNoteOn(plan({ dailyNotes: { tue: '   ' } }), '2026-11-24')).toBeNull()
  })

  it('counts the week of the plan from its start day', () => {
    expect(planWeek(plan(), '2026-11-23')).toBe(1)
    expect(planWeek(plan(), '2026-11-29')).toBe(1)
    expect(planWeek(plan(), '2026-11-30')).toBe(2)
    expect(planWeek(plan(), '2026-12-20')).toBe(4)
    // a plan that starts mid-week counts from its own start day
    expect(planWeek(plan({ startDate: '2026-11-25' }), '2026-12-01')).toBe(1)
    expect(planWeek(plan({ startDate: '2026-11-25' }), '2026-12-02')).toBe(2)
  })

  it('words the range, with the year only where it matters', () => {
    expect(planRange(plan())).toBe('23 Nov – 20 Dec 2026')
    expect(planRange(plan({ startDate: '2026-12-21', endDate: '2027-01-03' }))).toBe(
      '21 Dec 2026 – 3 Jan 2027',
    )
  })

  it('words the progress of a current, an upcoming and a completed plan', () => {
    expect(planProgress(plan(), '2026-11-27')).toBe('day 5 of 28')
    expect(planProgress(plan({ status: 'upcoming' }), '2026-11-01')).toBe('starts 23 Nov')
    expect(planProgress(plan({ status: 'completed' }), '2027-02-01')).toBe('ended 20 Dec')
  })

  it('counts the weekdays that have a note', () => {
    expect(notesFilled(plan())).toBe(2)
    expect(notesFilled(plan({ dailyNotes: {} }))).toBe(0)
    expect(notesFilled(plan({ dailyNotes: { sat: ' ', sun: 'Rest' } }))).toBe(1)
  })

  it('turns priorities into text and back, dropping empty ones', () => {
    expect(prioritiesText(['A', 'B c'])).toBe('A, B c')
    expect(parsePriorities(' A ,, B c , ')).toEqual(['A', 'B c'])
    expect(parsePriorities('')).toEqual([])
  })

  it('works the end day out from the length, counting the start day', () => {
    expect(endOf('2026-11-25', 28, 'days')).toBe('2026-12-22') // the board's example
    expect(endOf('2026-11-23', 4, 'weeks')).toBe('2026-12-20')
    expect(endOf('2026-11-23', 1, 'days')).toBe('2026-11-23')
  })

  it('works the length out from an end day: whole weeks stay in weeks, anything else becomes days', () => {
    expect(lengthFor('2026-11-23', '2026-12-20', 'weeks')).toEqual({
      value: 4,
      unit: 'weeks',
      switched: false,
    })
    expect(lengthFor('2026-11-23', '2026-12-22', 'weeks')).toEqual({
      value: 30,
      unit: 'days',
      switched: true,
    })
    expect(lengthFor('2026-11-23', '2026-12-20', 'days')).toEqual({
      value: 28,
      unit: 'days',
      switched: false,
    })
    expect(lengthFor('2026-11-23', '2026-11-22', 'days')).toBeNull() // before the start
    expect(lengthFor('2026-11-23', '2027-11-23', 'days')).toBeNull() // 366 days
    expect(lengthFor('2026-11-23', '2027-11-22', 'days')).toEqual({
      value: 365,
      unit: 'days',
      switched: false,
    })
  })
})
