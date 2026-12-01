-- 20 more dummy clients for the head coach's team, so the Clients screens have enough to page and filter.
--
-- HOW TO RUN
--   1. seed/dummy-data.sql must have been run first (it creates the 3 sample coaches this file shares the clients with).
--   2. Run this whole file in the Supabase SQL editor, or `npm run seed:more-clients` in the api folder.
--   Running it twice does not add things twice.
--
-- Fake people use emails ending @seed.fitsphere.test and have no login, so seed/remove-dummy-data.sql
-- removes these too. Each gets a profile, targets, a coach, and about three weeks of workouts, meals,
-- weigh-ins, steps and water. A few have slipped, so "needs attention" has more to find.

do $more$
declare
  v_head_email constant text := 'unatisharma@appbaytech.com';   -- <<< change this

  v_today constant date := (now() at time zone 'Asia/Kolkata')::date;
  v_gym uuid;
  v_head uuid;
  v_id uuid;
  v_team uuid[];
  v_rate int;
  v_meal_rate int;
  c int;
  i int;

  client_names constant text[] := array['Aarav Mehta', 'Diya Reddy', 'Vihaan Kulkarni', 'Ananya Pillai', 'Aditya Bose',
    'Kavya Menon', 'Arnav Chopra', 'Myra Desai', 'Reyansh Gupta', 'Saanvi Rao', 'Ishaan Verma', 'Navya Joshi',
    'Kiaan Malhotra', 'Aadhya Nair', 'Vivaan Singh', 'Pari Bhatt', 'Advait Kaur', 'Riya Sethi', 'Yash Agarwal', 'Tara Banerjee'];
  client_goals constant text[] := array['fat_loss', 'muscle_gain', 'recomp', 'strength', 'general_fitness'];
  upper constant jsonb := '[
    {"name":"Bench press","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":8,"weightGrams":50000,"seconds":null},{"reps":8,"weightGrams":50000,"seconds":null},{"reps":7,"weightGrams":52500,"seconds":null}]},
    {"name":"Bent-over row","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":10,"weightGrams":35000,"seconds":null},{"reps":10,"weightGrams":35000,"seconds":null},{"reps":9,"weightGrams":35000,"seconds":null}]}
  ]'::jsonb;
  lower_body constant jsonb := '[
    {"name":"Back squat","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":5,"weightGrams":45000,"seconds":null},{"reps":5,"weightGrams":45000,"seconds":null},{"reps":5,"weightGrams":47500,"seconds":null}]},
    {"name":"Plank","note":null,"calories":null,"averageHeartRateBpm":null,"highestHeartRateBpm":null,"kind":"sets","durationSeconds":null,
     "sets":[{"reps":null,"weightGrams":null,"seconds":40},{"reps":null,"weightGrams":null,"seconds":40}]}
  ]'::jsonb;
