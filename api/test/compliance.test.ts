import { describe, expect, it } from 'vitest'
import { addDays, dayDiff, eachDay, percent, toDay, weekStart, windowStart } from '../src/compliance/dates.ts'
import { dueWorkouts } from '../src/compliance/due.ts'
import { compareUrgency, needsOf, overviewOf, urgencyFrom, type TileFacts, type Urgency } from '../src/compliance/needs.ts'
import { nextDue } from '../src/compliance/next-due.ts'
import { dayOnTrack, nutritionPercent, type NutritionDay, type Target } from '../src/compliance/nutrition.ts'
import { effectiveStatus, type Activity } from '../src/compliance/status.ts'
import { streak } from '../src/compliance/streak.ts'
import { buildSummary, type SummaryInput } from '../src/compliance/summary.ts'
import { isTouchpointAction, touchpoints, type TouchEvent } from '../src/compliance/touchpoints.ts'
import { trainingPercent } from '../src/compliance/training.ts'

// Spec D04.1 section 7 (AC-CMP-01 to 15, 19 to 23). Fixed dates and time zones; synthetic data only.
// The calendar of the examples: Mon 23, Tue 24, Wed 25, Thu 26, Fri 27, Sat 28, Sun 29 November 2026.
const FRI = '2026-11-27'
const SUN = '2026-11-29'
const JOINED_LONG_AGO = '2026-01-01'

const work = (day: string, status: Activity['status'] = 'planned', position = 0, title: string | null = null): Activity => ({ day, type: 'workout', status, position, title })
const rest = (day: string): Activity => ({ day, type: 'rest', status: 'planned' })
const meal = (day: string, position = 0, title: string | null = null): Activity => ({ day, type: 'meal', status: 'planned', position, title })
const log = (day: string, kcal: number, proteinG = 0, meals = 1): NutritionDay => ({ day, meals, kcal, proteinG })
const kcalTarget = (value: number, setOn = '2026-01-01'): Target => ({ kind: 'calories', setOn, value })
const proteinTarget = (value: number, setOn = '2026-01-01'): Target => ({ kind: 'protein', setOn, value })

describe('days and weeks', () => {
  it('moves by whole days across month ends, years and leap days', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(dayDiff('2026-11-27', '2026-11-20')).toBe(7)
    expect(eachDay('2026-11-27', '2026-11-29')).toEqual(['2026-11-27', '2026-11-28', '2026-11-29'])
    expect(eachDay('2026-11-29', '2026-11-27')).toEqual([])
  })

  it('refuses text that is not a real day', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '27-11-2026', '', '2026-11-27T10:00:00Z']) expect(() => addDays(bad, 1), bad).toThrow(RangeError)
  })

  it('finds the start of a week for any week start day', () => {
    expect(weekStart(FRI, 1)).toBe('2026-11-23') // Monday start
    expect(weekStart('2026-11-23', 1)).toBe('2026-11-23')
    expect(weekStart(SUN, 1)).toBe('2026-11-23')
    expect(weekStart(FRI, 0)).toBe('2026-11-22') // Sunday start
    expect(weekStart(FRI, 5)).toBe(FRI)
    expect(weekStart('2026-11-26', 5)).toBe('2026-11-20')
  })

  it('never reaches before the day the client joined or their first plan item, and does not pad a short window', () => {
    expect(windowStart(FRI, 7, JOINED_LONG_AGO)).toBe('2026-11-21')
    expect(windowStart(FRI, 7, '2026-11-24')).toBe('2026-11-24')
    expect(windowStart(FRI, 7, JOINED_LONG_AGO, '2026-11-25')).toBe('2026-11-25')
    expect(windowStart(FRI, 30, JOINED_LONG_AGO, null)).toBe('2026-10-29')
  })

  it('rounds half up to a whole number, and has no number for nothing', () => {
    expect(percent(1, 2)).toBe(50)
    expect(percent(1, 8)).toBe(13) // 12.5
    expect(percent(3, 7)).toBe(43) // 42.86
    expect(percent(4, 7)).toBe(57) // 57.14
    expect(percent(0, 5)).toBe(0)
    expect(percent(5, 5)).toBe(100)
    expect(percent(0, 0)).toBeNull()
  })

  it('AC-CMP-15: days follow the time zone, not UTC', () => {
    const instant = '2026-11-26T20:00:00Z'
    expect(toDay(instant, 'UTC')).toBe('2026-11-26')
    expect(toDay(instant, 'Asia/Kolkata')).toBe('2026-11-27') // 01:30 the next day
    // a zone with daylight saving: the clocks go forward on 8 March 2026, the day is still the local one
    expect(toDay('2026-03-09T03:59:00Z', 'America/New_York')).toBe('2026-03-08')
    expect(toDay('2026-03-09T04:00:00Z', 'America/New_York')).toBe('2026-03-09')
    expect(toDay('2026-11-01T05:30:00Z', 'America/New_York')).toBe('2026-11-01') // clocks go back that day
    expect(() => toDay('not a date', 'UTC')).toThrow(RangeError)
  })
})

