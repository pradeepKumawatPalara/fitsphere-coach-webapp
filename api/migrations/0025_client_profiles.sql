-- Coach-filled profile details (CW-ADR-048, Proposed; FitSphere decision D-184). Migration 0025.
--
-- Every profile detail a coach fills for a client (when adding the client, or later on the Profile tab) is kept HERE,
-- in coach.client_profiles, never written into the client app's app.profiles. FitSphere's API reads it through
-- coach.client_profile_v1 in a sync where coach.client_plan_version_v1 moved, copies it into the client's profile
-- marked as the coach's, and the phone shows it locked. A detail the coach leaves empty stays the client's to fill.
--
--   CP1  coach.client_profiles      one row per gym and client. No delete: a coach changes a detail, never clears it.
--   CP2  coach.save_client_profile  merges what the coach typed into the row (blank = leave as it is); used by the
--                                   Profile tab's PATCH and by add_client_direct / accept_client_invitation.
--   CP3  coach.client_profile_v1    the read function FitSphere's API calls (contract below).
--   CP4  triggers                   a changed value raises the client's plan version, so plan_changed goes out.
--
-- Same pattern as coach.client_targets (migration 0024). Replaces add_client_direct and accept_client_invitation.

-- ---------------------------------------------------------------------------------------------------------
-- CP1. The table. The checks hold the client app's own rules where Postgres can (names and places are checked by
-- the API, because "letters" in any script is not something a database check does well).
-- ---------------------------------------------------------------------------------------------------------
create table coach.client_profiles (
  gym_id uuid not null,
  client_user_id uuid not null,
  first_name text check (char_length(first_name) between 1 and 59),
  last_name text check (char_length(last_name) between 1 and 59),
  date_of_birth date check (date_of_birth >= date '1900-01-01'),
  sex text check (sex in ('female', 'male', 'other', 'prefer_not_to_say')),
  height_cm integer check (height_cm between 50 and 300),
  phone text check (phone ~ '^[6-9][0-9]{9}$'),
  address_line1 text check (char_length(address_line1) between 3 and 100),
  address_line2 text check (char_length(address_line2) between 1 and 100),
  city text check (char_length(city) between 2 and 60),
  state text check (char_length(state) between 2 and 60),
  pin_code text check (pin_code ~ '^[1-9][0-9]{5}$'),
  goal text check (goal in ('fat_loss', 'muscle_gain', 'recomp', 'strength', 'general_fitness')),
  set_by_user_id uuid references app.users (id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (gym_id, client_user_id),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  -- the client app keeps an address only whole: line 1, city, state and PIN together, or none
  constraint client_profiles_address_whole check (
    (address_line1 is null and city is null and state is null and pin_code is null and address_line2 is null)
    or (address_line1 is not null and city is not null and state is not null and pin_code is not null))
);

alter table coach.client_profiles enable row level security;
create policy gym_isolation on coach.client_profiles to coach_api
  using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id());
grant select, insert, update on coach.client_profiles to coach_api;

-- ---------------------------------------------------------------------------------------------------------
-- CP2. Save what the coach typed. p_profile uses the screen's names: firstName, lastName, dateOfBirth, sex,
-- heightCm, phone (10 digits or +91 and 10), address {line1, line2, city, state, pinCode}, goal. A detail that is
-- missing or null keeps what is saved; the address is replaced as a whole when line 1 is given. Runs with the
-- caller's rights, so row level security keeps it inside the request's gym.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.save_client_profile(p_gym uuid, p_client uuid, p_set_by uuid, p_profile jsonb)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  v_address jsonb;
  v_phone text;
