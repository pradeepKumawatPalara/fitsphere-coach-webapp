import type { CalendarActivity, Plan } from '@/lib/api'
import { addDays, buildWeeks, dayName, exerciseDetail, mondayOf, weekRange } from './calendar-weeks'

const activity = (over: Partial<CalendarActivity> & { id: string; day: string }): CalendarActivity => ({
  type: 'workout',
  position: 0,
  state: 'published',
  title: 'Upper A',
  status: 'planned',
  movedFromDay: null,
  coachNote: null,
  trainingId: null,
  commentCount: 0,
  exercises: [],
  ...over,
})

describe('calendar dates', () => {
  it('finds the Monday of any day, Sunday included', () => {
    expect(mondayOf('2026-11-27')).toBe('2026-11-23') // Friday
    expect(mondayOf('2026-11-23')).toBe('2026-11-23') // Monday
    expect(mondayOf('2026-11-29')).toBe('2026-11-23') // Sunday
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  })

  it('writes the week range, with the year only where it differs from today', () => {
    expect(weekRange('2026-11-23', '2026-11-27')).toBe('23 – 29 Nov')
    expect(weekRange('2026-11-30', '2026-11-27')).toBe('30 Nov – 6 Dec')
    expect(weekRange('2026-12-28', '2026-11-27')).toBe('28 Dec 2026 – 3 Jan 2027')
    expect(weekRange('2027-01-04', '2026-11-27')).toBe('4 – 10 Jan 2027')
  })

  it('names a day for a screen reader', () => {
    expect(dayName('2026-11-27')).toBe('FRI 27 Nov')
  })
})

describe('exerciseDetail', () => {
  it('shows sets, reps and weight, and says when sets differ', () => {
    expect(exerciseDetail({ setCount: 4, reps: 8, weightKg: 60 })).toBe('4 × 8 @ 60 kg')
    expect(exerciseDetail({ setCount: 3, reps: null, weightKg: null })).toBe('3 × varies')
    expect(exerciseDetail({ setCount: 0, reps: null, weightKg: null })).toBe('No sets yet')
  })
})

describe('buildWeeks', () => {
  const today = '2026-11-27' // Friday, week of 23 Nov
  const trainings = [{ id: 't1', programName: 'Fat loss block', startDate: '2026-11-09' }]
  const activities = [
    activity({ id: 'a', day: '2026-11-16', status: 'done', trainingId: 't1' }),
    activity({ id: 'b', day: '2026-11-18', status: 'missed', trainingId: 't1' }),
    activity({ id: 'c', day: '2026-11-23', status: 'done', trainingId: 't1' }),
    activity({ id: 'd', day: '2026-11-24', status: 'missed', trainingId: 't1' }),
    activity({ id: 'e', day: '2026-11-27', trainingId: 't1' }),
    activity({ id: 'f', day: '2026-11-28', trainingId: 't1' }),
    activity({ id: 'g', day: '2026-12-01' }),
    activity({ id: 'h', day: '2026-12-02', type: 'meal', title: 'Lunch' }),
  ]
  // plans draw the orange line, the plan tag and the day notes (D08.1): this one runs 9 Nov to 24 Nov
  const plans: Plan[] = [
    {
      id: 'p1',
      startDate: '2026-11-09',
      endDate: '2026-11-24',
      lengthValue: 16,
      lengthUnit: 'days',
      days: 16,
      priorities: ['Single-arm push'],
      dailyNotes: { mon: 'Tempo squats 3-1-1' },
      status: 'completed',
    },
  ]
  const weeks = buildWeeks({ firstMonday: '2026-11-16', count: 4, today, activities, trainings, plans })

  it('gives a past week "x of y done" with a bar that is red under half, and the plan tag by week number', () => {
    expect(weeks[0]).toMatchObject({
      range: '16 – 22 Nov',
      isCurrent: false,
      summary: '1 of 2 done',
      program: 'Fat loss block · week 2',
      planTag: 'Plan · week 2',
    })
    expect(weeks[0]?.progress).toEqual({ percent: 50, tone: 'warn' })
  })

  it('gives this week done, missed and still to go, and marks today and the past', () => {
    const week = weeks[1]
    expect(week).toMatchObject({
      isCurrent: true,
      summary: '1 done · 1 missed · 2 to go',
      program: 'Fat loss block · week 3',
    })
    expect(week?.progress).toEqual({ percent: 25, tone: 'now' })
    expect(week?.days.map((d) => [d.isToday, d.isPast])).toEqual([
      [false, true],
      [false, true],
      [false, true],
      [false, true],
      [true, false],
      [false, false],
      [false, false],
    ])
    expect(week?.days[0]?.inPlan).toBe(true)
    expect(week?.days[2]?.inPlan).toBe(false)
  })

  it('gives each planned day the note of its weekday, repeating every week, and only plan days get it', () => {
    // the plan starts on Mon 16 Nov and ends on Wed 25 Nov: in the week of 23 Nov, Monday to Wednesday are planned
    const week = buildWeeks({
      firstMonday: '2026-11-23',
      count: 1,
      today,
      activities: [],
      trainings: [],
      plans: [{ ...(plans[0] as Plan), startDate: '2026-11-16', endDate: '2026-11-25' }],
    })[0]
    expect(week?.days.map((d) => d.inPlan)).toEqual([true, true, true, false, false, false, false])
    // the plan's Monday note, a week after the plan began; the other days have none
    expect(week?.days.map((d) => d.planNote)).toEqual(['Tempo squats 3-1-1', null, null, null, null, null, null])
    expect(week?.planTag).toBe('Plan · week 2')
    // a day outside the plan gets no note even on a Monday
    const after = buildWeeks({
      firstMonday: '2026-11-30',
      count: 1,
      today,
      activities: [],
      trainings: [],
      plans: [{ ...(plans[0] as Plan), startDate: '2026-11-16', endDate: '2026-11-25' }],
    })[0]
    expect(after?.days[0]?.planNote).toBeNull()
    expect(after?.planTag).toBeNull()
  })

  it('draws no orange line and no plan tag for a program alone: only a plan does (CW-D-47)', () => {
    const [week] = buildWeeks({ firstMonday: '2026-11-23', count: 1, today, activities, trainings, plans: [] })
    expect(week?.program).toBe('Fat loss block · week 3')
    expect(week?.planTag).toBeNull()
    expect(week?.days.some((d) => d.inPlan)).toBe(false)
  })

  it('counts only workouts, says "planned" for the weeks ahead and shows no bar there', () => {
    expect(weeks[2]).toMatchObject({
      summary: '1 workout planned',
      progress: null,
      program: null,
      planTag: null,
    })
    expect(weeks[3]).toMatchObject({ summary: 'Nothing planned', progress: null })
  })

  it('has a full bar in green when every workout of a past week is done', () => {
    const [week] = buildWeeks({
      firstMonday: '2026-11-16',
      count: 1,
      today,
      activities: [activity({ id: 'x', day: '2026-11-17', status: 'done' })],
      trainings: [],
    })
    expect(week?.progress).toEqual({ percent: 100, tone: 'ok' })
  })
})
