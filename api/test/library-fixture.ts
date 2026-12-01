import type { Harness } from './harness.ts'

// A small stand-in for FitSphere's exercise library (app.exercises and app.exercise_details), for the exercise
// search and workout tests.

export const LIBRARY: Array<[string, string, string, string, string]> = [
  // code, name, group, log type, equipment
  ['back-squat', 'Back Squat', 'barbell', 'weight_reps', 'Barbell'],
  ['goblet-squat', 'Goblet Squat', 'dumbbell', 'weight_reps', 'Dumbbell'],
  ['air-squat', 'Air Squat', 'bodyweight', 'reps', 'Bodyweight'],
  ['split-squat-hold', 'Split Squat Hold', 'bodyweight', 'time', 'Bodyweight'],
  ['squash', 'Squash', 'sport', 'time', 'Racket'],
  ['dumbbell-bench-press', 'Dumbbell Bench Press', 'dumbbell', 'weight_reps', 'Dumbbell'],
  ['dumbbell-shoulder-press', 'Dumbbell Shoulder Press', 'dumbbell', 'weight_reps', 'Dumbbell'],
  ['dumbbell-row', 'Dumbbell Row', 'dumbbell', 'weight_reps', 'Dumbbell'],
  ['barbell-flat-bench-press', 'Barbell Bench Press', 'barbell', 'weight_reps', 'Barbell'],
  ['romanian-deadlift', 'Romanian Deadlift', 'barbell', 'weight_reps', 'Barbell'],
  ['plank', 'Plank', 'bodyweight', 'time', 'Bodyweight'],
  ['easy-bike', 'Stationary Bike', 'cardio', 'distance_time', 'Cardio machine'],
]

export async function seedLibrary(h: Harness) {
  for (const [i, [code, name, group, logType, equipment]] of LIBRARY.entries()) {
    await h.pglite.query(
      'insert into app.exercises (code, name, exercise_group, log_type) values ($1, $2, $3, $4)',
      [code, name, group, logType],
    )
    await h.pglite.query(
      'insert into app.exercise_details (library_row, exercise_code, primary_muscle, equipment) values ($1, $2, $3, $4)',
      [i + 1, code, 'Legs', equipment],
    )
  }
}
