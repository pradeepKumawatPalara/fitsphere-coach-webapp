-- DEVELOPMENT ONLY. Never run this against production, and it is deliberately NOT a migration (CW-ADR-030, option B):
-- production must never contain a function that links a person to a coach by hand.
--
-- For the client team (ask C1): makes an EXISTING FitSphere account an active client of a coach, so the phone's
-- Workout tab can be tried against coach.client_workouts_v1 on fitsphere-dev. It creates nothing in the `app`
-- schema; the account must already exist (sign up in the FitSphere app first).
--
--   npm run dev:install-link         installs coach_dev.link_test_client (api/.env needs DATABASE_URL, the owner login)
--   npm run dev:uninstall-link       removes it again
--
-- Then, in the Supabase SQL editor or any SQL client:
--   select coach_dev.link_test_client('<the FitSphere test account email>', '<an existing coach's email>');
--
-- What it does, for that client and that coach's gym (the coach must already be an active member of a gym; use a
-- TEST gym, never a real customer's):
--   * makes the person a gym client (active, training and autonomy as given by the last two arguments) and gives
--     them an active link to the coach (an older active link in the same gym is ended);
--   * adds, once, three PUBLISHED calendar entries: yesterday a rest day, today a workout "Upper A (dev)" and
--     tomorrow a workout "Lower (dev)", with real exercise codes from FitSphere's library, a superset pair, sets
--     in grams and seconds, a coach note and a demo video link. Running it again adds nothing twice.
--   * returns the client's plan version, which is what the phone reads first.
-- The entries are marked by the "(dev)" in their title, so `select coach_dev.unlink_test_client(email)` removes
-- exactly those and ends the link.

create schema if not exists coach_dev;

create or replace function coach_dev.link_test_client(
  p_client_email text, p_coach_email text, p_training boolean default true, p_autonomy boolean default false)
returns text
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_today constant date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
  v_client uuid;
  v_coach uuid;
  v_gym uuid;
  v_act uuid;
  v_ex uuid;
  v_code text;
  v_missing text[];
begin
  select id into v_client from app.users where email = pg_catalog.lower(pg_catalog.btrim(p_client_email));
  if v_client is null then
    raise exception 'No FitSphere account with that client email. Sign up in the FitSphere app first.';
  end if;
  select u.id, m.gym_id into v_coach, v_gym
    from app.users u join coach.gym_members m on m.user_id = u.id and m.status = 'active'
   where u.email = pg_catalog.lower(pg_catalog.btrim(p_coach_email))
   order by m.created_at limit 1;
  if v_coach is null then
    raise exception 'That coach email is not an active member of a gym.';
  end if;

  -- Only real library codes (ask C4).
  select pg_catalog.array_agg(c) into v_missing
    from pg_catalog.unnest(array['barbell-flat-bench-press', 'barbell-bent-over-row-overhand', 'back-squat-high-bar', 'high-plank']) c
   where not exists (select 1 from coach_read.exercise_library l where l.code = c);
  if v_missing is not null then
    raise exception 'These codes are not in the exercise library: %', pg_catalog.array_to_string(v_missing, ', ');
  end if;

  insert into coach.member_profiles (user_id, display_name)
  select v_coach, pg_catalog.split_part(p_coach_email, '@', 1)
  on conflict (user_id) do nothing;

  insert into coach.gym_clients (gym_id, client_user_id, status, training_enabled, autonomy_enabled)
  values (v_gym, v_client, 'active', p_training, p_autonomy)
  on conflict (gym_id, client_user_id) do update
    set status = 'active', archived_at = null, training_enabled = p_training, autonomy_enabled = p_autonomy;

  if not exists (select 1 from coach.client_links where gym_id = v_gym and client_user_id = v_client and coach_user_id = v_coach and status = 'active') then
    update coach.client_links set status = 'ended', ended_at = pg_catalog.now(), end_reason = 'switched'
     where gym_id = v_gym and client_user_id = v_client and status = 'active';
    insert into coach.client_links (gym_id, coach_user_id, client_user_id) values (v_gym, v_coach, v_client);
  end if;

  if not exists (select 1 from coach.calendar_activities where gym_id = v_gym and client_user_id = v_client and title like '%(dev)') then
    insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, coach_note, created_by_user_id, published_at)
    values (v_gym, v_client, v_today - 1, 'rest', 0, 'Rest (dev)', 'Walk 8,000 steps and stretch.', v_coach, pg_catalog.now());

    insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, coach_note, created_by_user_id, published_at)
    values (v_gym, v_client, v_today, 'workout', 0, 'Upper A (dev)', 'Keep 1-2 reps in the tank on bench.', v_coach, pg_catalog.now())
    returning id into v_act;
    insert into coach.workout_exercises (gym_id, activity_id, position, label, block, exercise_code, exercise_name, superset_group, coach_note, demo_video_url)
    values (v_gym, v_act, 0, 'A1', 'main', 'barbell-flat-bench-press', 'Barbell Flat Bench Press', null, 'Pause 1 second on your chest.', 'https://www.youtube.com/watch?v=dev-demo')
    returning id into v_ex;
    insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, tempo, rpe, rest_seconds)
    values (v_gym, v_ex, 0, 8, 40000, '20X1', 7, 120), (v_gym, v_ex, 1, 8, 40000, '20X1', 8, 120);
    insert into coach.workout_exercises (gym_id, activity_id, position, label, block, exercise_code, exercise_name, superset_group)
    values (v_gym, v_act, 1, 'B1', 'main', 'barbell-bent-over-row-overhand', 'Barbell Bent-Over Row (Overhand)', 1)
    returning id into v_ex;
    insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, rest_seconds)
    values (v_gym, v_ex, 0, 10, 30000, 90);
    insert into coach.workout_exercises (gym_id, activity_id, position, label, block, exercise_code, exercise_name, superset_group)
    values (v_gym, v_act, 2, 'B2', 'main', 'high-plank', 'High plank', 1)
    returning id into v_ex;
    insert into coach.exercise_sets (gym_id, workout_exercise_id, position, duration_seconds, rest_seconds)
    values (v_gym, v_ex, 0, 45, 90);

    insert into coach.calendar_activities (gym_id, client_user_id, day, type, position, title, created_by_user_id, published_at)
    values (v_gym, v_client, v_today + 1, 'workout', 0, 'Lower (dev)', v_coach, pg_catalog.now())
    returning id into v_act;
    insert into coach.workout_exercises (gym_id, activity_id, position, label, block, exercise_code, exercise_name)
    values (v_gym, v_act, 0, 'A1', 'main', 'back-squat-high-bar', 'Back Squat (High Bar)')
    returning id into v_ex;
    insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, rest_seconds)
    values (v_gym, v_ex, 0, 5, 60000, 180), (v_gym, v_ex, 1, 5, 60000, 180);
  end if;

  return coach.client_plan_version_v1(v_client);
end
$$;
revoke all on function coach_dev.link_test_client(text, text, boolean, boolean) from public;

-- Removes the "(dev)" entries of that client and ends the link. Their exercises and sets go with them.
create or replace function coach_dev.unlink_test_client(p_client_email text) returns void
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_client uuid;
begin
  select id into v_client from app.users where email = pg_catalog.lower(pg_catalog.btrim(p_client_email));
  if v_client is null then return; end if;
  delete from coach.calendar_activities where client_user_id = v_client and title like '%(dev)';
  update coach.client_links set status = 'ended', ended_at = pg_catalog.now(), end_reason = 'removed'
   where client_user_id = v_client and status = 'active';
end
$$;
revoke all on function coach_dev.unlink_test_client(text) from public;