begin
  p_profile := pg_catalog.jsonb_strip_nulls(coalesce(p_profile, '{}'::jsonb));
  if p_profile = '{}'::jsonb then return; end if; -- nothing was filled: no row, no version change
  v_address := coalesce(p_profile -> 'address', '{}'::jsonb);
  v_phone := nullif(pg_catalog.regexp_replace(coalesce(p_profile ->> 'phone', ''), '^\+91', ''), '');
  insert into coach.client_profiles as c (gym_id, client_user_id, first_name, last_name, date_of_birth, sex, height_cm, phone,
                                          address_line1, address_line2, city, state, pin_code, goal, set_by_user_id, set_at)
  values (
    p_gym, p_client,
    nullif(p_profile ->> 'firstName', ''), nullif(p_profile ->> 'lastName', ''),
    (p_profile ->> 'dateOfBirth')::date, nullif(p_profile ->> 'sex', ''), (p_profile ->> 'heightCm')::integer, v_phone,
    nullif(v_address ->> 'line1', ''), nullif(v_address ->> 'line2', ''), nullif(v_address ->> 'city', ''),
    nullif(v_address ->> 'state', ''), nullif(v_address ->> 'pinCode', ''),
    nullif(p_profile ->> 'goal', ''), p_set_by, pg_catalog.now())
  on conflict (gym_id, client_user_id) do update set
    first_name = coalesce(excluded.first_name, c.first_name),
    last_name = coalesce(excluded.last_name, c.last_name),
    date_of_birth = coalesce(excluded.date_of_birth, c.date_of_birth),
    sex = coalesce(excluded.sex, c.sex),
    height_cm = coalesce(excluded.height_cm, c.height_cm),
    phone = coalesce(excluded.phone, c.phone),
    address_line1 = case when excluded.address_line1 is not null then excluded.address_line1 else c.address_line1 end,
    address_line2 = case when excluded.address_line1 is not null then coalesce(excluded.address_line2, c.address_line2) else c.address_line2 end,
    city = case when excluded.address_line1 is not null then excluded.city else c.city end,
    state = case when excluded.address_line1 is not null then excluded.state else c.state end,
    pin_code = case when excluded.address_line1 is not null then excluded.pin_code else c.pin_code end,
    goal = coalesce(excluded.goal, c.goal),
    set_by_user_id = excluded.set_by_user_id,
    set_at = excluded.set_at;
end
$$;
revoke all on function coach.save_client_profile(uuid, uuid, uuid, jsonb) from public;
grant execute on function coach.save_client_profile(uuid, uuid, uuid, jsonb) to coach_api;

-- ---------------------------------------------------------------------------------------------------------
-- CP4. A changed value raises the client's plan version once per save. set_at and set_by are not values: saving
-- the same details again is not a change. Statement-level, so one raise however many columns changed.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.plan_version_client_profiles() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id)) from new_rows n));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id))
        from new_rows n
        join old_rows o on o.gym_id = n.gym_id and o.client_user_id = n.client_user_id
       where (pg_catalog.to_jsonb(n) - 'set_at' - 'set_by_user_id') is distinct from (pg_catalog.to_jsonb(o) - 'set_at' - 'set_by_user_id')));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_client_profiles() from public;
create trigger plan_version_insert after insert on coach.client_profiles
  referencing new table as new_rows for each statement execute function coach.plan_version_client_profiles();
create trigger plan_version_update after update on coach.client_profiles
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_client_profiles();

-- setByName follows the name of whoever saved the profile: a rename raises the version of those clients.
create or replace function coach.plan_version_profile_authors() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform coach.bump_client_plan_versions((
    select jsonb_agg(distinct jsonb_build_object('g', t.gym_id, 'c', t.client_user_id))
      from new_rows n
      join old_rows o on o.user_id = n.user_id
      join coach.client_profiles t on t.set_by_user_id = n.user_id
     where n.display_name is distinct from o.display_name));
  return null;
end
$$;
revoke all on function coach.plan_version_profile_authors() from public;
create trigger plan_version_profile_authors after update on coach.member_profiles
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_profile_authors();

