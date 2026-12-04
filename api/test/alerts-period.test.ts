import { describe, expect, it } from 'vitest'
import { alertSettings, alertsOf, type AlertFacts, type AlertKey } from '../src/compliance/alerts.ts'
import { periodRange } from '../src/compliance/period.ts'
import type { Activity } from '../src/compliance/status.ts'

// The Dashboard period filter (CW-ADR-054): the same rules, judged inside a calendar period. Friday 27 Nov 2026,
// the week starts on Monday 23 Nov. Synthetic data.
const TODAY = '2026-11-27'
const settings = alertSettings([])
const w = (day: string, status: Activity['status']): Activity => ({ day, type: 'workout', status, position: 0 })

function facts(over: Partial<AlertFacts> = {}): AlertFacts {
  return {
    asOf: TODAY,
    joinedOn: '2026-01-01',
    trainingOn: true,
    nutritionOn: false,
    workouts: [],
    firstWorkout: '2026-01-02',
    dueCount: 0,
    nutritionDays: [],
    targets: [],
    lastWeighIn: TODAY,
    planEnd: null,
    nextPlan: false,
    ...over,
  }
}
const keys = (f: AlertFacts) => alertsOf(f, settings).map((a) => a.key)
const inPeriod = (p: 'today' | 'week' | 'month' | 'year', over: Partial<AlertFacts> = {}) => facts({ period: periodRange(p, TODAY, 1), ...over })

describe('the alert rules inside a period (CW-ADR-054)', () => {
  // missed on Wed 25 and Thu 26 (this week); also unmarked on Mon 2 Nov (this month, not this week)
  const workouts = [w('2026-11-02', 'planned'), w('2026-11-25', 'planned'), w('2026-11-26', 'missed')]

  it('counts a missed run only from the period start', () => {
    expect(keys(inPeriod('week', { workouts }))).toContain('missed_workouts_in_row')
    expect(keys(inPeriod('today', { workouts }))).not.toContain('missed_workouts_in_row')
  })

  it('counts unmarked workouts only inside the period', () => {
    const f = (p: 'week' | 'month') => alertsOf(inPeriod(p, { workouts }), settings).find((a) => a.key === ('training_due' as AlertKey))?.value
    expect(f('week')).toBe(1)
    expect(f('month')).toBe(2)
  })

  it('Today stays quiet for the past-day rules: today never counts against the client', () => {
    expect(keys(inPeriod('today', { workouts: [w(TODAY, 'planned')] }))).toEqual([])
  })

  it('flags no weigh-in when none falls inside the period, never for a single day', () => {
    const last = '2026-11-10'
    expect(keys(inPeriod('week', { lastWeighIn: last }))).toContain('no_weigh_in')
    expect(keys(inPeriod('month', { lastWeighIn: last }))).not.toContain('no_weigh_in')
    expect(keys(inPeriod('today', { lastWeighIn: null }))).not.toContain('no_weigh_in')
  })

  it('counts a plan as ending when it ends by the period end (30 Nov: not this week, yes this month)', () => {
    const planEnd = '2026-11-30'
    expect(keys(inPeriod('week', { planEnd }))).not.toContain('plan_ends_soon')
    expect(keys(inPeriod('month', { planEnd }))).toContain('plan_ends_soon')
    expect(keys(inPeriod('year', { planEnd }))).toContain('plan_ends_soon')
  })

  it('leaves the rules unchanged when no period is given', () => {
    expect(keys(facts({ planEnd: '2026-12-20' }))).not.toContain('plan_ends_soon')
    expect(keys(facts({ planEnd: '2026-11-30' }))).toContain('plan_ends_soon')
  })
})
