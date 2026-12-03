-- Coach-set targets (CW-ADR-046, Proposed; FitSphere decision D-183, option A). Migration 0024.
--
-- A coach's daily targets for a client are kept HERE, in coach.client_targets, never written into the client app's
-- app.targets (FitSphere's API stays its only writer, CW-ADR-028). FitSphere's API reads them through
-- coach.client_targets_v1 only in a sync where coach.client_plan_version_v1 moved, copies them into the client's
-- targets marked as the coach's, and the phone shows them locked.
--
--   T2  coach.client_targets       one row per gym, client, kind and day (India's date): the latest value saved that day.
--   T4  coach.client_targets_v1    the read function FitSphere's API calls (contract below).
--   T5  triggers                   a change to a target raises the client's plan version (so the migration 0022
--                                  plan_changed broadcast goes out). The coach's nutrition switch is part of what
--                                  the phone is told, so changing it raises the version too.
--   T7  coach_read.effective_targets  compliance and alerts read the coach's value first, then the client's own.
--
-- Additive: one table, one function, three triggers, one view. One existing trigger function is replaced (the
-- gym_clients one, to add the nutrition switch to the columns it watches).

-- ---------------------------------------------------------------------------------------------------------
-- T2. The table. Units are the client app's: grams a day, ml a day, steps, and body weight in grams (kg x 1,000).
-- ---------------------------------------------------------------------------------------------------------
create table coach.client_targets (
  gym_id uuid not null,
  client_user_id uuid not null,
  kind text not null,
  day date not null,
  value integer not null,
  set_by_user_id uuid references app.users (id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (gym_id, client_user_id, kind, day),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  -- the client app's own ranges (FitSphere's app.targets checks)
  constraint client_targets_range check (
    case kind
      when 'calories' then value between 0 and 10000
      when 'protein' then value between 0 and 500
      when 'carbs' then value between 0 and 1000
      when 'fat' then value between 0 and 1000
      when 'fibre' then value between 0 and 200
      when 'steps' then value between 0 and 200000
      when 'weekly_workouts' then value between 1 and 14
      when 'body_weight' then value between 20000 and 300000
      when 'water' then value between 500 and 6000
      else false
    end)
);
create index client_targets_client on coach.client_targets (gym_id, client_user_id, set_at);

alter table coach.client_targets enable row level security;
create policy gym_isolation on coach.client_targets to coach_api
  using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id());
-- no delete: a coach changes a target but cannot clear it (CW-ADR-045)
grant select, insert, update on coach.client_targets to coach_api;

-- ---------------------------------------------------------------------------------------------------------
-- T5. A new or changed value raises the client's plan version. Statement-level, so one bump per client however
-- many kinds were saved. An update that leaves the value as it was is not a change.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.plan_version_client_targets() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id)) from new_rows n));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id))
        from new_rows n
        join old_rows o on o.gym_id = n.gym_id and o.client_user_id = n.client_user_id and o.kind = n.kind and o.day = n.day
       where n.value is distinct from o.value));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_client_targets() from public;
create trigger plan_version_insert after insert on coach.client_targets
  referencing new table as new_rows for each statement execute function coach.plan_version_client_targets();
create trigger plan_version_update after update on coach.client_targets
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_client_targets();

-- The coach's nutrition switch is told to the phone (services.nutrition in client_targets_v1), so it raises the version
-- like the training and autonomy switches do. Replaces the function from migration 0020; the trigger stays.
create or replace function coach.plan_version_gym_clients() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform coach.bump_client_plan_versions((
    select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id))
      from new_rows n join old_rows o on o.gym_id = n.gym_id and o.client_user_id = n.client_user_id
     where (n.status, n.training_enabled, n.autonomy_enabled, n.nutrition_enabled)
           is distinct from (o.status, o.training_enabled, o.autonomy_enabled, o.nutrition_enabled)));
  return null;
