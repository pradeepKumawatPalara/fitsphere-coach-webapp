import type { WorkoutExercise } from '@/lib/api'
import { loggedSetText, pairExercises, type LoggedExercise } from './workout-results'

// D07.1: how the client's log is lined up with the plan in the results drawer.

const planned = (name: string, label = 'A'): WorkoutExercise => ({
  position: 0,
  label,
  block: 'main',
  exercise: { code: 'x', customId: null, name, logType: null, equipment: null, videoUrl: null },
  pattern: null,
  supersetGroup: null,
  supersetWithNext: false,
  perSide: false,
  note: null,
  sets: [],
})
const logged = (name: string): LoggedExercise => ({ name, note: null, sets: [] })

describe('pairExercises', () => {
  it('pairs by name, ignoring case and spaces, and lists what the client added', () => {
    const { pairs, extra } = pairExercises(
      [planned('Bench press'), planned('Row', 'B')],
      [logged('  bench PRESS '), logged('Face pull')],
    )
    expect(pairs.map((p) => p.logged?.name ?? null)).toEqual(['  bench PRESS ', null])
    expect(extra.map((e) => e.name)).toEqual(['Face pull'])
  })

  it('uses each logged exercise once, even when the plan repeats a name', () => {
    const { pairs } = pairExercises([planned('Squat'), planned('Squat', 'B')], [logged('Squat')])
    expect(pairs.map((p) => p.logged !== null)).toEqual([true, false])
  })
})

describe('loggedSetText', () => {
  it('reads weight × reps in the coach unit, a time, or a dash for a set not logged', () => {
    expect(loggedSetText({ reps: 8, weightGrams: 60000, seconds: null }, 'kg')).toBe('60 × 8')
    expect(loggedSetText({ reps: 10, weightGrams: null, seconds: null }, 'kg')).toBe('10')
    expect(loggedSetText({ reps: null, weightGrams: null, seconds: 45 }, 'kg')).toBe('45 s')
    expect(loggedSetText({ reps: 5, weightGrams: 45359, seconds: null }, 'lb')).toBe('100 × 5')
    expect(loggedSetText(undefined, 'kg')).toBe('—')
    expect(loggedSetText({ reps: null, weightGrams: null, seconds: null }, 'kg')).toBe('—')
  })
})
