-- One-off for a database that was seeded BEFORE the seed used real exercise codes (ask C4): changes the nine
-- codes that never existed in FitSphere's exercise library to real ones, and sets exercise_name to the
-- library's name. It touches only rows that carry one of those nine codes, so it cannot change a real one.
-- Safe to run twice (the second time finds nothing). Run: node --env-file=.env scripts/run-sql.mjs seed/fix-exercise-codes.sql
do $$
declare
  v_rows integer;
begin
  with fixes(old_code, new_code, new_name) as (values
    ('bench-press', 'barbell-flat-bench-press', 'Barbell Flat Bench Press'),
    ('bent-over-row', 'barbell-bent-over-row-overhand', 'Barbell Bent-Over Row (Overhand)'),
    ('incline-dumbbell-press', 'dumbbell-incline-bench-press', 'Dumbbell incline bench press'),
    ('back-squat', 'back-squat-high-bar', 'Back Squat (High Bar)'),
    ('plank', 'high-plank', 'High plank'),
    ('overhead-press', 'overhead-press-standing-military-press', 'Overhead Press (Standing Military Press)'),
    ('lat-pulldown', 'lat-pulldown-machine', 'Lat Pulldown Machine'),
    ('air-squat', 'air-squat-bodyweight-squat', 'Air Squat (Bodyweight Squat)'),
    ('push-up', 'standard-push-up', 'Standard Push-Up')
  )
  update coach.workout_exercises e
     set exercise_code = f.new_code, exercise_name = f.new_name
    from fixes f
   where e.exercise_code = f.old_code
     -- never replace a code that does exist in the library
     and not exists (select 1 from coach_read.exercise_library l where l.code = f.old_code);
  get diagnostics v_rows = row_count;
  raise notice 'exercise codes fixed on % row(s)', v_rows;
end
$$;
