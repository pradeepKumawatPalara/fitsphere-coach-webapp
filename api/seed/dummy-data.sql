-- Dummy data for the coach web app, so every screen has something to show.
--
-- HOW TO RUN
--   1. Change v_head_email just below to the email you log in with (it must already be the head
--      coach of a team: create the team first, or use the dummy account).
--   2. Run the whole file in the Supabase SQL editor, or `npm run seed` in the api folder.
--   Running it twice does not add things twice.
--
-- WHAT IT ADDS (to YOUR team only)
--   3 coaches, 12 clients (11 active, 1 archived) with profiles, targets, 5 weeks of workouts,
--   meals, weigh-ins, steps and water; tags; 4 workouts and 3 programs; programs given to clients;
--   calendar entries for three clients; a plan; water habits; to-dos; notifications; two pending
--   coach invitations (one expired).
--
-- EVERYTHING IS MARKED so it can be removed: fake people use emails ending @seed.fitsphere.test
-- and ids starting 5eed0000-. Run seed/remove-dummy-data.sql to delete it all.
-- The fake people have no login. They exist only as rows, so nobody can sign in as them.

do $seed$
declare
  v_head_email constant text := 'unatisharma@appbaytech.com';   -- <<< change this

  v_today constant date := (now() at time zone 'Asia/Kolkata')::date;
  v_gym uuid;
  v_head uuid;
  v_id uuid;
  v_act uuid;
  v_tpl uuid;
  v_date date;
  v_dow int;
  v_rate int;
  v_meal_rate int;
  v_team uuid[];
  v_clients uuid[] := '{}';
  c int;
  d int;
  i int;

  coach_names constant text[] := array['Neha Kapoor', 'Arjun Rao', 'Priya Nair'];
  client_names constant text[] := array['Aisha Khan', 'Rohan Sharma', 'Kabir Shah', 'Meera Iyer', 'Dev Patel', 'Sana Ali',
    'Tarun Jain', 'Isha Sen', 'Zubin Das', 'Ritu Garg', 'Anjali Ghosh', 'Nikhil Jain'];
  client_goals constant text[] := array['fat_loss', 'muscle_gain', 'recomp', 'fat_loss', 'strength', 'general_fitness',
    'recomp', 'fat_loss', 'muscle_gain', 'general_fitness', 'fat_loss', 'strength'];
  client_sex constant text[] := array['female', 'male', 'male', 'female', 'male', 'female', 'male', 'female', 'male', 'female', 'female', 'male'];

  -- what a logged workout looks like in the client app (see its data model)
  v_upper constant jsonb := '[
    {"name":"Bench press","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":8,"weightGrams":60000,"seconds":null},{"reps":8,"weightGrams":60000,"seconds":null},{"reps":7,"weightGrams":62500,"seconds":null},{"reps":6,"weightGrams":62500,"seconds":null}]},
    {"name":"Bent-over row","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":10,"weightGrams":40000,"seconds":null},{"reps":10,"weightGrams":40000,"seconds":null},{"reps":9,"weightGrams":40000,"seconds":null}]},
    {"name":"Incline dumbbell press","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":10,"weightGrams":16000,"seconds":null},{"reps":8,"weightGrams":16000,"seconds":null},{"reps":8,"weightGrams":16000,"seconds":null}]}
  ]'::jsonb;
  v_lower constant jsonb := '[
    {"name":"Back squat","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":5,"weightGrams":50000,"seconds":null},{"reps":5,"weightGrams":50000,"seconds":null},{"reps":5,"weightGrams":52500,"seconds":null},{"reps":5,"weightGrams":52500,"seconds":null},{"reps":5,"weightGrams":52500,"seconds":null}]},
    {"name":"Romanian deadlift","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":10,"weightGrams":40000,"seconds":null},{"reps":10,"weightGrams":40000,"seconds":null},{"reps":10,"weightGrams":40000,"seconds":null}]},
    {"name":"Plank","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":null,"weightGrams":null,"seconds":45},{"reps":null,"weightGrams":null,"seconds":45},{"reps":null,"weightGrams":null,"seconds":45}]}
  ]'::jsonb;