describe('effective status', () => {
  it('AC-CMP-02: an unmarked workout is planned today and later, and due once its day has ended', () => {
    expect(effectiveStatus({ day: FRI, status: 'planned' }, FRI)).toBe('planned')
    expect(effectiveStatus({ day: '2026-11-28', status: 'planned' }, FRI)).toBe('planned')
    expect(effectiveStatus({ day: '2026-11-26', status: 'planned' }, FRI)).toBe('due')
    expect(effectiveStatus({ day: '2026-11-26', status: 'planned' }, '2026-11-27')).toBe('due')
  })

  it('keeps what the client marked, on the day or later', () => {
    expect(effectiveStatus({ day: '2026-11-20', status: 'done' }, FRI)).toBe('done')
    expect(effectiveStatus({ day: '2026-11-20', status: 'missed' }, FRI)).toBe('missed')
    expect(effectiveStatus({ day: FRI, status: 'done' }, FRI)).toBe('done')
  })
})

describe('training %', () => {
  // five past workouts (3 done, 1 marked missed, 1 left unmarked, so due) and one planned for today
  const week = (dueIsDone = false): Activity[] => [
    work('2026-11-21', 'done'),
    work('2026-11-22', 'done'),
    work('2026-11-23', 'missed'),
    work('2026-11-24', dueIsDone ? 'done' : 'planned'),
    work('2026-11-25', 'done'),
    work(FRI, 'planned'),
  ]

  it('AC-CMP-01: counts done, missed and due, ignores today until done, and a late mark raises it', () => {
    expect(trainingPercent(week(), FRI, 7, JOINED_LONG_AGO)).toBe(60)
    expect(trainingPercent(week(true), FRI, 7, JOINED_LONG_AGO)).toBe(80)
    // today's workout, once done, counts: 4 done of 6
    expect(trainingPercent([...week().slice(0, 5), work(FRI, 'done')], FRI, 7, JOINED_LONG_AGO)).toBe(67)
  })

  it('does not count today as missed even when the client marked it missed', () => {
    expect(trainingPercent([work('2026-11-25', 'done'), work(FRI, 'missed')], FRI, 7, JOINED_LONG_AGO)).toBe(100)
  })

  it('AC-CMP-03: no workout planned in the window gives null, not 0', () => {
    expect(trainingPercent([], FRI, 7, JOINED_LONG_AGO)).toBeNull()
    expect(trainingPercent([rest('2026-11-25'), meal('2026-11-25')], FRI, 7, JOINED_LONG_AGO)).toBeNull()
    expect(trainingPercent([work('2026-12-05')], FRI, 7, JOINED_LONG_AGO)).toBeNull() // only in the future
    expect(trainingPercent([work(FRI)], FRI, 7, JOINED_LONG_AGO)).toBeNull() // only today, not done
  })

  it('AC-CMP-04: a client who joined 3 days ago is measured over those 3 days only', () => {
    const a = [work('2026-11-20', 'missed'), work('2026-11-24', 'done'), work('2026-11-25', 'done'), work('2026-11-26', 'missed')]
    expect(trainingPercent(a, FRI, 30, '2026-11-24')).toBe(67)
    expect(trainingPercent(a, FRI, 30, '2026-11-20')).toBe(50)
  })

  it('never reaches before the first plan item, and includes the window edge', () => {
    const a = [work('2026-11-21', 'missed'), work('2026-11-22', 'done')]
    expect(trainingPercent(a, FRI, 7, JOINED_LONG_AGO)).toBe(50) // 21 is the first day of the 7-day window
    expect(trainingPercent(a, FRI, 6, JOINED_LONG_AGO)).toBe(100) // a 6-day window starts on 22
    expect(trainingPercent(a, FRI, 7, JOINED_LONG_AGO, '2026-11-22')).toBe(100) // only a part was loaded
  })

  it('AC-CMP-19, AC-CMP-20: an unmarked workout stays due and is never made missed; the client mark wins at once', () => {
    const old = work('2025-12-01')
    expect(effectiveStatus(old, FRI)).toBe('due')
    expect(dueWorkouts([old], FRI)).toEqual({ count: 1, oldestDay: '2025-12-01' })
    expect(trainingPercent([work('2026-11-25', 'done'), work('2026-11-26')], FRI, 7, JOINED_LONG_AGO)).toBe(50)
    expect(trainingPercent([work('2026-11-25', 'done'), work('2026-11-26', 'missed')], FRI, 7, JOINED_LONG_AGO)).toBe(50)
    expect(trainingPercent([work('2026-11-25', 'done'), work('2026-11-26', 'done')], FRI, 7, JOINED_LONG_AGO)).toBe(100)
  })
})

