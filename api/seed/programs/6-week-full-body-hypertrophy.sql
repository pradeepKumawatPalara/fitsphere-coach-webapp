-- Program: 6-Week Full-Body Hypertrophy (Beginner, full commercial gym, 45–60 min a session), for each gym named in
-- target_gyms below: each gym gets its own program, owned by its head coach, who can edit and assign it like any
-- program they built (owner, 2 Dec 2026: no templates and no copying). From the coach's document "6-Week Full-Body
-- Hypertrophy Program" (supplied by the owner, 1 Dec 2026). Run: npm run seed:programs (in api/). Safe to run again:
-- a gym's copy is written again only while it is unedited and has no clients; an edited one, or one with clients,
-- is kept as it is. Exercises are FitSphere library codes; the run stops if one is
-- missing (CW-ADR-037: only real exercises).
---- How the document maps to the program (the program model has no rep ranges yet):
--   * "3 x 8–12" is stored as 3 sets of 8 reps (the bottom of the range); the range is the first words of the note.
--   * "2–3 x 12–15" is stored as 3 sets of 12; the note says "2–3 sets of 12–15".
--   * RPE 8 on every working set (the document: finish with 1–2 reps in reserve).
--   * Weeks 1–6 have the same sessions; the week names and each workout's note carry the double-progression plan.