begin
  select m.gym_id, m.user_id into v_gym, v_head
  from coach.gym_members m join app.users u on u.id = m.user_id
  where u.email = lower(v_head_email) and m.role = 'head_coach' and m.status = 'active';
  if v_gym is null then
    raise exception 'No head coach with the email %. Change v_head_email at the top of this file.', v_head_email;
  end if;

  -- the head coach, then the three sample coaches (Neha, Arjun, Priya)
  v_team := array[v_head];
  for i in 1..3 loop
    select u.id into v_id from app.users u
    join coach.gym_members m on m.user_id = u.id and m.gym_id = v_gym and m.status = 'active'
    where u.email = 'coach' || i || '@seed.fitsphere.test';
    if v_id is null then
      raise exception 'The sample coaches are missing. Run seed/dummy-data.sql first (npm run seed).';
    end if;
    v_team := v_team || v_id;
  end loop;

  for c in 1..20 loop
    insert into app.users (auth_subject, email, age_confirmed_at, age_confirmation_text_version)
    values ('seed:client-' || (12 + c), 'client' || (12 + c) || '@seed.fitsphere.test', now(), '2026-10-27')
    on conflict (auth_subject) do update set email = excluded.email
    returning id into v_id;
    insert into app.user_roles (user_id, role) values (v_id, 'personal') on conflict do nothing;

    insert into app.profiles (user_id, name, date_of_birth, sex, height_mm, phone, set_at)
    values (v_id, client_names[c], v_today - (8000 + c * 310), case when c % 2 = 0 then 'female' else 'male' end,
            1500 + c * 21, '+91' || (9100000000 + c * 1234567)::text, now())
    on conflict (user_id) do nothing;

    insert into coach.gym_clients (gym_id, client_user_id, started_at, goal, referred_by, time_zone, checkins_enabled, autonomy_enabled)
    values (v_gym, v_id, now() - make_interval(days => 8 + c * 6), client_goals[1 + (c % 5)],
            case when c % 4 = 0 then 'Instagram' when c % 7 = 0 then 'Friend' end, 'Asia/Kolkata', c % 3 <> 0, c % 6 = 0)
    on conflict (gym_id, client_user_id) do nothing;

    insert into coach.client_links (gym_id, coach_user_id, client_user_id, started_at)
    select v_gym, v_team[1 + (c % 4)], v_id, now() - make_interval(days => 8 + c * 6)
    where not exists (select 1 from coach.client_links where gym_id = v_gym and client_user_id = v_id and status = 'active');

    insert into app.targets (user_id, kind, day, value, set_by_user_id, set_at)
    select v_id, k.kind, v_today - (8 + c * 6), k.value, v_team[1 + (c % 4)], now()
    from (values ('calories', 1600 + c * 45), ('protein', 80 + c * 3), ('steps', 8000), ('weekly_workouts', 3 + c % 3)) as k(kind, value)
    on conflict (user_id, kind, day) do nothing;

    -- every fifth client has slipped (few workouts, meals only some days)
    v_rate := case when c % 5 = 0 then 15 else 40 + (c * 7) % 45 end;
    v_meal_rate := case when c % 5 = 0 then 45 else 78 end;

    if not exists (select 1 from app.workouts where user_id = v_id) then
      insert into app.workouts (user_id, id, day, exercises, recorded_at)
      select v_id, gen_random_uuid(), x.day, case when extract(isodow from x.day) in (1, 4) then upper else lower_body end,
             (x.day + time '18:00') at time zone 'Asia/Kolkata'
      from (select (v_today - g)::date as day from generate_series(1, 21) g) x
      where extract(isodow from x.day) in (1, 2, 4, 5) and abs(hashtext(v_id::text || x.day::text)) % 100 < v_rate;
    end if;

    if not exists (select 1 from app.meals where user_id = v_id) then
      insert into app.meals (user_id, id, day, meal_type, tags, items, kcal, protein_g, carbs_g, fat_g, fibre_g, recorded_at)
      select v_id, gen_random_uuid(), x.day, t.meal_type, '{}', jsonb_build_array(jsonb_build_object('name', t.dish, 'grams', 250)),
             t.kcal + abs(hashtext(v_id::text || x.day::text || t.meal_type)) % 120, t.protein, t.carbs, t.fat, t.fibre,
             (x.day + t.logged_at) at time zone 'Asia/Kolkata'
      from (select (v_today - g)::date as day from generate_series(0, 14) g) x
      cross join (values
        ('breakfast', 'Idli with sambar', 350, 11, 58, 6, 5, time '08:30'),
        ('lunch', 'Roti, dal and sabzi', 600, 22, 88, 13, 9, time '13:15'),
        ('dinner', 'Grilled chicken bowl', 540, 36, 45, 18, 6, time '20:00')
      ) as t(meal_type, dish, kcal, protein, carbs, fat, fibre, logged_at)
      where abs(hashtext(v_id::text || x.day::text || t.meal_type)) % 100 < v_meal_rate;
    end if;

    insert into app.weigh_ins (user_id, day, weight_grams, recorded_at)
    select v_id, x.day, 58000 + c * 2000 + (v_today - x.day) * 10 + (abs(hashtext(v_id::text || x.day::text)) % 500) - 250,
           (x.day + time '07:30') at time zone 'Asia/Kolkata'
    from (select (v_today - g)::date as day from generate_series(0, 20) g) x
    where (v_today - x.day) % 3 = 0
    on conflict (user_id, day) do nothing;

    insert into app.step_counts (user_id, day, steps, recorded_at)
    select v_id, x.day, 3500 + abs(hashtext(v_id::text || x.day::text)) % 8500, (x.day + time '21:00') at time zone 'Asia/Kolkata'
    from (select (v_today - g)::date as day from generate_series(0, 14) g) x
    on conflict (user_id, day) do nothing;

    if not exists (select 1 from app.water_logs where user_id = v_id) then
      insert into app.water_logs (user_id, day, water_ml, recorded_at)
      select v_id, x.day, 1400 + abs(hashtext(v_id::text || x.day::text)) % 2200, (x.day + time '21:30') at time zone 'Asia/Kolkata'
      from (select (v_today - g)::date as day from generate_series(0, 10) g) x;
    end if;
  end loop;

  raise notice '20 more dummy clients added to the team of %.', v_head_email;
end
$more$;