describe('nutrition %', () => {
  // the example of AC-CMP-05: a 2,000 kcal target; four days in the band (1,700 and 2,300 are its edges),
  // one at 3,100, two with nothing logged; today is one of the on-track days
  const week: NutritionDay[] = [log(FRI, 1800), log('2026-11-26', 1700), log('2026-11-25', 2300), log('2026-11-24', 2000), log('2026-11-23', 3100)]

  it('AC-CMP-05: on-track days over counted days, with the band edges counted as on track', () => {
    expect(nutritionPercent(week, [kcalTarget(2000)], FRI, 7, JOINED_LONG_AGO)).toBe(57)
    expect(dayOnTrack(log(FRI, 1699), [kcalTarget(2000)], FRI)).toBe(false)
    expect(dayOnTrack(log(FRI, 2301), [kcalTarget(2000)], FRI)).toBe(false)
    expect(dayOnTrack(log(FRI, 1700), [kcalTarget(2000)], FRI)).toBe(true)
    expect(dayOnTrack(log(FRI, 2300), [kcalTarget(2000)], FRI)).toBe(true)
  })

  it('does not count today against the client when it is not on track yet', () => {
    // today empty: the six days before it are counted, 3 of them on track
    const noToday = week.filter((l) => l.day !== FRI)
    expect(nutritionPercent(noToday, [kcalTarget(2000)], FRI, 7, JOINED_LONG_AGO)).toBe(50)
  })

  it('AC-CMP-06: with no calorie or protein target, one logged meal makes the day on track', () => {
    expect(dayOnTrack(log(FRI, 100), [], FRI)).toBe(true)
    expect(dayOnTrack(log(FRI, 9000), [], FRI)).toBe(true)
    expect(dayOnTrack(log(FRI, 2000, 0, 0), [], FRI)).toBe(false) // nothing logged
    expect(dayOnTrack(undefined, [], FRI)).toBe(false)
  })

  it('AC-CMP-23: protein must reach 85 % of its target, and more is never a failure', () => {
    // the AC-CMP-05 week with a 150 g target (127.5 g needed): 3 of the 4 in-band days reach it
    const withProtein = [log(FRI, 1800, 130), log('2026-11-26', 1700, 127.5), log('2026-11-25', 2300, 127), log('2026-11-24', 2000, 200), log('2026-11-23', 3100, 150)]
    expect(nutritionPercent(withProtein, [kcalTarget(2000), proteinTarget(150)], FRI, 7, JOINED_LONG_AGO)).toBe(43)
    // only a protein target: calories are not checked
    expect(dayOnTrack(log(FRI, 5000, 130), [proteinTarget(150)], FRI)).toBe(true)
    expect(dayOnTrack(log(FRI, 1800, 100), [proteinTarget(150)], FRI)).toBe(false)
    expect(dayOnTrack(log(FRI, 1800, 900), [kcalTarget(2000), proteinTarget(150)], FRI)).toBe(true)
  })

  it('uses the target that was set on or before each day', () => {
    const targets = [kcalTarget(2000, '2026-11-01'), kcalTarget(3000, '2026-11-26')]
    expect(dayOnTrack(log('2026-11-25', 2000), targets, '2026-11-25')).toBe(true)
    expect(dayOnTrack(log('2026-11-25', 3000), targets, '2026-11-25')).toBe(false)
    expect(dayOnTrack(log('2026-11-26', 3000), targets, '2026-11-26')).toBe(true) // the new target applies on its own day
    expect(dayOnTrack(log('2026-10-31', 100), targets, '2026-10-31')).toBe(true) // no target yet, so only the meal matters
  })

  it('AC-CMP-04: a client who joined 2 days ago is measured over those days, and a client who joined today has no number yet', () => {
    expect(nutritionPercent([log(FRI, 100), log('2026-11-26', 100)], [], FRI, 30, '2026-11-25')).toBe(67) // 25 empty, 26 and 27 logged
    expect(nutritionPercent([], [], FRI, 30, FRI)).toBeNull() // today only, and not on track
    expect(nutritionPercent([log(FRI, 100)], [], FRI, 30, FRI)).toBe(100)
  })
})