do $$
declare
  -- the gyms that get this program (owner: Test Gym on 2 Dec 2026, Atom Pace added the same day)
  target_gyms constant text[] := array['Test Gym', 'Atom Pace'];
  -- the id the first run used for Test Gym; each gym now has its own id, worked out from the gym
  legacy constant uuid := 'f5000000-0000-4000-8000-000000000601';
  gname text;
  tpl uuid;
  h text;
  bad_id uuid;
  g uuid;
  head_user uuid;
  wk int;
  d jsonb;
  ex jsonb;
  w_id uuid;
  e_id uuid;
  pos int;
  s int;
  week_names constant text[] := array['Technique & baseline', 'Technique & baseline', 'Rep progression', 'Rep progression', 'Load progression', 'Load progression'];
  week_notes constant text[] := array[
    'Weeks 1–2, technique and baseline: choose a weight where 8–10 reps feels challenging with clean, controlled technique, and note your numbers.',
    'Weeks 1–2, technique and baseline: choose a weight where 8–10 reps feels challenging with clean, controlled technique, and note your numbers.',
    'Weeks 3–4, rep progression: keep the same weight and add 1–2 reps a session until you reach the top of the range (e.g. 12) on all 3 sets.',
    'Weeks 3–4, rep progression: keep the same weight and add 1–2 reps a session until you reach the top of the range (e.g. 12) on all 3 sets.',
    'Weeks 5–6, load progression: once you hit 3 × 12, add 1–2.5 kg (upper body) or 2.5–5 kg (lower body), drop back to 8–10 reps and climb again.',
    'Weeks 5–6, load progression: once you hit 3 × 12, add 1–2.5 kg (upper body) or 2.5–5 kg (lower body), drop back to 8–10 reps and climb again.'
  ];
  warmup constant text := 'Session warm-up (5–8 min): 3 min light cardio (brisk incline walk or bike), 2 min dynamic mobility (arm circles, leg swings, hip openers), then 1–2 light ramp-up sets of your first exercise before your working weight.';
  -- day: 1 = Monday ... 7 = Sunday. kind: workout or rest. Exercise: code, sets, reps or seconds, rest, per side, note.
  days constant jsonb := $json$[
    {"day": 1, "kind": "workout", "name": "Full-Body Hypertrophy · Session A", "lift": true, "exercises": [
      {"code": "goblet-squat", "sets": 3, "reps": 8, "rest": 120, "note": "3 × 8–12. Hold the dumbbell vertically against your chest, elbows tucked. Sit hips back and down between the knees with an upright torso, then drive through mid-foot. Once 3 × 12 is comfortable, add 2.5 kg or move to a barbell back squat."},
      {"code": "dumbbell-flat-bench-press", "sets": 3, "reps": 8, "rest": 120, "note": "3 × 8–12. Feet planted, shoulder blades pinched. Lower the dumbbells to the outer chest with elbows at about 45°, then press straight up without clanking."},
      {"code": "lat-pulldown-wide-grip", "sets": 3, "reps": 10, "rest": 90, "note": "3 × 10–12. Grip slightly wider than shoulders, lean back slightly. Drive elbows to the hips until the bar reaches the upper chest, pause, control it all the way up."},
      {"code": "triceps-pushdown", "sets": 3, "reps": 12, "rest": 60, "note": "Isolation, 2–3 sets of 12–15. Elbows pinned to your sides. Press the rope or bar to full extension, squeeze, return slowly."},
      {"code": "dumbbell-lateral-raise", "sets": 3, "reps": 12, "rest": 60, "note": "Isolation, 2–3 sets of 12–15. Stand tall, slight bend in the elbows. Raise to shoulder height with control; no momentum or shrugging."}
    ]},
    {"day": 2, "kind": "workout", "name": "Moderate Cardio", "lift": false, "coach": "25–35 min steady state: incline walk, cycling or an easy jog. Or 20 min of light intervals.", "exercises": [
      {"code": "incline-walk", "sets": 1, "seconds": 1800, "rest": null, "note": "25–35 min at a steady, moderate pace. Cycling or an easy jog work too."}
    ]},
    {"day": 3, "kind": "workout", "name": "Full-Body Hypertrophy · Session B", "lift": true, "exercises": [
      {"code": "dumbbell-romanian-deadlift", "sets": 3, "reps": 8, "rest": 120, "note": "3 × 8–12. Dumbbells in front of the thighs, soft knees. Push the hips straight back, sliding the weights down the legs to a strong hamstring stretch, then squeeze the glutes to stand."},
      {"code": "seated-dumbbell-shoulder-press", "sets": 3, "reps": 8, "rest": 120, "note": "3 × 8–12. Sit upright with back support, dumbbells at ear height, elbows slightly forward. Press until arms are nearly straight, lower under control."},
      {"code": "seated-cable-row-v-handle", "sets": 3, "reps": 10, "rest": 90, "note": "3 × 10–12. Sit tall, knees slightly bent, chest proud. Pull to the lower ribs squeezing the shoulder blades, no swinging, then extend fully."},
      {"code": "alternating-dumbbell-curl", "sets": 3, "reps": 12, "rest": 60, "note": "Isolation, 2–3 sets of 12–15. Upper arms still at your sides. Curl palms up, pause at the top, lower for a 2-second count."},
      {"code": "hanging-knee-raise", "sets": 3, "reps": 12, "rest": 60, "note": "Core, 2–3 sets of 12–15. Curl the pelvis up as you lift the knees to the chest, no swinging. Or hold a rigid forearm plank for 30–45 s."}
    ]},
    {"day": 4, "kind": "rest", "note": "Active recovery, rest or sport (20–45 min): recreational sport, brisk walking, swimming or mobility work."},
    {"day": 5, "kind": "workout", "name": "Full-Body Hypertrophy · Session C", "lift": true, "exercises": [
      {"code": "leg-press-45-degree", "sets": 3, "reps": 10, "rest": 120, "note": "3 × 10–12. Feet shoulder-width in the middle of the sled, lower back flat. Lower to about 90° at the knees, press without locking out. The machine keeps legs fresher for Saturday's long cardio."},
      {"code": "dumbbell-incline-bench-press", "sets": 3, "reps": 8, "rest": 120, "note": "3 × 8–12. Bench at 30°, feet planted. Lower slowly to the upper chest with elbows slightly in, then drive up in a smooth arc."},
      {"code": "one-arm-dumbbell-row", "sets": 3, "reps": 10, "rest": 90, "side": true, "note": "3 × 10–12 each side. One hand and knee on a flat bench, neutral spine. Pull toward the hip with the elbow close, pause, lower to a full stretch."},
      {"code": "calf-raise", "sets": 3, "reps": 12, "rest": 60, "note": "Isolation, 2–3 sets of 12–15. Calf raise machine or a step. Pause 1 s in the bottom stretch, drive high onto the balls of the feet."},
      {"code": "cable-face-pull", "sets": 3, "reps": 12, "rest": 60, "note": "Isolation, 2–3 sets of 12–15. Rope at upper-chest height. Pull toward the forehead while rotating the hands out, squeezing rear delts and upper back."}
    ]},
    {"day": 6, "kind": "workout", "name": "Long Aerobic Cardio (Zone 2)", "lift": false, "coach": "45–60+ min at an easy, conversational pace: long run, cycling or rowing.", "exercises": [
      {"code": "easy-run-zone-2", "sets": 1, "seconds": 2700, "rest": null, "note": "45–60+ min, conversational pace. Cycling or rowing work too."}
    ]},
    {"day": 7, "kind": "rest", "note": "Full rest. Prioritise sleep, hydration and protein for muscle repair."}
  ]$json$::jsonb;
  missing text;
  old_workouts uuid[];