-- ---------------------------------------------------------------------------------------------------------
-- CP3. CONTRACT (client_profile_v1): FitSphere's API is built against exactly this; a breaking change becomes
-- client_profile_v2 and v1 keeps working. api/test/coach-profile-contract-stub.sql is the standalone copy for CI.
--   * Called with the signed-in client's OWN id. No active coach link plus active gym client row in the same gym:
--     {"version":"0","coach":null,"profile":null}. With two gyms, only the gym of the latest started link.
--   * version      the text client_plan_version_v1 returns now.
--   * coach.name   the coach's display name, 1 to 80 characters, else null.
--   * profile      firstName, lastName, dateOfBirth, sex, heightCm, phone (10 digits), address {line1, line2, city,
--                  state, pinCode} (whole, or absent), goal, setAt (ISO, Z), setByName. A detail the coach never
--                  filled is absent. profile is null when the coach has filled nothing.
--   * Never returned: the email, other clients, notes, audit or gym ids.
-- security definer, so row level security does not apply: it filters every row by p_client_user_id itself. Not
-- granted to anyone: the client API connects as the owner role, as for client_targets_v1.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.client_profile_v1(p_client_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_gym uuid;
  v_coach uuid;
  v_name text;
  v_profile jsonb;
begin
  select l.gym_id, l.coach_user_id
    into v_gym, v_coach
    from coach.client_links l
    join coach.gym_clients c on c.gym_id = l.gym_id and c.client_user_id = l.client_user_id and c.status = 'active'
   where l.client_user_id = p_client_user_id and l.status = 'active'
   order by l.started_at desc, l.id
   limit 1;
  if not found then
    return '{"version":"0","coach":null,"profile":null}'::jsonb;
  end if;

  select nullif(pg_catalog.btrim(p.display_name), '') into v_name from coach.member_profiles p where p.user_id = v_coach;
  if v_name is not null and pg_catalog.char_length(v_name) > 80 then v_name := null; end if;

  select pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
           'firstName', x.first_name,
           'lastName', x.last_name,
           'dateOfBirth', x.date_of_birth,
           'sex', x.sex,
           'heightCm', x.height_cm,
           'phone', x.phone,
           'address', case when x.address_line1 is null then null else pg_catalog.jsonb_build_object(
             'line1', x.address_line1, 'line2', x.address_line2, 'city', x.city, 'state', x.state, 'pinCode', x.pin_code) end,
           'goal', x.goal,
           'setAt', pg_catalog.to_char(x.set_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'setByName', (select nullif(pg_catalog.btrim(sp.display_name), '') from coach.member_profiles sp where sp.user_id = x.set_by_user_id)))
    into v_profile
    from coach.client_profiles x
   where x.gym_id = v_gym and x.client_user_id = p_client_user_id;

  return pg_catalog.jsonb_build_object(
    'version', coach.client_plan_version_v1(p_client_user_id),
    'coach', pg_catalog.jsonb_build_object('name', v_name),
    'profile', v_profile
  );
end
$$;
revoke all on function coach.client_profile_v1(uuid) from public;

-- ---------------------------------------------------------------------------------------------------------
-- CP2. add_client_direct (from 0024) and accept_client_invitation (from 0024) now also keep the profile the coach
-- typed. The suggestion is still removed from the invitation once it is saved here (one copy of the personal data).
-- The details json carries profile.firstName and profile.lastName (the API puts them there) and goal.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.add_client_direct(
  p_client_user_id uuid, p_coach_user_id uuid, p_actor_user_id uuid, p_services jsonb, p_details jsonb
)
returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  v_gym uuid := coach.current_gym_id();
begin
  if v_gym is null then raise exception 'no gym set for this request'; end if;
  if not exists (
    select 1 from coach.gym_members m where m.gym_id = v_gym and m.user_id = p_coach_user_id and m.status = 'active'
  ) then return 'coach_unavailable'; end if;
  if exists (select 1 from coach.gym_clients c where c.gym_id = v_gym and c.client_user_id = p_client_user_id) then
    return 'already_client';
  end if;

  insert into coach.gym_clients (gym_id, client_user_id, goal, referred_by, time_zone, training_enabled, nutrition_enabled, checkins_enabled, touchpoints_enabled, autonomy_enabled)
  values (
    v_gym, p_client_user_id,
    nullif(p_details ->> 'goal', ''),
    nullif(p_details ->> 'referredBy', ''),
    nullif(p_details ->> 'timeZone', ''),
    coalesce((p_services ->> 'training')::boolean, true),
    coalesce((p_services ->> 'nutrition')::boolean, true),
    coalesce((p_services ->> 'checkins')::boolean, true),
    coalesce((p_services ->> 'touchpoints')::boolean, true),
    coalesce((p_services ->> 'autonomy')::boolean, false)
  );

  insert into coach.client_links (gym_id, coach_user_id, client_user_id)
  values (v_gym, p_coach_user_id, p_client_user_id);

  perform coach.save_client_profile(v_gym, p_client_user_id, p_actor_user_id,
    coalesce(p_details -> 'profile', '{}'::jsonb) || jsonb_build_object('goal', p_details ->> 'goal'));
  perform coach.save_starting_targets(v_gym, p_client_user_id, p_actor_user_id, coalesce(p_details -> 'targets', '{}'::jsonb));

  insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after)
  values (
    v_gym, p_actor_user_id, 'client.add', 'client', p_client_user_id::text,
    jsonb_build_object(
      'coach', p_coach_user_id,
      'services', p_services,
      'details', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(p_details) as k), '[]'::jsonb)
    )
  );

  return 'added';