describe('streak', () => {
  const joined = '2026-11-23'

  it('AC-CMP-07: Mon done, Tue rest, Wed done, Thu done, Fri missed, Sat done, Sun not done yet', () => {
    const acts = (friday: Activity['status']): Activity[] => [
      work('2026-11-23', 'done'),
      rest('2026-11-24'),
      work('2026-11-25', 'done'),
      work('2026-11-26', 'done'),
      work('2026-11-27', friday),
      work('2026-11-28', 'done'),
      work(SUN, 'planned'),
    ]
    expect(streak(acts('missed'), SUN, joined)).toEqual({ current: 1, best: 4 })
    expect(streak(acts('planned'), SUN, joined)).toEqual({ current: 1, best: 4 }) // due behaves like missed
    expect(streak(acts('done'), SUN, joined)).toEqual({ current: 6, best: 6 }) // marked done later: restored
  })

  it('AC-CMP-08: today\'s workout, once done, extends the streak', () => {
    const a = [work('2026-11-28', 'done'), work(SUN, 'done')]
    expect(streak(a, SUN, '2026-11-28')).toEqual({ current: 2, best: 2 })
    expect(streak([work('2026-11-28', 'done'), work(SUN, 'planned')], SUN, '2026-11-28')).toEqual({ current: 1, best: 1 })
  })

  it('AC-CMP-09: a rest day and a day with nothing planned each add 1, today included, counting from the join date', () => {
    expect(streak([], SUN, '2026-11-27')).toEqual({ current: 3, best: 3 }) // joined 3 days ago, no plan at all
    expect(streak([rest(SUN)], SUN, SUN)).toEqual({ current: 1, best: 1 })
    expect(streak([], SUN, SUN)).toEqual({ current: 1, best: 1 })
    expect(streak([work('2026-11-28', 'missed')], SUN, '2026-11-27')).toEqual({ current: 1, best: 1 }) // 27 +1, 28 reset, 29 +1
  })

  it('ignores meals and lifestyle items, and a day with a done and a missed workout is reset', () => {
    expect(streak([meal('2026-11-28'), { day: '2026-11-28', type: 'lifestyle', status: 'planned' }], SUN, '2026-11-28')).toEqual({ current: 2, best: 2 })
    expect(streak([work('2026-11-28', 'done'), work('2026-11-28', 'missed')], SUN, '2026-11-28')).toEqual({ current: 1, best: 1 })
  })

  it('does not run before the join date', () => {
    expect(streak([work('2026-11-20', 'missed')], SUN, '2026-11-27')).toEqual({ current: 3, best: 3 })
  })
})