begin
  -- Every exercise must be a real FitSphere exercise.
  select string_agg(c, ', ') into missing
    from (select distinct e->>'code' as c from jsonb_array_elements(days) day, jsonb_array_elements(coalesce(day->'exercises', '[]')) e) codes
   where not exists (select 1 from app.exercises x where x.code = codes.c);
  if missing is not null then
    raise exception 'Not in the exercise library: %', missing;
  end if;

  -- The first run's single copy (fixed id): removed while it is unedited and unused; the loop writes it again
  -- under the gym's own id.
  if exists (select 1 from coach.programs where id = legacy and version = 1)
     and not exists (select 1 from coach.trainings where program_id = legacy) then
    select coalesce(array_agg(workout_id), '{}') into old_workouts from coach.program_days where program_days.program_id = legacy and workout_id is not null;
    delete from coach.programs where id = legacy;
    delete from coach.workout_templates where id = any(old_workouts);
  end if;

  foreach gname in array target_gyms loop
  select id into g from coach.gyms where name = gname order by created_at limit 1;
  if g is null then
    raise notice 'Skipped %: no gym with that name', gname;
    continue;
  end if;
  -- A stable id per gym, shaped as a valid version-4 UUID (the API accepts only valid UUIDs).
  h := md5('fitsphere-seed:6-week-full-body-hypertrophy:' || g::text);
  tpl := (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 14, 3) || '-8' || substr(h, 18, 3) || '-' || substr(h, 21, 12))::uuid;
  -- An earlier run used the raw hash as the id, which is not a valid UUID: remove that copy while unedited and unused.
  bad_id := h::uuid;
  if bad_id <> tpl and exists (select 1 from coach.programs where id = bad_id and version = 1)
     and not exists (select 1 from coach.trainings where program_id = bad_id) then
    select coalesce(array_agg(workout_id), '{}') into old_workouts from coach.program_days where program_days.program_id = bad_id and workout_id is not null;
    delete from coach.programs where id = bad_id;
    delete from coach.workout_templates where id = any(old_workouts);
  end if;
  select user_id into head_user from coach.gym_members where gym_id = g and role = 'head_coach' and status = 'active';
  if exists (select 1 from coach.programs where id = tpl and version > 1)
     or exists (select 1 from coach.trainings where program_id = tpl) then
    raise notice 'Kept %: its copy has been edited or has clients', gname;
    continue;
  end if;

  -- Write this gym's copy again (it is unedited and unused).
  -- (the program first: deleting its workouts first would leave its days empty, which the table refuses)
  select coalesce(array_agg(workout_id), '{}') into old_workouts from coach.program_days where program_days.program_id = tpl and workout_id is not null;
  delete from coach.programs where id = tpl;
  delete from coach.workout_templates where id = any(old_workouts);

  insert into coach.programs (id, gym_id, owner_user_id, name, description, type, level, is_template)
  values (tpl, g, head_user, '6-Week Full-Body Hypertrophy',
    'Three full-body hypertrophy sessions (Mon, Wed, Fri) with moderate cardio on Tuesday, long Zone 2 cardio on Saturday, active recovery Thursday and full rest Sunday. Each session: three compound lifts (lower body, upper push, upper pull) and two isolation exercises, 45–60 min. Double progression: weeks 1–2 technique and baseline, weeks 3–4 add reps, weeks 5–6 add load. Finish each working set with 1–2 reps in reserve (RPE 8).',
    'standard', 'beginner', false);

  for wk in 1..6 loop
    insert into coach.program_weeks (gym_id, program_id, week_no, name) values (g, tpl, wk, week_names[wk]);
    for d in select * from jsonb_array_elements(days) loop
      if d->>'kind' = 'rest' then
        insert into coach.program_days (gym_id, program_id, week_no, day_no, position, rest_note)
        values (g, tpl, wk, (d->>'day')::int, 0, d->>'note');
        continue;
      end if;
      insert into coach.workout_templates (gym_id, owner_user_id, name, coach_note, warmup_text)
      values (
        g, head_user, d->>'name',
        case when (d->>'lift')::boolean then week_notes[wk] || ' Finish each working set with 1–2 reps in reserve (RPE 8). Log weight / sets / reps.' else d->>'coach' end,
        case when (d->>'lift')::boolean then warmup end
      )
      returning id into w_id;
      pos := 0;
      for ex in select * from jsonb_array_elements(d->'exercises') loop
        insert into coach.workout_exercises (gym_id, workout_id, position, label, block, exercise_code, exercise_name, coach_note)
        select g, w_id, pos, chr(65 + pos), 'main', x.code, left(x.name, 80), ex->>'note'
          from app.exercises x where x.code = ex->>'code'
        returning id into e_id;
        for s in 0..((ex->>'sets')::int - 1) loop
          insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, rpe, rest_seconds, duration_seconds, per_side)
          values (
            g, e_id, s,
            (ex->>'reps')::int,
            case when (d->>'lift')::boolean then 8 end,
            (ex->>'rest')::int,
            (ex->>'seconds')::int,
            coalesce((ex->>'side')::boolean, false)
          );
        end loop;
        pos := pos + 1;
      end loop;
      insert into coach.program_days (gym_id, program_id, week_no, day_no, position, workout_id)
      values (g, tpl, wk, (d->>'day')::int, 0, w_id);
    end loop;
  end loop;

  raise notice 'Program "6-Week Full-Body Hypertrophy" written for %: 6 weeks, 30 workouts, 12 rest days.', gname;
  end loop;
end
$$;
