import { describe, expect, it } from 'vitest'
import { ALERT_KEYS, DEFAULT_THRESHOLDS, alertRank, alertSettings, alertsOf, type AlertFacts, type AlertKey } from '../src/compliance/alerts.ts'
import type { Activity } from '../src/compliance/status.ts'
import type { NutritionDay } from '../src/compliance/nutrition.ts'

// Task D09.2: the Needs-attention alert rules of CW-ADR-039 (CQ-31). Every rule has a case where it fires
// at its threshold and a case just under it (FUNC-001, FUNC-002). Today is Fri 27 Nov 2026; synthetic data.
const TODAY = '2026-11-27'
const settings = alertSettings([])

/** A client who is fine on every rule: joined long ago, trained, ate on plan, weighed in yesterday. */
function facts(over: Partial<AlertFacts> = {}): AlertFacts {
  return {
    asOf: TODAY,
    joinedOn: '2026-09-01',
    trainingOn: true,
    nutritionOn: true,
    workouts: [w('2026-11-24', 'done'), w('2026-11-26', 'done')],
    firstWorkout: '2026-09-02',
    dueCount: 0,
    nutritionDays: days('2026-11-20', '2026-11-26', { meals: 3, kcal: 2000, proteinG: 150 }),
    targets: [
      { kind: 'calories', setOn: '2026-09-01', value: 2000 },
      { kind: 'protein', setOn: '2026-09-01', value: 150 },
    ],
    lastWeighIn: '2026-11-26',
    planEnd: null,
    nextPlan: false,
    ...over,
  }
}
function w(day: string, status: Activity['status'], position = 0): Activity {
  return { day, type: 'workout', status, position }
}
function days(from: string, to: string, log: Omit<NutritionDay, 'day'>): NutritionDay[] {
  const out: NutritionDay[] = []
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86_400_000)) {
    out.push({ day: d.toISOString().slice(0, 10), ...log })
  }
  return out
}
const keys = (f: AlertFacts) => alertsOf(f, settings).map((a) => a.key)
const alert = (f: AlertFacts, key: AlertKey) => alertsOf(f, settings).find((a) => a.key === key)