describe('due and next due', () => {
  it('AC-CMP-22: counts unmarked past workouts with the oldest day, and has an empty answer when there are none', () => {
    const a = [work('2026-11-24'), work('2026-11-26'), work('2026-11-25', 'done'), work(FRI), work('2026-11-30')]
    expect(dueWorkouts(a, FRI)).toEqual({ count: 2, oldestDay: '2026-11-24' })
    expect(dueWorkouts([work('2026-11-25', 'done'), work('2026-11-26', 'missed')], FRI)).toEqual({ count: 0, oldestDay: null })
    expect(dueWorkouts([], FRI)).toEqual({ count: 0, oldestDay: null })
  })

  it('AC-CMP-13: the first planned workout or meal from today on, by day and then position; null with none', () => {
    const a = [work('2026-11-28', 'planned', 0, 'Lower'), work(FRI, 'planned', 2, 'Late'), work(FRI, 'planned', 1, 'Upper A'), rest(FRI)]
    expect(nextDue(a, FRI)).toEqual({ type: 'workout', title: 'Upper A', day: FRI })
    expect(nextDue([work('2026-11-26'), work(FRI, 'done'), rest(SUN)], FRI)).toBeNull() // past, done and rest items are skipped
    expect(nextDue([], FRI)).toBeNull()
    expect(nextDue([meal('2026-11-28', 0, 'Lunch'), work('2026-11-29', 'planned', 0, 'Upper')], FRI)).toEqual({ type: 'meal', title: 'Lunch', day: '2026-11-28' })
    expect(nextDue([work(FRI)], FRI)).toEqual({ type: 'workout', title: null, day: FRI })
  })
})

