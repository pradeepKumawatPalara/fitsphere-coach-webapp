import type { WorkoutSet } from '@/lib/api'
import { durationText, fieldsFor, prescriptionText, weightIn } from './prescription'

// AC-WRK-14 (prescription text as on the boards) and AC-WRK-10 (fields by exercise type).

const s = (over: Partial<WorkoutSet>): WorkoutSet => ({
  reps: null,
  weightGrams: null,
  rpe: null,
  tempo: null,
  restSeconds: null,
  durationSeconds: null,
  distanceMetres: null,
  note: null,
  ...over,
})
const times = (n: number, set: WorkoutSet) => Array.from({ length: n }, () => set)

describe('prescriptionText', () => {
  it('reads like the boards', () => {
    expect(prescriptionText(times(4, s({ reps: 8, weightGrams: 60000, rpe: 7, restSeconds: 120 })))).toBe(
      '4 × 8 @ 60 kg · RPE 7 · rest 2:00',
    )
    expect(prescriptionText(times(3, s({ reps: 12 })), { perSide: true })).toBe('3 × 12 each side')
    expect(prescriptionText(times(3, s({ durationSeconds: 45 })))).toBe('3 × 45 s')
    expect(prescriptionText([s({ durationSeconds: 1200 })])).toBe('20 min')
    expect(prescriptionText([s({ reps: 10 }), s({ reps: 9 }), s({ reps: 8 })])).toBe('3 × 10–8')
    expect(prescriptionText([s({ distanceMetres: 5000, durationSeconds: 1500 })])).toBe('5 km in 25 min')
    expect(prescriptionText(times(2, s({ reps: 5, tempo: '20X1' })))).toBe('2 × 5 · tempo 20X1')
    expect(prescriptionText([])).toBe('')
  })

  it("shows weight in the coach's unit, to the nearest 0.5", () => {
    expect(prescriptionText(times(3, s({ reps: 5, weightGrams: 61235 })), { unit: 'lb' })).toBe(
      '3 × 5 @ 135 lb',
    )
    expect(weightIn(61235, 'lb')).toBe(135)
    expect(weightIn(22700, 'kg')).toBe(22.5)
  })

  it('writes times in seconds, minutes, or minutes and seconds', () => {
    expect(durationText(45)).toBe('45 s')
    expect(durationText(90)).toBe('1:30')
    expect(durationText(600)).toBe('10 min')
  })
})

describe('fieldsFor (owner-confirmed for weight × reps)', () => {
  it('gives each exercise type its fields', () => {
    expect(fieldsFor('weight_reps')).toEqual(['reps', 'weight', 'rpe', 'tempo', 'rest'])
    expect(fieldsFor('reps')).toEqual(['reps', 'rpe', 'tempo', 'rest'])
    expect(fieldsFor('time')).toEqual(['duration', 'rest'])
    expect(fieldsFor('weight_time')).toEqual(['weight', 'duration', 'rest'])
    expect(fieldsFor('distance_time')).toEqual(['distance', 'duration', 'rest'])
    expect(fieldsFor('treadmill')).toEqual(['distance', 'duration', 'rest'])
    expect(fieldsFor(null)).toEqual(['reps', 'weight', 'rpe', 'tempo', 'rest'])
  })
})