describe('the alert rules (CW-ADR-039)', () => {
  it('flags nobody who is on track', () => {
    expect(keys(facts())).toEqual([])
  })

  it('uses the agreed default numbers', () => {
    expect(DEFAULT_THRESHOLDS).toEqual({
      missed_workouts_in_row: 2,
      training_due: 1,
      no_food_logged: 2,
      training_under_50: 50,
      nutrition_under_50: 50,
      protein_under_target: 5,
      no_weigh_in: 7,
      plan_ends_soon: 7,
    })
  })

  describe('1 · missed workouts in a row', () => {
    it('fires when the latest 2 past workouts are missed or unmarked', () => {
      const f = facts({ workouts: [w('2026-11-20', 'done'), w('2026-11-24', 'missed'), w('2026-11-26', 'planned')], dueCount: 1 })
      expect(alert(f, 'missed_workouts_in_row')).toEqual({ key: 'missed_workouts_in_row', value: 2, day: null })
    })
    it('does not fire for 1 miss after a done workout', () => {
      expect(keys(facts({ workouts: [w('2026-11-24', 'done'), w('2026-11-26', 'missed')] }))).not.toContain('missed_workouts_in_row')
    })
    it('does not count today, whatever its status', () => {
      expect(keys(facts({ workouts: [w('2026-11-24', 'done'), w('2026-11-26', 'missed'), w(TODAY, 'planned')] }))).not.toContain('missed_workouts_in_row')
    })
    it('reads two workouts on the same day in their order', () => {
      const f = facts({ workouts: [w('2026-11-26', 'missed', 0), w('2026-11-26', 'done', 1)] })
      expect(keys(f)).not.toContain('missed_workouts_in_row')
    })
  })

  describe('2 · training not logged', () => {
    it('fires for 1 unmarked past workout', () => {
      expect(alert(facts({ dueCount: 1 }), 'training_due')).toEqual({ key: 'training_due', value: 1, day: null })
    })
    it('does not fire with none', () => {
      expect(keys(facts({ dueCount: 0 }))).not.toContain('training_due')
    })
  })

  describe('3 · no food logged', () => {
    it('fires after 2 full days in a row with no meal', () => {
      const f = facts({ nutritionDays: days('2026-11-20', '2026-11-24', { meals: 3, kcal: 2000, proteinG: 150 }) })
      expect(alert(f, 'no_food_logged')).toEqual({ key: 'no_food_logged', value: 2, day: null })
    })
    it('does not fire after 1 day', () => {
      expect(keys(facts({ nutritionDays: days('2026-11-20', '2026-11-25', { meals: 3, kcal: 2000, proteinG: 150 }) }))).not.toContain('no_food_logged')
    })
    it('does not count today, nor days before the client joined', () => {
      expect(keys(facts({ joinedOn: '2026-11-26', nutritionDays: [], lastWeighIn: TODAY }))).not.toContain('no_food_logged')
    })
  })

  describe('4 · training under 50 %', () => {
    it('fires below 50 % over the last 7 days', () => {
      // 1 done of 3 counted = 33 %
      const f = facts({ workouts: [w('2026-11-22', 'missed'), w('2026-11-24', 'done'), w('2026-11-26', 'missed')] })
      expect(alert(f, 'training_under_50')).toEqual({ key: 'training_under_50', value: 33, day: null })
    })
    it('does not fire at exactly 50 %', () => {
      expect(keys(facts({ workouts: [w('2026-11-24', 'done'), w('2026-11-26', 'missed')] }))).not.toContain('training_under_50')
    })
    it('does not judge a week with fewer than 2 workouts', () => {
      expect(keys(facts({ workouts: [w('2026-11-26', 'missed')] }))).not.toContain('training_under_50')
    })
    it('ignores workouts older than 7 days', () => {
      const f = facts({ workouts: [w('2026-11-19', 'missed'), w('2026-11-20', 'missed'), w('2026-11-24', 'done'), w('2026-11-26', 'done')] })
      expect(keys(f)).not.toContain('training_under_50')
    })
  })

  describe('5 · nutrition under 50 %', () => {
    // The window is the D04.1 one: today and the 6 days before (21 to 27 Nov); today counts only once on track.
    it('fires below 50 % of on-target days over the last 7 days', () => {
      // on target on 2 of the 6 counted days (21 to 24 Nov are 3,000 kcal)
      const f = facts({
        nutritionDays: [...days('2026-11-21', '2026-11-24', { meals: 3, kcal: 3000, proteinG: 150 }), ...days('2026-11-25', '2026-11-26', { meals: 3, kcal: 2000, proteinG: 150 })],
      })
      expect(alert(f, 'nutrition_under_50')).toEqual({ key: 'nutrition_under_50', value: 33, day: null })
    })
    it('does not fire at exactly 50 %', () => {
      const f = facts({
        nutritionDays: [...days('2026-11-21', '2026-11-23', { meals: 3, kcal: 3000, proteinG: 150 }), ...days('2026-11-24', '2026-11-26', { meals: 3, kcal: 2000, proteinG: 150 })],
      })
      expect(keys(f)).not.toContain('nutrition_under_50')
    })
    it('gives way to "No food logged" for the same client (decision C2)', () => {
      // 0 % nutrition, and no meal for 3 days: only the clearer tag shows
      const f = facts({ nutritionDays: days('2026-11-20', '2026-11-23', { meals: 3, kcal: 3000, proteinG: 150 }) })
      expect(keys(f)).toContain('no_food_logged')
      expect(keys(f)).not.toContain('nutrition_under_50')
      // with "No food logged" switched off by the gym, the low percentage shows again
      const own = alertSettings([{ rule: 'no_food_logged', threshold: null, enabled: false }])
      expect(alertsOf(f, own).map((a) => a.key)).toContain('nutrition_under_50')
    })
  })

  describe('6 · protein under target', () => {
    it('fires when protein is under 85 % of target on 5 of the last 7 days', () => {
      const f = facts({
        nutritionDays: [...days('2026-11-20', '2026-11-24', { meals: 3, kcal: 2000, proteinG: 120 }), ...days('2026-11-25', '2026-11-26', { meals: 3, kcal: 2000, proteinG: 150 })],
      })
      expect(alert(f, 'protein_under_target')).toEqual({ key: 'protein_under_target', value: 5, day: null })
    })
    it('does not fire on 4 days, and 85 % itself is enough', () => {
      const f = facts({
        nutritionDays: [
          ...days('2026-11-20', '2026-11-23', { meals: 3, kcal: 2000, proteinG: 120 }),
          ...days('2026-11-24', '2026-11-26', { meals: 3, kcal: 2000, proteinG: 127.5 }),
        ],
      })
      expect(keys(f)).not.toContain('protein_under_target')
    })
    it('needs a protein target', () => {
      const f = facts({ targets: [], nutritionDays: days('2026-11-20', '2026-11-26', { meals: 3, kcal: 2000, proteinG: 10 }) })
      expect(keys(f)).not.toContain('protein_under_target')
    })
  })

  describe('7 · no weigh-in', () => {
    it('fires 7 days after the last weigh-in', () => {
      expect(alert(facts({ lastWeighIn: '2026-11-20' }), 'no_weigh_in')).toEqual({ key: 'no_weigh_in', value: 7, day: null })
    })
    it('does not fire after 6 days', () => {
      expect(keys(facts({ lastWeighIn: '2026-11-21' }))).not.toContain('no_weigh_in')
    })
    it('flags a client who never weighed in only after 7 days with the gym', () => {
      expect(alert(facts({ lastWeighIn: null, joinedOn: '2026-11-20' }), 'no_weigh_in')).toEqual({ key: 'no_weigh_in', value: null, day: null })
      expect(keys(facts({ lastWeighIn: null, joinedOn: '2026-11-21', nutritionDays: [], nutritionOn: false }))).not.toContain('no_weigh_in')
    })
  })

  describe('8 · plan ends soon', () => {
    it('fires when the plan ends within 7 days and nothing follows', () => {
      expect(alert(facts({ planEnd: '2026-12-04' }), 'plan_ends_soon')).toEqual({ key: 'plan_ends_soon', value: 7, day: '2026-12-04' })
      expect(keys(facts({ planEnd: TODAY }))).toContain('plan_ends_soon')
    })
    it('does not fire 8 days ahead, or when a next plan is set', () => {
      expect(keys(facts({ planEnd: '2026-12-05' }))).not.toContain('plan_ends_soon')
      expect(keys(facts({ planEnd: '2026-12-01', nextPlan: true }))).not.toContain('plan_ends_soon')
    })
  })

  describe('coaching services and the gym settings', () => {
    const slipping = facts({
      workouts: [w('2026-11-22', 'missed'), w('2026-11-24', 'missed'), w('2026-11-26', 'planned')],
      dueCount: 1,
      nutritionDays: [],
    })

    it('training off: no training alert; nutrition off: no food alert', () => {
      expect(keys({ ...slipping, trainingOn: false })).toEqual(['no_food_logged'])
      expect(keys({ ...slipping, nutritionOn: false })).toEqual(['missed_workouts_in_row', 'training_due', 'training_under_50'])
    })

    it("uses the gym's own number and switch over the default", () => {
      const own = alertSettings([
        { rule: 'missed_workouts_in_row', threshold: 4, enabled: true },
        { rule: 'training_due', threshold: null, enabled: false },
        { rule: 'checkin_due', threshold: 1, enabled: true },
      ])
      expect(own.missed_workouts_in_row).toEqual({ threshold: 4, enabled: true })
      expect(alertsOf(slipping, own).map((a) => a.key)).toEqual(['no_food_logged', 'training_under_50'])
    })
  })

  it('ranks a client by their most urgent alert', () => {
    expect(alertRank([])).toBe(ALERT_KEYS.length)
    expect(alertRank([{ key: 'no_weigh_in', value: 8, day: null }, { key: 'training_due', value: 1, day: null }])).toBe(1)
  })
})