describe('touchpoints', () => {
  const at = (iso: string, actorId = 'neha', clientId = 'aisha'): TouchEvent => ({ actorId, clientId, at: iso })
  const KOLKATA = 'Asia/Kolkata'

  it('AC-CMP-10: counts coach actions this week against the weekly goal', () => {
    const one = [at('2026-11-25T10:00:00+05:30')]
    expect(touchpoints(one, FRI, 1, 2, KOLKATA)).toEqual({ thisWeek: 1, goal: 2, met: false })
    // a water target, a meal, a reaction and a comment, each at least 10 minutes apart, each add 1
    const many = [at('2026-11-25T10:00:00+05:30'), at('2026-11-25T11:00:00+05:30'), at('2026-11-25T12:00:00+05:30'), at('2026-11-26T09:00:00+05:30'), at('2026-11-26T18:00:00+05:30')]
    expect(touchpoints(many, FRI, 1, 5, KOLKATA)).toEqual({ thisWeek: 5, goal: 5, met: true })
    // the head coach acting on this coach's client counts the same
    expect(touchpoints([...one, at('2026-11-25T10:30:00+05:30', 'rahul')], FRI, 1, 2, KOLKATA)).toEqual({ thisWeek: 2, goal: 2, met: true })
    // last week's action does not count
    expect(touchpoints([at('2026-11-22T10:00:00+05:30')], FRI, 1, 1, KOLKATA)).toEqual({ thisWeek: 0, goal: 1, met: false })
  })

  it('AC-CMP-10: only calendar, lifestyle, comment and reaction actions qualify', () => {
    for (const yes of ['calendar.workout.edit', 'calendar.move', 'lifestyle.target.add', 'comment.add', 'reaction.add']) expect(isTouchpointAction(yes), yes).toBe(true)
    for (const no of ['note.private.add', 'client.move', 'invitation.create', 'client.services', 'calendarish', 'xcalendar.edit', '']) expect(isTouchpointAction(no), no).toBe(false)
  })

  it('AC-CMP-11: goal 0 means no goal', () => {
    expect(touchpoints([at('2026-11-25T10:00:00+05:30')], FRI, 1, 0, KOLKATA)).toEqual({ thisWeek: 1, goal: 0, met: null })
  })

  it('AC-CMP-12: a changed week start day changes the week', () => {
    const wed = [at('2026-11-25T10:00:00+05:30')]
    expect(touchpoints(wed, FRI, 1, 1, KOLKATA).thisWeek).toBe(1) // week starts Monday 23
    expect(touchpoints(wed, FRI, 5, 1, KOLKATA).thisWeek).toBe(0) // week starts Friday 27
    expect(touchpoints(wed, FRI, 3, 1, KOLKATA).thisWeek).toBe(1) // week starts Wednesday 25
  })

  it('AC-CMP-15: the week boundary follows the time zone, not UTC', () => {
    // Sunday 22 Nov 19:00 UTC is already Monday 23 Nov 00:30 in Kolkata
    const e = [at('2026-11-22T19:00:00Z')]
    expect(touchpoints(e, FRI, 1, 1, KOLKATA).thisWeek).toBe(1)
    expect(touchpoints(e, FRI, 1, 1, 'UTC').thisWeek).toBe(0)
  })

  it('AC-CMP-21: one coach acting for 6 minutes is one touchpoint; 25 minutes after the first is a second', () => {
    const burst = Array.from({ length: 10 }, (_, i) => at(`2026-11-25T10:0${Math.floor(i * 0.6)}:00+05:30`))
    expect(touchpoints(burst, FRI, 1, 1, KOLKATA).thisWeek).toBe(1)
    const spaced = [at('2026-11-25T10:00:00+05:30'), at('2026-11-25T10:06:00+05:30'), at('2026-11-25T10:25:00+05:30')]
    expect(touchpoints(spaced, FRI, 1, 1, KOLKATA).thisWeek).toBe(2)
    // the window opens at the first action and does not slide: 9:59 is inside, 10:00 starts the next one
    expect(touchpoints([at('2026-11-25T10:00:00+05:30'), at('2026-11-25T10:09:59+05:30')], FRI, 1, 1, KOLKATA).thisWeek).toBe(1)
    expect(touchpoints([at('2026-11-25T10:00:00+05:30'), at('2026-11-25T10:10:00+05:30')], FRI, 1, 1, KOLKATA).thisWeek).toBe(2)
  })

  it('AC-CMP-21: two coaches in the same 10 minutes are two; one coach on two clients is two', () => {
    expect(touchpoints([at('2026-11-25T10:00:00+05:30', 'neha'), at('2026-11-25T10:02:00+05:30', 'rahul')], FRI, 1, 1, KOLKATA).thisWeek).toBe(2)
    expect(touchpoints([at('2026-11-25T10:00:00+05:30', 'neha', 'aisha'), at('2026-11-25T10:02:00+05:30', 'neha', 'rohan')], FRI, 1, 1, KOLKATA).thisWeek).toBe(2)
  })

  it('takes events in any order', () => {
    const e = [at('2026-11-25T10:25:00+05:30'), at('2026-11-25T10:00:00+05:30'), at('2026-11-25T10:06:00+05:30')]
    expect(touchpoints(e, FRI, 1, 1, KOLKATA).thisWeek).toBe(2)
  })
})