begin
  -- the fake people's meals and finished workouts must not fill the bell (migration 0028, CW-D-49)
  perform set_config('coach.skip_notifications', 'on', true);

  -- ---- find your team ----
  select m.gym_id, m.user_id into v_gym, v_head
  from coach.gym_members m join app.users u on u.id = m.user_id
  where u.email = lower(v_head_email) and m.role = 'head_coach' and m.status = 'active';
  if v_gym is null then
    raise exception 'No head coach with the email %. Change v_head_email at the top of this file to the email you log in with, and make sure that person has created a team.', v_head_email;
  end if;

  -- ---- 3 coaches ----
  for i in 1..3 loop
    insert into app.users (auth_subject, email, age_confirmed_at, age_confirmation_text_version)
    values ('seed:coach-' || i, 'coach' || i || '@seed.fitsphere.test', now(), '2026-10-27')
    on conflict (auth_subject) do update set email = excluded.email
    returning id into v_id;
    insert into app.user_roles (user_id, role) values (v_id, 'personal') on conflict do nothing;
    insert into coach.gym_members (gym_id, user_id, role) values (v_gym, v_id, 'coach') on conflict (gym_id, user_id) do nothing;
    insert into coach.member_profiles (user_id, display_name) values (v_id, coach_names[i]) on conflict (user_id) do nothing;
    v_team := coalesce(v_team, array[v_head]) || v_id;
  end loop;
  -- v_team = the head coach, then Neha, Arjun, Priya

  -- ---- 12 clients ----
  for c in 1..12 loop
    insert into app.users (auth_subject, email, age_confirmed_at, age_confirmation_text_version)
    values ('seed:client-' || c, 'client' || c || '@seed.fitsphere.test', now(), '2026-10-27')
    on conflict (auth_subject) do update set email = excluded.email
    returning id into v_id;
    v_clients := v_clients || v_id;
    insert into app.user_roles (user_id, role) values (v_id, 'personal') on conflict do nothing;

    insert into app.profiles (user_id, name, date_of_birth, sex, height_mm, phone, set_at)
    values (v_id, client_names[c], v_today - (8200 + c * 390), client_sex[c], 1540 + c * 17, '+91' || (9000000000 + c * 1111111)::text, now())
    on conflict (user_id) do nothing;

    insert into coach.gym_clients (gym_id, client_user_id, started_at, goal, referred_by, time_zone, checkins_enabled, autonomy_enabled)
    values (v_gym, v_id, now() - make_interval(days => 20 + c * 17), client_goals[c], case when c % 3 = 0 then 'Instagram' end, 'Asia/Kolkata', c % 4 <> 0, c % 5 = 0)
    on conflict (gym_id, client_user_id) do nothing;

    insert into coach.client_links (gym_id, coach_user_id, client_user_id, started_at)
    select v_gym, v_team[1 + (c % 4)], v_id, now() - make_interval(days => 20 + c * 17)
    where not exists (select 1 from coach.client_links where gym_id = v_gym and client_user_id = v_id and status = 'active');

    -- targets set by the coach (calories, protein, steps, workouts a week)
    insert into app.targets (user_id, kind, day, value, set_by_user_id, set_at)
    select v_id, k.kind, v_today - (20 + c * 17), k.value, v_team[1 + (c % 4)], now()
    from (values ('calories', 1700 + c * 60), ('protein', 90 + c * 4), ('steps', 8000), ('weekly_workouts', 4)) as k(kind, value)
    on conflict (user_id, kind, day) do nothing;
  end loop;

  -- the last client is archived
  update coach.client_links set status = 'ended', ended_at = now() - interval '10 days', end_reason = 'archived'
  where gym_id = v_gym and client_user_id = v_clients[12] and status = 'active';
  update coach.gym_clients set status = 'archived', archived_at = now() - interval '10 days'
  where gym_id = v_gym and client_user_id = v_clients[12] and status = 'active';

  -- ---- what the clients logged (5 weeks) ----
  for c in 1..11 loop
    v_id := v_clients[c];
    -- Aisha (1) and Dev (5) have slipped: few workouts, Dev has stopped logging food and weight.
    v_rate := case when c = 1 then 18 when c = 5 then 12 else 45 + (c * 6) % 40 end;
    v_meal_rate := case when c = 5 then 55 else 80 end;

    if not exists (select 1 from app.workouts where user_id = v_id) then
      insert into app.workouts (user_id, id, day, exercises, recorded_at)
      select v_id, gen_random_uuid(), x.day, case when extract(isodow from x.day) in (1, 4) then v_upper else v_lower end,
             (x.day + time '18:00') at time zone 'Asia/Kolkata'
      from (select (v_today - g)::date as day from generate_series(1, 35) g) x
      where extract(isodow from x.day) in (1, 2, 4, 5) and abs(hashtext(v_id::text || x.day::text)) % 100 < v_rate;
    end if;

    if not exists (select 1 from app.meals where user_id = v_id) then
      insert into app.meals (user_id, id, day, meal_type, tags, items, kcal, protein_g, carbs_g, fat_g, fibre_g, recorded_at)
      select v_id, gen_random_uuid(), x.day, t.meal_type, '{}', jsonb_build_array(jsonb_build_object('name', t.dish, 'grams', 250)),
             t.kcal + abs(hashtext(v_id::text || x.day::text || t.meal_type)) % 120, t.protein, t.carbs, t.fat, t.fibre,
             (x.day + t.logged_at) at time zone 'Asia/Kolkata'
      from (select (v_today - g)::date as day from generate_series(0, 21) g) x
      cross join (values
        ('breakfast', 'Poha with peanuts', 380, 12, 55, 10, 5, time '08:30'),
        ('lunch', 'Dal rice with salad', 620, 24, 90, 14, 9, time '13:15'),
        ('dinner', 'Paneer tikka bowl', 560, 34, 50, 20, 7, time '20:00')
      ) as t(meal_type, dish, kcal, protein, carbs, fat, fibre, logged_at)
      where abs(hashtext(v_id::text || x.day::text || t.meal_type)) % 100 < v_meal_rate
        and not (c = 5 and x.day > v_today - 4);
    end if;

    insert into app.weigh_ins (user_id, day, weight_grams, recorded_at)
    select v_id, x.day, 60000 + c * 3000 + (v_today - x.day) * 12 + (abs(hashtext(v_id::text || x.day::text)) % 600) - 300,
           (x.day + time '07:30') at time zone 'Asia/Kolkata'
    from (select (v_today - g)::date as day from generate_series(0, 34) g) x
    where (v_today - x.day) % 3 = 0 and not (c = 5 and v_today - x.day < 9)
    on conflict (user_id, day) do nothing;

    insert into app.step_counts (user_id, day, steps, recorded_at)
    select v_id, x.day, 4000 + abs(hashtext(v_id::text || x.day::text)) % 8000, (x.day + time '21:00') at time zone 'Asia/Kolkata'
    from (select (v_today - g)::date as day from generate_series(0, 21) g) x
    on conflict (user_id, day) do nothing;

    if not exists (select 1 from app.water_logs where user_id = v_id) then
      insert into app.water_logs (user_id, day, water_ml, recorded_at)
      select v_id, x.day, 1500 + abs(hashtext(v_id::text || x.day::text)) % 2000, (x.day + time '21:30') at time zone 'Asia/Kolkata'
      from (select (v_today - g)::date as day from generate_series(0, 14) g) x;
    end if;
  end loop;

  -- ---- the gym's own things (only once) ----
  if not exists (select 1 from coach.client_tags where gym_id = v_gym and lower(name) = 'mon · wed · fri') then
    insert into coach.client_tags (id, gym_id, name) values
      ('5eed0000-0000-4000-8000-000000000001', v_gym, 'Mon · Wed · Fri'),
      ('5eed0000-0000-4000-8000-000000000002', v_gym, 'Fat loss'),
      ('5eed0000-0000-4000-8000-000000000003', v_gym, 'Knee injury'),
      ('5eed0000-0000-4000-8000-000000000004', v_gym, 'Online only'),
      ('5eed0000-0000-4000-8000-000000000005', v_gym, 'Wedding Feb');
    insert into coach.client_tag_links (gym_id, client_user_id, tag_id)
    select v_gym, v_clients[l.client], ('5eed0000-0000-4000-8000-00000000000' || l.tag)::uuid
    from (values (1, 2), (1, 3), (2, 1), (3, 4), (4, 2), (6, 4), (7, 1), (8, 2), (9, 5), (10, 1)) as l(client, tag);

    -- four workouts, each with exercises and sets
    insert into coach.workout_templates (id, gym_id, owner_user_id, name, workout_label, coach_note) values
      ('5eed0000-0000-4000-8000-000000000010', v_gym, v_head, 'Upper A', 'upper', 'Keep 1-2 reps in the tank on bench.'),
      ('5eed0000-0000-4000-8000-000000000011', v_gym, v_head, 'Lower A', 'lower', null),
      ('5eed0000-0000-4000-8000-000000000012', v_gym, v_head, 'Upper B', 'upper', null),
      ('5eed0000-0000-4000-8000-000000000013', v_gym, v_head, 'Engine', 'engine', 'Easy, conversational pace.');
    -- exercise_code is always a code of FitSphere's library (coach_read.exercise_library); exercise_name is that library's name (ask C4)
    insert into coach.workout_exercises (gym_id, workout_id, position, label, exercise_code, exercise_name, superset_group)
    select v_gym, w.id::uuid, w.pos, w.label, w.code, w.name, w.sup
    from (values
      ('5eed0000-0000-4000-8000-000000000010', 0, 'A1', 'barbell-flat-bench-press', 'Barbell Flat Bench Press', null::smallint),
      ('5eed0000-0000-4000-8000-000000000010', 1, 'B1', 'barbell-bent-over-row-overhand', 'Barbell Bent-Over Row (Overhand)', 1::smallint),
      ('5eed0000-0000-4000-8000-000000000010', 2, 'B2', 'dumbbell-incline-bench-press', 'Dumbbell incline bench press', 1::smallint),
      ('5eed0000-0000-4000-8000-000000000011', 0, 'A1', 'back-squat-high-bar', 'Back Squat (High Bar)', null),
      ('5eed0000-0000-4000-8000-000000000011', 1, 'B1', 'romanian-deadlift', 'Romanian deadlift', null),
      ('5eed0000-0000-4000-8000-000000000011', 2, 'C1', 'high-plank', 'High plank', null),
      ('5eed0000-0000-4000-8000-000000000012', 0, 'A1', 'overhead-press-standing-military-press', 'Overhead Press (Standing Military Press)', null),
      ('5eed0000-0000-4000-8000-000000000012', 1, 'B1', 'lat-pulldown-machine', 'Lat Pulldown Machine', null),
      ('5eed0000-0000-4000-8000-000000000012', 2, 'C1', 'face-pull', 'Face pull', null),
      ('5eed0000-0000-4000-8000-000000000013', 0, 'A1', 'air-squat-bodyweight-squat', 'Air Squat (Bodyweight Squat)', null),
      ('5eed0000-0000-4000-8000-000000000013', 1, 'A2', 'standard-push-up', 'Standard Push-Up', null),
      ('5eed0000-0000-4000-8000-000000000013', 2, 'A3', 'ring-row', 'Ring Row', null)
    ) as w(id, pos, label, code, name, sup);
    insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, tempo, rpe, rest_seconds)
    select v_gym, we.id, s, 8 + we.position, 20000 + 10000 * we.position, '20X1', 7, 120
    from coach.workout_exercises we cross join generate_series(0, 2) s
    where we.workout_id::text like '5eed0000-%';

    -- three programs
    insert into coach.programs (id, gym_id, owner_user_id, name, description, type, level, show_upcoming_days) values
      ('5eed0000-0000-4000-8000-000000000020', v_gym, v_head, 'Hypertrophy Block A', 'Upper/lower split. Volume climbs weeks 1-3, deload in week 4.', 'standard', 'intermediate', null),
      ('5eed0000-0000-4000-8000-000000000021', v_gym, v_head, 'Fat loss foundations', 'Three full-body days plus two walks.', 'standard', 'beginner', null),
      ('5eed0000-0000-4000-8000-000000000022', v_gym, v_head, 'Iron Gym WOD', 'The daily class workout. Everyone sees today''s session.', 'live', 'all', 7);
    insert into coach.program_weeks (gym_id, program_id, week_no, name)
    select v_gym, '5eed0000-0000-4000-8000-000000000020', w, (array['Build', 'Build', 'Push', 'Deload'])[w] from generate_series(1, 4) w;
    insert into coach.program_weeks (gym_id, program_id, week_no, name)
    select v_gym, '5eed0000-0000-4000-8000-000000000021', w, 'Foundation' from generate_series(1, 2) w;
    insert into coach.program_days (gym_id, program_id, week_no, day_no, workout_id, rest_note)
    select v_gym, p.id::uuid, w, dd.day_no, dd.workout::uuid, dd.rest
    from (values ('5eed0000-0000-4000-8000-000000000020', 4), ('5eed0000-0000-4000-8000-000000000021', 2)) as p(id, weeks)
    cross join lateral generate_series(1, p.weeks) w
    cross join (values
      (1, '5eed0000-0000-4000-8000-000000000010', null), (2, '5eed0000-0000-4000-8000-000000000011', null),
      (3, null, 'Walk 8,000 steps'), (4, '5eed0000-0000-4000-8000-000000000012', null),
      (5, '5eed0000-0000-4000-8000-000000000013', null), (6, null, 'Rest day'), (7, null, 'Rest day')
    ) as dd(day_no, workout, rest);
    insert into coach.program_days (gym_id, program_id, calendar_date, workout_id)
    select v_gym, '5eed0000-0000-4000-8000-000000000022', v_today + g, '5eed0000-0000-4000-8000-000000000013' from generate_series(0, 6) g;

    -- programs given to clients
    insert into coach.trainings (gym_id, client_user_id, program_id, assigned_by_user_id, start_date, keep_in_sync, program_version_synced)
    select v_gym, v_clients[t.client], t.program::uuid, v_head, v_today + t.start_offset, true, 1
    from (values (1, '5eed0000-0000-4000-8000-000000000020', -7), (2, '5eed0000-0000-4000-8000-000000000020', -14),
                 (3, '5eed0000-0000-4000-8000-000000000020', -3), (4, '5eed0000-0000-4000-8000-000000000021', -5),
                 (6, '5eed0000-0000-4000-8000-000000000021', -1)) as t(client, program, start_offset);

    -- calendar entries for the first three clients (10 days back, 14 ahead)
    for c in 1..3 loop
      for d in -10..14 loop
        v_date := v_today + d;
        v_dow := extract(isodow from v_date);
        if v_dow in (1, 2, 4) then
          v_tpl := case v_dow when 1 then '5eed0000-0000-4000-8000-000000000010'::uuid
                              when 2 then '5eed0000-0000-4000-8000-000000000011'::uuid
                              else '5eed0000-0000-4000-8000-000000000012'::uuid end;
          insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, status, workout_template_id, created_by_user_id)
          values (v_gym, v_clients[c], v_date, 'workout', 0, (select name from coach.workout_templates where id = v_tpl),
                  case when v_date >= v_today then 'planned' when abs(hashtext(c::text || v_date::text)) % 100 < 70 then 'done' else 'missed' end,
                  v_tpl, v_head)
          returning id into v_act;
          insert into coach.workout_exercises (gym_id, activity_id, position, label, block, exercise_code, exercise_name, superset_group)
          select v_gym, v_act, we.position, we.label, we.block, we.exercise_code, we.exercise_name, we.superset_group
          from coach.workout_exercises we where we.workout_id = v_tpl;
          insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, tempo, rpe, rest_seconds)
          select v_gym, ne.id, es.position, es.reps, es.weight_grams, es.tempo, es.rpe, es.rest_seconds
          from coach.workout_exercises ne
          join coach.workout_exercises te on te.workout_id = v_tpl and te.position = ne.position
          join coach.exercise_sets es on es.workout_exercise_id = te.id
          where ne.activity_id = v_act;
        elsif v_dow = 3 then
          insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, status, coach_note, created_by_user_id)
          values (v_gym, v_clients[c], v_date, 'rest', 0, 'Rest day', 'planned', 'Walk 8,000 steps. Stretch 10 minutes.', v_head);
        end if;
      end loop;
    end loop;

    -- a plan, water habits, to-dos, notifications, invitations, history
    insert into coach.client_plans (id, gym_id, client_user_id, start_date, end_date, length_value, length_unit, priorities, daily_notes, created_by_user_id)
    values ('5eed0000-0000-4000-8000-000000000070', v_gym, v_clients[1], v_today - 7, v_today + 20, 4, 'weeks',
            array['Knee-friendly lower body', 'Protein first'], '{"mon":"Upper body, easy on the shoulder","wed":"Walk 8,000 steps"}'::jsonb, v_head);

    insert into coach.lifestyle_targets (id, gym_id, client_user_id, name, note, target_value, unit, tolerance, start_date, end_date, reminder_time, repeat_rule, repeat_weeks, created_by_user_id)
    select ('5eed0000-0000-4000-8000-00000000007' || n)::uuid, v_gym, v_clients[n], 'Water', 'Sip through the day, not all at night', 3, 'litres', 0.5, v_today - 14, v_today + 14, time '20:00', 'daily', 4, v_head
    from generate_series(1, 3) n;
    insert into coach.habit_logs (gym_id, client_user_id, target_id, day, value)
    select v_gym, v_clients[n], ('5eed0000-0000-4000-8000-00000000007' || n)::uuid, (v_today - g)::date, round((2 + (abs(hashtext(n::text || g::text)) % 20) / 10.0)::numeric, 1)
    from generate_series(1, 3) n cross join generate_series(1, 13) g;

    insert into coach.coach_tasks (id, gym_id, coach_user_id, client_user_id, text, due_date, status, automatic, done_at) values
      ('5eed0000-0000-4000-8000-000000000050', v_gym, v_head, v_clients[3], 'Swap Kabir''s Mon-Wed sessions for hotel-gym versions', v_today + 2, 'todo', false, null),
      ('5eed0000-0000-4000-8000-000000000051', v_gym, v_head, v_clients[4], 'Meera''s diet plan ends Sunday: publish the next one', v_today + 4, 'todo', false, null),
      ('5eed0000-0000-4000-8000-000000000052', v_gym, v_head, null, 'Review the weekly check-ins', v_today, 'todo', true, null),
      ('5eed0000-0000-4000-8000-000000000053', v_gym, v_head, v_clients[2], 'Send Rohan the new warm-up', v_today - 2, 'done', false, now() - interval '1 day');

    insert into coach.notifications (id, gym_id, recipient_user_id, kind, client_user_id, text, created_at, read_at) values
      ('5eed0000-0000-4000-8000-000000000040', v_gym, v_head, 'workout_finished', v_clients[2], 'Rohan Sharma finished Week 2, Day 3 · Push', now() - interval '2 hours', null),
      ('5eed0000-0000-4000-8000-000000000041', v_gym, v_head, 'meal_logged', v_clients[4], 'Meera Iyer logged lunch from her plan', now() - interval '4 hours', null),
      ('5eed0000-0000-4000-8000-000000000042', v_gym, v_head, 'checkin_sent', v_clients[3], 'Kabir Shah sent his weekly check-in', now() - interval '1 day', null),
      ('5eed0000-0000-4000-8000-000000000043', v_gym, v_head, 'comment_reply', v_clients[6], 'Sana Ali replied to your comment: "Will do!"', now() - interval '1 day 3 hours', now() - interval '20 hours'),
      ('5eed0000-0000-4000-8000-000000000044', v_gym, v_head, 'missed_workout', v_clients[1], 'Aisha Khan missed Day 2 · Lower body', now() - interval '3 days', now() - interval '2 days');

    insert into coach.invitations (id, gym_id, kind, email, invited_name, role, invited_by_user_id, token_hash, status, sent_at, expires_at) values
      ('5eed0000-0000-4000-8000-000000000060', v_gym, 'coach', 'sam.verma@seed.fitsphere.test', 'Sam Verma', 'coach', v_head, 'seed-' || md5(random()::text), 'pending', now() - interval '1 day', now() + interval '6 days'),
      ('5eed0000-0000-4000-8000-000000000061', v_gym, 'coach', 'late.person@seed.fitsphere.test', 'Late Person', 'coach', v_head, 'seed-' || md5(random()::text), 'pending', now() - interval '9 days', now() - interval '2 days');
    insert into coach.invitation_sends (gym_id, invitation_id, sent_by_user_id, sent_at) values
      (v_gym, '5eed0000-0000-4000-8000-000000000060', v_head, now() - interval '1 day'),
      (v_gym, '5eed0000-0000-4000-8000-000000000061', v_head, now() - interval '9 days');

    insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, at) values
      (v_gym, v_head, 'invitation.create', 'invitation', '5eed0000-0000-4000-8000-000000000060', now() - interval '1 day'),
      (v_gym, v_head, 'training.assign', 'program', '5eed0000-0000-4000-8000-000000000020', now() - interval '7 days');
  end if;

  raise notice 'Dummy data is in place for the team of %. Reload the app to see it.', v_head_email;
end
$seed$;