end
$$;
revoke all on function coach.plan_version_gym_clients() from public;

-- ---------------------------------------------------------------------------------------------------------
-- T4. CONTRACT (client_targets_v1): FitSphere's API is built against exactly this; a breaking change becomes
-- client_targets_v2 and v1 keeps working. api/test/coach-targets-contract-stub.sql is the standalone copy for both teams' CI.
--   * Called with the signed-in client's OWN id. No active coach link plus active gym client row in the same gym:
--     {"version":"0","coach":null,"targets":[]}.
--   * With more than one active gym, only the gym of the most recently started link is read (as client_workouts_v1).
--   * version      the text client_plan_version_v1 returns now.
--   * coach.name   the coach's display name, 1 to 80 characters, else null.
--   * services.nutrition   false when the coach's nutrition switch is off: calories, protein, carbs, fat, fibre and
--                  water are then left out.
--   * targets      every value the coach set in that gym, oldest first, one per kind and day. Values that do not fit
--                  are left out, never an error: an unknown kind, a day after today in India, a value out of range.
--                  setByName (else absent: the phone says the coach's name), setByUserId (only an app.users id).
--   * Never returned: other clients, notes, comments, audit or gym ids.
-- security definer, so row level security does not apply: it filters every row by p_client_user_id itself.
-- Not granted to anyone: the client API connects as the owner role, as it does for client_workouts_v1.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.client_targets_v1(p_client_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_gym uuid;
  v_coach uuid;
  v_nutrition boolean;
  v_name text;
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
  v_targets jsonb;
begin
  select l.gym_id, l.coach_user_id, c.nutrition_enabled
    into v_gym, v_coach, v_nutrition
    from coach.client_links l
    join coach.gym_clients c on c.gym_id = l.gym_id and c.client_user_id = l.client_user_id and c.status = 'active'
   where l.client_user_id = p_client_user_id and l.status = 'active'
   order by l.started_at desc, l.id
   limit 1;
  if not found then
    return '{"version":"0","coach":null,"targets":[]}'::jsonb;
  end if;

  select nullif(pg_catalog.btrim(p.display_name), '') into v_name from coach.member_profiles p where p.user_id = v_coach;
  if v_name is not null and pg_catalog.char_length(v_name) > 80 then v_name := null; end if;

  select coalesce(pg_catalog.jsonb_agg(t.item order by t.day, t.set_at, t.kind), '[]'::jsonb)
    into v_targets
    from (
      select x.day, x.set_at, x.kind,
             pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
               'kind', x.kind,
               'day', x.day,
               'value', x.value,
               'setAt', pg_catalog.to_char(x.set_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
               'setByName', (select nullif(pg_catalog.btrim(sp.display_name), '') from coach.member_profiles sp where sp.user_id = x.set_by_user_id),
               'setByUserId', (select u.id from app.users u where u.id = x.set_by_user_id)
             )) as item
        from coach.client_targets x
       where x.gym_id = v_gym
         and x.client_user_id = p_client_user_id
         and x.day <= v_today
         and (v_nutrition or x.kind not in ('calories', 'protein', 'carbs', 'fat', 'fibre', 'water'))
    ) t;

  return pg_catalog.jsonb_build_object(
    'version', coach.client_plan_version_v1(p_client_user_id),
    'coach', pg_catalog.jsonb_build_object('name', v_name),
    'services', pg_catalog.jsonb_build_object('nutrition', v_nutrition),
    'targets', v_targets
  );
end
$$;
revoke all on function coach.client_targets_v1(uuid) from public;

-- ---------------------------------------------------------------------------------------------------------
-- T7. What compliance and alerts read: the coach's values first, then the client's own. Same columns as
-- coach_read.targets. A coach value wins over a client value of the same kind and day. Runs with the owner's rights
-- and shows only the gym set for the request, like the other coach_read views.
-- ---------------------------------------------------------------------------------------------------------
create view coach_read.effective_targets as
  select c.client_user_id, c.kind, c.day, c.value, c.set_by_user_id, c.set_at
    from coach.client_targets c
    join coach_read.gym_client_ids g on g.gym_id = c.gym_id and g.client_user_id = c.client_user_id
  union all
  select t.client_user_id, t.kind, t.day, t.value, t.set_by_user_id, t.set_at
    from coach_read.targets t
   where not exists (
     select 1 from coach.client_targets c
      where c.gym_id = coach.current_gym_id() and c.client_user_id = t.client_user_id and c.kind = t.kind and c.day = t.day);

grant select on coach_read.effective_targets to coach_api;

-- ---------------------------------------------------------------------------------------------------------
-- T6. "Starting targets" typed when adding a client (CW-ADR-032) become the client's first rows in
-- coach.client_targets, set by the coach who typed them, so they reach the client's phone locked and named like any
-- other coach value. Before this they were deleted on acceptance. Runs with the caller's rights (row level security
-- keeps it inside the request's gym). The details json uses the screen's names (weeklyWorkouts, bodyWeightKg ...).
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.save_starting_targets(p_gym uuid, p_client uuid, p_set_by uuid, p_targets jsonb)
returns void
language sql
set search_path = pg_catalog, pg_temp
as $$
  insert into coach.client_targets (gym_id, client_user_id, kind, day, value, set_by_user_id)
  select p_gym, p_client, k.kind, (pg_catalog.now() at time zone 'Asia/Kolkata')::date,
         case when k.kind = 'body_weight' then pg_catalog.round((p_targets ->> k.key)::numeric * 1000)::integer
              else (p_targets ->> k.key)::integer end,
         p_set_by
    from (values
      ('calories', 'calories'), ('protein', 'protein'), ('carbs', 'carbs'), ('fat', 'fat'), ('fibre', 'fibre'),
      ('steps', 'steps'), ('weekly_workouts', 'weeklyWorkouts'), ('water', 'water'), ('body_weight', 'bodyWeightKg')
    ) as k(kind, key)
   where p_targets ? k.key and p_targets ->> k.key is not null
  on conflict (gym_id, client_user_id, kind, day) do nothing
$$;
revoke all on function coach.save_starting_targets(uuid, uuid, uuid, jsonb) from public;
grant execute on function coach.save_starting_targets(uuid, uuid, uuid, jsonb) to coach_api;

-- Replaces the function from migration 0015: the same rules, plus the starting targets.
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

-- Replaces the function from migration 0014: the same rules, plus the starting targets, saved for the coach who sent
-- the invitation before the suggestion is removed from the invitation.
create or replace function coach.accept_client_invitation(p_invitation_id uuid, p_client_user_id uuid)
returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  inv coach.invitations%rowtype;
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

  perform coach.save_starting_targets(inv.gym_id, p_client_user_id, coalesce(inv.invited_by_user_id, inv.coach_user_id), coalesce(inv.details -> 'targets', '{}'::jsonb));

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

-- ---------------------------------------------------------------------------------------------------------
-- setByName follows the coach's current name. A rename already raises the version for the coach's own active
-- clients (migration 0020, plan_version_member_profiles: coach.name). This adds the clients whose targets were set
-- by that person while they are not the client's coach (for example the head coach), so their phones get the new
-- setByName at the next sync. One raise per client per transaction (coach.bump_client_plan_versions).
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.plan_version_target_authors() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform coach.bump_client_plan_versions((
    select jsonb_agg(distinct jsonb_build_object('g', t.gym_id, 'c', t.client_user_id))
      from new_rows n
      join old_rows o on o.user_id = n.user_id
      join coach.client_targets t on t.set_by_user_id = n.user_id
     where n.display_name is distinct from o.display_name));
  return null;
end
$$;
revoke all on function coach.plan_version_target_authors() from public;
create trigger plan_version_target_authors after update on coach.member_profiles
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_target_authors();