describe('summary', () => {
  const base: SummaryInput = {
    asOf: FRI,
    joinedOn: JOINED_LONG_AGO,
    timeZone: 'Asia/Kolkata',
    flags: { training: true, nutrition: true, touchpoints: true },
    activities: [work('2026-11-25', 'done'), work('2026-11-26'), work('2026-11-30', 'planned', 0, 'Upper A')],
    nutritionDays: [log(FRI, 100)],
    targets: [],
    touchEvents: [{ actorId: 'neha', clientId: 'aisha', at: '2026-11-25T10:00:00+05:30' }],
    weekResetDay: 1,
    weeklyGoal: 2,
  }

  it('puts the five numbers together in the shape of the endpoint', () => {
    const s = buildSummary(base)
    expect(s.asOf).toBe(FRI)
    expect(s.training).toEqual({ d7: 50, d30: 50, d90: 50 })
    expect(s.nutrition?.d7).toBe(Math.round(100 / 7))
    // 1 Jan to 25 Nov is 329 days in a row; the due workout on the 26th resets it; the 27th has nothing planned, so +1
    expect(s.streak).toEqual({ current: 1, best: 329 })
    expect(s.touchpoints).toEqual({ thisWeek: 1, goal: 2, met: false })
    expect(s.nextDue).toEqual({ type: 'workout', title: 'Upper A', day: '2026-11-30' })
    expect(s.due).toEqual({ count: 1, oldestDay: '2026-11-26' })
  })

  it('AC-CMP-14: a module that is switched off gives null, never 0', () => {
    const off = buildSummary({ ...base, flags: { training: false, nutrition: false, touchpoints: false } })
    expect(off).toMatchObject({ training: null, nutrition: null, streak: null, touchpoints: null, due: null, nextDue: null })
    const trainingOff = buildSummary({ ...base, flags: { ...base.flags, training: false } })
    expect(trainingOff.training).toBeNull()
    expect(trainingOff.due).toBeNull() // AC-CMP-22
    expect(trainingOff.nutrition).not.toBeNull()
    const nutritionOff = buildSummary({ ...base, flags: { ...base.flags, nutrition: false }, activities: [...base.activities, meal('2026-11-28', 0, 'Lunch')] })
    expect(nutritionOff.nutrition).toBeNull()
    expect(nutritionOff.nextDue).toEqual({ type: 'workout', title: 'Upper A', day: '2026-11-30' }) // the meal is not offered
  })

  it('gives null numbers, not 0, for a client with nothing to measure yet', () => {
    const s = buildSummary({ ...base, joinedOn: FRI, activities: [], nutritionDays: [] })
    expect(s.training).toEqual({ d7: null, d30: null, d90: null })
    expect(s.nutrition).toEqual({ d7: null, d30: null, d90: null })
    expect(s.due).toEqual({ count: 0, oldestDay: null })
    expect(s.nextDue).toBeNull()
  })
})

