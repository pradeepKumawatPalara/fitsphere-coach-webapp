-- DEVELOPMENT ONLY. Never run this against production, and it is deliberately NOT a migration
-- (CW-ADR-030, option B; CW-ADR-033): production must never contain a function that creates client accounts.
--
-- It stands in for functions the client repo will provide:
--   coach_dev.create_pending_client   "add a client directly": makes the client's user row before the person
--                                     has signed up (CW-ADR-033). It takes any email. The row has a placeholder
--                                     login (seed:pending-…), so a real person who later signs up with that
--                                     email is NOT linked to it until the client repo's claim step exists.
--   coach_dev.simulate_client_account the "Simulate accept" menu item for invitations already sent.
-- Both create a fake client account in the client app's `app` tables (the coach API role cannot write them).
--
-- The details the coach typed (CW-ADR-032: date of birth, sex, height, phone, address, starting targets) are
-- put in the fake account's profile and targets, the way the real function will.
--
--   npm run dev:install     installs it (api/.env needs DATABASE_URL, the owner login). Run it again
--                           after a change to this file.
--   npm run dev:uninstall   removes it again
-- Also set ALLOW_SIMULATED_ACCEPT=true in api/.env. The API refuses to start with that on in production.
--
-- The fake accounts use emails ending @seed.fitsphere.test and have no login, exactly like the seed data,
-- so `npm run seed:remove` deletes them too.

create schema if not exists coach_dev;

-- Replaces the earlier versions.
drop function if exists coach_dev.simulate_client_account(text);
drop function if exists coach_dev.simulate_client_account(text, jsonb);

-- Makes (or finds) the pending user for an email, with the profile and targets the coach gave.
-- A second call for the same email, for example from another gym, returns the same user and changes nothing:
-- one person can be a client of several gyms, and an existing profile is never overwritten.
create or replace function coach_dev.create_pending_client(p_email text, p_name text, p_details jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_email text := lower(trim(p_email));
  v_id uuid;
  v_profile jsonb := coalesce(p_details -> 'profile', '{}'::jsonb);
  v_address jsonb := coalesce(v_profile -> 'address', '{}'::jsonb);
  v_targets jsonb := coalesce(p_details -> 'targets', '{}'::jsonb);
begin
  select id into v_id from app.users where email = v_email;
  if v_id is not null then return v_id; end if;

  insert into app.users (auth_subject, email, age_confirmed_at, age_confirmation_text_version)
  values ('seed:pending-' || gen_random_uuid()::text, v_email, now(), '2026-10-27')
  returning id into v_id;
  insert into app.user_roles (user_id, role) values (v_id, 'personal');

  insert into app.profiles (user_id, name, date_of_birth, sex, height_mm, phone, address_line1, address_line2, city, state, pin_code, set_at)
  values (
    v_id, left(p_name, 60),
    (v_profile ->> 'dateOfBirth')::date,
    v_profile ->> 'sex',
    ((v_profile ->> 'heightCm')::int) * 10,
    v_profile ->> 'phone',
    v_address ->> 'line1', v_address ->> 'line2', v_address ->> 'city', v_address ->> 'state', v_address ->> 'pinCode',
    now()
  );

  -- starting targets, dated today (the client app keeps one value per kind per day)
  insert into app.targets (user_id, kind, day, value, set_at)
  select v_id, t.kind, current_date, t.value, now()
  from (values
    ('calories', (v_targets ->> 'calories')::numeric),
    ('protein', (v_targets ->> 'protein')::numeric),
    ('carbs', (v_targets ->> 'carbs')::numeric),
    ('fat', (v_targets ->> 'fat')::numeric),
    ('fibre', (v_targets ->> 'fibre')::numeric),
    ('steps', (v_targets ->> 'steps')::numeric),
    ('weekly_workouts', (v_targets ->> 'weeklyWorkouts')::numeric),
    ('water', (v_targets ->> 'water')::numeric),
    ('body_weight', round((v_targets ->> 'bodyWeightKg')::numeric * 1000))
  ) as t(kind, value)
  where t.value is not null;

  return v_id;
end
$$;

-- "Simulate accept" for an invitation: a fresh fake account with a made-up email.
create or replace function coach_dev.simulate_client_account(p_name text, p_details jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_id uuid;
begin
  v_id := coach_dev.create_pending_client('sim-' || substr(gen_random_uuid()::text, 1, 8) || '@seed.fitsphere.test', p_name, p_details);
  update app.users set auth_subject = replace(auth_subject, 'seed:pending-', 'seed:sim-') where id = v_id and auth_subject like 'seed:pending-%';
  return v_id;
end
$$;

revoke all on function coach_dev.create_pending_client(text, text, jsonb) from public;
revoke all on function coach_dev.simulate_client_account(text, jsonb) from public;
grant usage on schema coach_dev to coach_api;
grant execute on function coach_dev.create_pending_client(text, text, jsonb) to coach_api;
grant execute on function coach_dev.simulate_client_account(text, jsonb) to coach_api;

-- Stand-in for the client repo's "a coach changes a client's details" function (CW-ADR-045, Proposed).
-- Only the fields given are changed; a target is a new value for today (one value per kind per day).
-- The API has already checked that the caller may change this client. Dev only: it trusts the id it is given.
create or replace function coach_dev.update_client_details(p_client_user_id uuid, p_actor_user_id uuid, p_details jsonb)
returns void
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_profile jsonb := coalesce(p_details -> 'profile', '{}'::jsonb);
  v_address jsonb := coalesce(v_profile -> 'address', '{}'::jsonb);
  v_targets jsonb := coalesce(p_details -> 'targets', '{}'::jsonb);
begin
  update app.profiles set
    date_of_birth = coalesce((v_profile ->> 'dateOfBirth')::date, date_of_birth),
    sex = coalesce(v_profile ->> 'sex', sex),
    height_mm = coalesce(((v_profile ->> 'heightCm')::int) * 10, height_mm),
    phone = coalesce(v_profile ->> 'phone', phone),
    address_line1 = coalesce(v_address ->> 'line1', address_line1),
    address_line2 = coalesce(v_address ->> 'line2', address_line2),
    city = coalesce(v_address ->> 'city', city),
    state = coalesce(v_address ->> 'state', state),
    pin_code = coalesce(v_address ->> 'pinCode', pin_code),
    set_at = now()
  where user_id = p_client_user_id;

  insert into app.targets (user_id, kind, day, value, set_by_user_id, set_at)
  select p_client_user_id, t.kind, current_date, t.value, p_actor_user_id, now()
  from (values
    ('calories', (v_targets ->> 'calories')::numeric),
    ('protein', (v_targets ->> 'protein')::numeric),
    ('carbs', (v_targets ->> 'carbs')::numeric),
    ('fat', (v_targets ->> 'fat')::numeric),
    ('fibre', (v_targets ->> 'fibre')::numeric),
    ('steps', (v_targets ->> 'steps')::numeric),
    ('weekly_workouts', (v_targets ->> 'weeklyWorkouts')::numeric),
    ('water', (v_targets ->> 'water')::numeric),
    ('body_weight', round((v_targets ->> 'bodyWeightKg')::numeric * 1000))
  ) as t(kind, value)
  where t.value is not null
  on conflict (user_id, kind, day) do update
    set value = excluded.value, set_by_user_id = excluded.set_by_user_id, set_at = excluded.set_at;
end
$$;

revoke all on function coach_dev.update_client_details(uuid, uuid, jsonb) from public;
grant execute on function coach_dev.update_client_details(uuid, uuid, jsonb) to coach_api;