end
$$;
revoke all on function coach.add_client_direct(uuid, uuid, uuid, jsonb, jsonb) from public;
grant execute on function coach.add_client_direct(uuid, uuid, uuid, jsonb, jsonb) to coach_api;

create or replace function coach.accept_client_invitation(p_invitation_id uuid, p_client_user_id uuid)
returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  inv coach.invitations%rowtype;
  v_setter uuid;
begin
  select * into inv from coach.invitations where id = p_invitation_id and kind = 'client' for update;
  if not found then return 'not_found'; end if;
  if inv.status in ('accepted', 'cancelled') then return 'not_pending'; end if;
  if inv.status = 'expired' or inv.expires_at <= now() then return 'expired'; end if;
  if inv.coach_user_id is null or not exists (
    select 1 from coach.gym_members m where m.gym_id = inv.gym_id and m.user_id = inv.coach_user_id and m.status = 'active'
  ) then return 'coach_unavailable'; end if;
  if exists (select 1 from coach.gym_clients c where c.gym_id = inv.gym_id and c.client_user_id = p_client_user_id) then
    return 'already_client';
  end if;

  v_setter := coalesce(inv.invited_by_user_id, inv.coach_user_id);

  update coach.invitations
     set status = 'accepted', accepted_user_id = p_client_user_id, accepted_at = now(),
         details = details - 'profile' - 'targets'
   where id = inv.id;

  insert into coach.gym_clients (gym_id, client_user_id, goal, referred_by, time_zone, training_enabled, nutrition_enabled, checkins_enabled, touchpoints_enabled, autonomy_enabled)
  values (
    inv.gym_id, p_client_user_id,
    nullif(inv.details ->> 'goal', ''),
    nullif(inv.details ->> 'referredBy', ''),
    nullif(inv.details ->> 'timeZone', ''),
    coalesce((inv.services ->> 'training')::boolean, true),
    coalesce((inv.services ->> 'nutrition')::boolean, true),
    coalesce((inv.services ->> 'checkins')::boolean, true),
    coalesce((inv.services ->> 'touchpoints')::boolean, true),
    coalesce((inv.services ->> 'autonomy')::boolean, false)
  );

  insert into coach.client_links (gym_id, coach_user_id, client_user_id, invitation_id)
  values (inv.gym_id, inv.coach_user_id, p_client_user_id, inv.id);

  perform coach.save_client_profile(inv.gym_id, p_client_user_id, v_setter,
    coalesce(inv.details -> 'profile', '{}'::jsonb) || jsonb_build_object('goal', inv.details ->> 'goal'));
  perform coach.save_starting_targets(inv.gym_id, p_client_user_id, v_setter, coalesce(inv.details -> 'targets', '{}'::jsonb));

  insert into coach.client_tag_links (gym_id, client_user_id, tag_id)
  select inv.gym_id, p_client_user_id, t.id from coach.client_tags t
  where t.gym_id = inv.gym_id and lower(t.name) in (select lower(x) from unnest(inv.tags) x)
  on conflict do nothing;

  insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after)
  values (inv.gym_id, p_client_user_id, 'client_invitation.accept', 'invitation', inv.id, jsonb_build_object('coach', inv.coach_user_id));

  return 'accepted';
end
$$;
revoke all on function coach.accept_client_invitation(uuid, uuid) from public;
grant execute on function coach.accept_client_invitation(uuid, uuid) to coach_api;