describe('needs and the overview of the Clients list', () => {
  const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
    asOf: FRI,
    joinedOn: JOINED_LONG_AGO,
    timeZone: 'Asia/Kolkata',
    flags: { training: true, nutrition: true, touchpoints: true },
    activities: [],
    nutritionDays: [],
    targets: [],
    touchEvents: [],
    weekResetDay: 1,
    weeklyGoal: 1,
    ...over,
  })
  const needs = (over: Partial<SummaryInput> = {}) => {
    const i = input(over)
    return needsOf(i, buildSummary(i))
  }
  const touched: TouchEvent[] = [{ actorId: 'neha', clientId: 'aisha', at: '2026-11-25T10:00:00+05:30' }]

  it('overdue: a past workout the client has not marked', () => {
    expect(needs({ activities: [work('2026-11-20'), work('2026-12-10')], touchEvents: touched })).toEqual(['overdue'])
    expect(needs({ activities: [work('2026-11-20', 'missed'), work('2026-12-10')], touchEvents: touched })).toEqual([]) // marked: not overdue
  })

  it('due soon: the next planned workout is today or within 2 days, not 3, and not a meal', () => {
    for (const [day, expected] of [[FRI, ['due_soon']], ['2026-11-28', ['due_soon']], [SUN, ['due_soon']], ['2026-11-30', []]] as const) {
      expect(needs({ activities: [work(day)], touchEvents: touched }), day).toEqual(expected)
    }
    expect(needs({ activities: [meal(FRI), work('2026-12-10')], touchEvents: touched })).toEqual([]) // a meal is not a workout
  })

  it('no plan: training is on and no workout is planned from today on; a meal or a past workout is not a plan', () => {
    expect(needs({ touchEvents: touched })).toEqual(['no_plan'])
    expect(needs({ activities: [work('2026-11-20', 'done'), meal('2026-12-01')], touchEvents: touched })).toEqual(['no_plan'])
    expect(needs({ activities: [work('2026-12-10')], touchEvents: touched })).toEqual([])
  })

  it('no touchpoint: touchpoints are on and no coach action counted this week', () => {
    expect(needs({ activities: [work('2026-12-10')] })).toEqual(['no_touchpoint'])
    expect(needs({ activities: [work('2026-12-10')], touchEvents: [{ actorId: 'neha', clientId: 'aisha', at: '2026-11-20T10:00:00+05:30' }] })).toEqual(['no_touchpoint']) // last week
  })

  it('never gives the need of a module that is switched off', () => {
    expect(needs({ flags: { training: false, nutrition: true, touchpoints: false } })).toEqual([])
  })

  it('a meal planned earlier does not hide a workout that is due soon', () => {
    expect(needs({ activities: [meal(FRI), work('2026-11-28')], touchEvents: touched })).toEqual(['due_soon'])
    expect(needs({ activities: [meal(FRI), work('2026-12-10')], touchEvents: touched })).toEqual([])
  })

  it('averages the 30-day figures into whole numbers, rounded half up, and counts the touchpoint goal', () => {
    const client = (training30: number | null, nutrition30: number | null, touchpoints: { goal: number; met: boolean | null } | null): TileFacts => ({
      training30,
      nutrition30,
      touchpoints,
      needs: ['overdue'],
    })
    const o = overviewOf([client(50, 0, { goal: 1, met: true }), client(51, 10, { goal: 1, met: false }), client(null, null, null), client(100, 100, { goal: 0, met: null })])
    expect(o.compliance.training).toBe(67) // (50 + 51 + 100) / 3 = 67
    expect(o.compliance.nutrition).toBe(37) // (0 + 10 + 100) / 3 = 36.67
    expect(o.compliance.both).toBe(52) // 311 / 6 = 51.83
    expect(o.touchpoints).toEqual({ met: 1, of: 2 }) // a goal of 0 and a switched-off module are not counted
    expect(o.needs.overdue).toBe(4)
    expect(overviewOf([])).toEqual({ compliance: { both: null, training: null, nutrition: null }, touchpoints: { met: 0, of: 0 }, needs: { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0 } })
  })

  it('orders by urgency: overdue (oldest first), due soon (soonest first), no plan, no touchpoint, the rest', () => {
    const order = [
      urgencyFrom({ oldestDue: '2026-11-10', nextWorkout: null }, ['overdue']),
      urgencyFrom({ oldestDue: '2026-11-20', nextWorkout: null }, ['overdue', 'due_soon']),
      urgencyFrom({ oldestDue: null, nextWorkout: '2026-11-27' }, ['due_soon']),
      urgencyFrom({ oldestDue: null, nextWorkout: '2026-11-28' }, ['due_soon', 'no_touchpoint']),
      urgencyFrom({ oldestDue: null, nextWorkout: null }, ['no_plan', 'no_touchpoint']),
      urgencyFrom({ oldestDue: null, nextWorkout: '2026-12-20' }, ['no_touchpoint']),
      urgencyFrom({ oldestDue: null, nextWorkout: '2026-12-20' }, []),
    ]
    const shuffled = [order[4], order[1], order[6], order[0], order[3], order[5], order[2]]
    expect([...shuffled].sort((a, b) => compareUrgency(a as Urgency, b as Urgency))).toEqual(order)
    expect(compareUrgency({ rank: 2, day: '' }, { rank: 2, day: '' })).toBe(0) // a tie: the caller's order stays
  })
})

