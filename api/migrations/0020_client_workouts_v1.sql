-- C5 and C8 for the FitSphere client app (CW-ADR-040): the two functions the phone's API calls, and the triggers
-- that keep the plan version right. ONE migration. It relies on migrations 0018 and 0019 (Programs slice), which
-- already give us published_at, deleted_at, warmup_text, cooldown_text, coach.client_plan_versions (one row per gym
-- and client), the row trigger coach.bump_plan_version on calendar_activities and its coach.defer_plan_bump switch.
-- Nothing of those is replaced here. Run it as the owner role (postgres): that role then owns both functions, and it
-- is the role the client API connects as, so no grant is needed (execute is revoked from public and never given to
-- coach_api, anon or authenticated).
--
-- CONTRACT 1 (client_workouts_v1): the client side is built against exactly this shape; a breaking change becomes
-- client_workouts_v2 and v1 keeps working. api/test/client-contract-stub.sql is the standalone copy for their CI.
--   * The client API passes the signed-in user's OWN id. Rows come back only while that user has an ACTIVE
--     coach.client_links row and an ACTIVE coach.gym_clients row in the same gym; otherwise the empty answer.
--   * training_enabled false: workouts is empty (services are still returned).
--   * Only type 'workout' or 'rest', only PUBLISHED rows (published_at is not null) that are not soft-deleted
--     (deleted_at is null), only days from p_from to p_to; over 120 days or upside down raises. It reads the
--     published workout_exercises and exercise_sets rows, never the working copy (calendar_activities.draft).
--   * startTime and sessionLabel are always null (the phone shows no time of day).
--   * name is workout_exercises.exercise_name.
--   * Never returned: comments of any kind, client notes, plans, templates, programs, other clients' rows, gym,
--     author or audit ids.
--   * With more than one active gym, every gym is included; coach and services come from the latest started link.
-- security definer: it runs with the owner's rights, so row level security does NOT apply; it filters every row by
-- p_client_user_id itself and never uses coach.current_gym_id().

-- ---------------------------------------------------------------------------------------------------------
-- The plan version the phone compares (C8), built from coach.client_plan_versions: one entry per gym where the
-- client is active, e.g. '3f2a...:5'. The gym id is part of the text, so adding or removing a gym changes it and an
-- old value cannot come back. '0' when the client has no active link, so it equals what client_workouts_v1 says
-- for the empty answer.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.client_plan_version_v1(p_client_user_id uuid) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((
    select pg_catalog.string_agg(v.gym_id::text || ':' || v.version::text, ',' order by v.gym_id)
      from coach.client_plan_versions v
     where v.client_user_id = p_client_user_id
       and exists (
         select 1 from coach.client_links l
           join coach.gym_clients c on c.gym_id = l.gym_id and c.client_user_id = l.client_user_id and c.status = 'active'
          where l.gym_id = v.gym_id and l.client_user_id = v.client_user_id and l.status = 'active')
  ), '0')
$$;
revoke all on function coach.client_plan_version_v1(uuid) from public;

-- Clients who already have published entries but no version row yet get one, so their version is not '0'.
insert into coach.client_plan_versions (gym_id, client_user_id, version)
select distinct a.gym_id, a.client_user_id, 1
  from coach.calendar_activities a
  join coach.gym_clients c on c.gym_id = a.gym_id and c.client_user_id = a.client_user_id
 where a.published_at is not null and a.deleted_at is null
on conflict (gym_id, client_user_id) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- Bump helper for the triggers below: the same upsert as coach.bump_plan_version, for many (gym, client) pairs at
-- once, given as a jsonb array of {"g": gym id, "c": client id}. It skips a client who no longer exists in that gym
-- (the version row has a foreign key to gym_clients) and does nothing while coach.defer_plan_bump = 'on', because
-- then the program API raises each client's version once itself at the end (P4).
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.bump_client_plan_versions(p_pairs jsonb) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into coach.client_plan_versions as v (gym_id, client_user_id, version, changed_at)
  select distinct t.g, t.c, 1, pg_catalog.now()
    from pg_catalog.jsonb_to_recordset(p_pairs) as t(g uuid, c uuid)
   where t.g is not null and t.c is not null
     and coalesce(pg_catalog.current_setting('coach.defer_plan_bump', true), '') <> 'on'
     and exists (select 1 from coach.gym_clients gc where gc.gym_id = t.g and gc.client_user_id = t.c)
  on conflict (gym_id, client_user_id) do update set version = v.version + 1, changed_at = pg_catalog.now()
$$;
revoke all on function coach.bump_client_plan_versions(jsonb) from public;

-- ---------------------------------------------------------------------------------------------------------
-- What coach.bump_plan_version (calendar_activities) does not see. Statement-level triggers with transition tables,
-- so a bulk change is one bump per client. A transition table can name only one kind of event, so each table has an
-- insert, an update and a delete trigger, and one function tells them apart with TG_OP. Exercises and sets count
-- only when their workout is published and not deleted (the phone never sees a draft). When a whole workout is
-- deleted its exercises go with it; the activity trigger counted that, so a missing activity here is ignored.
-- ---------------------------------------------------------------------------------------------------------

-- workout_exercises: the client is the one of the activity the exercise belongs to. A template's exercises
-- (no activity) belong to no client. When a whole activity is deleted its exercises go with it; the activity
-- trigger has already counted that, so a missing activity here is expected and ignored.
create or replace function coach.plan_version_exercises() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', a.gym_id, 'c', a.client_user_id)) from new_rows x join coach.calendar_activities a on a.id = x.activity_id and a.published_at is not null and a.deleted_at is null));
  elsif tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', a.gym_id, 'c', a.client_user_id)) from old_rows x join coach.calendar_activities a on a.id = x.activity_id and a.published_at is not null and a.deleted_at is null));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', u.g, 'c', u.c)) from (
        select a.gym_id g, a.client_user_id c from new_rows x join coach.calendar_activities a on a.id = x.activity_id and a.published_at is not null and a.deleted_at is null
        union
        select a.gym_id, a.client_user_id from old_rows x join coach.calendar_activities a on a.id = x.activity_id and a.published_at is not null and a.deleted_at is null) u));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_exercises() from public;
create trigger plan_version_insert after insert on coach.workout_exercises
  referencing new table as new_rows for each statement execute function coach.plan_version_exercises();
create trigger plan_version_update after update on coach.workout_exercises
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_exercises();
create trigger plan_version_delete after delete on coach.workout_exercises
  referencing old table as old_rows for each statement execute function coach.plan_version_exercises();

-- exercise_sets: through their exercise to its activity (same remark as above for cascades).
create or replace function coach.plan_version_sets() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', a.gym_id, 'c', a.client_user_id))
        from new_rows s join coach.workout_exercises e on e.id = s.workout_exercise_id join coach.calendar_activities a on a.id = e.activity_id and a.published_at is not null and a.deleted_at is null));
  elsif tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', a.gym_id, 'c', a.client_user_id))
        from old_rows s join coach.workout_exercises e on e.id = s.workout_exercise_id join coach.calendar_activities a on a.id = e.activity_id and a.published_at is not null and a.deleted_at is null));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', u.g, 'c', u.c)) from (
        select a.gym_id g, a.client_user_id c from new_rows s join coach.workout_exercises e on e.id = s.workout_exercise_id join coach.calendar_activities a on a.id = e.activity_id and a.published_at is not null and a.deleted_at is null
        union
        select a.gym_id, a.client_user_id from old_rows s join coach.workout_exercises e on e.id = s.workout_exercise_id join coach.calendar_activities a on a.id = e.activity_id and a.published_at is not null and a.deleted_at is null) u));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_sets() from public;
create trigger plan_version_insert after insert on coach.exercise_sets
  referencing new table as new_rows for each statement execute function coach.plan_version_sets();
create trigger plan_version_update after update on coach.exercise_sets
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_sets();
create trigger plan_version_delete after delete on coach.exercise_sets
  referencing old table as old_rows for each statement execute function coach.plan_version_sets();

-- gym_clients: what the phone sees of it is the client's status and the two switches it is told about
-- (training and autonomy). Any other column (goal, tags, nutrition switch, updated_at) is not a change.
create or replace function coach.plan_version_gym_clients() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((select jsonb_agg(jsonb_build_object('g', gym_id, 'c', client_user_id)) from new_rows));
  elsif tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((select jsonb_agg(jsonb_build_object('g', gym_id, 'c', client_user_id)) from old_rows));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id))
        from new_rows n join old_rows o on o.gym_id = n.gym_id and o.client_user_id = n.client_user_id
       where (n.status, n.training_enabled, n.autonomy_enabled) is distinct from (o.status, o.training_enabled, o.autonomy_enabled)));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_gym_clients() from public;
create trigger plan_version_insert after insert on coach.gym_clients
  referencing new table as new_rows for each statement execute function coach.plan_version_gym_clients();
create trigger plan_version_update after update on coach.gym_clients
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_gym_clients();
create trigger plan_version_delete after delete on coach.gym_clients
  referencing old table as old_rows for each statement execute function coach.plan_version_gym_clients();

-- client_links: who the coach is and when the link started or ended.
create or replace function coach.plan_version_links() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((select jsonb_agg(jsonb_build_object('g', gym_id, 'c', client_user_id)) from new_rows));
  elsif tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((select jsonb_agg(jsonb_build_object('g', gym_id, 'c', client_user_id)) from old_rows));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id))
        from new_rows n join old_rows o on o.id = n.id
       where (n.gym_id, n.coach_user_id, n.status, n.started_at, n.ended_at) is distinct from (o.gym_id, o.coach_user_id, o.status, o.started_at, o.ended_at)));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_links() from public;
create trigger plan_version_insert after insert on coach.client_links
  referencing new table as new_rows for each statement execute function coach.plan_version_links();
create trigger plan_version_update after update on coach.client_links
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_links();
create trigger plan_version_delete after delete on coach.client_links
  referencing old table as old_rows for each statement execute function coach.plan_version_links();

-- A gym's own exercise (coach.exercises): a change to its name, equipment or video, or its deletion, is a change
-- for every client with a workout that uses it. (A new exercise is used by nobody yet. Deleting one also sets
-- custom_exercise_id to null on the workout rows, which their own trigger counts as well.)
create or replace function coach.plan_version_custom_exercises() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', a.gym_id, 'c', a.client_user_id))
        from old_rows o join coach.workout_exercises e on e.custom_exercise_id = o.id join coach.calendar_activities a on a.id = e.activity_id and a.published_at is not null and a.deleted_at is null));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', a.gym_id, 'c', a.client_user_id))
        from new_rows n join old_rows o on o.id = n.id
        join coach.workout_exercises e on e.custom_exercise_id = n.id join coach.calendar_activities a on a.id = e.activity_id and a.published_at is not null and a.deleted_at is null
       where (n.name, n.equipment, n.video_url) is distinct from (o.name, o.equipment, o.video_url)));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_custom_exercises() from public;
create trigger plan_version_update after update on coach.exercises
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_custom_exercises();
create trigger plan_version_delete after delete on coach.exercises
  referencing old table as old_rows for each statement execute function coach.plan_version_custom_exercises();

-- member_profiles: the coach's display name is shown to the client ("Set by Asha"). A change for every client
-- with an active link to that coach.
create or replace function coach.plan_version_member_profiles() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', l.gym_id, 'c', l.client_user_id))
        from new_rows n join coach.client_links l on l.coach_user_id = n.user_id and l.status = 'active'));
  elsif tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', l.gym_id, 'c', l.client_user_id))
        from old_rows o join coach.client_links l on l.coach_user_id = o.user_id and l.status = 'active'));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', l.gym_id, 'c', l.client_user_id))
        from new_rows n join old_rows o on o.user_id = n.user_id
        join coach.client_links l on l.coach_user_id = n.user_id and l.status = 'active'
       where n.display_name is distinct from o.display_name));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_member_profiles() from public;
create trigger plan_version_insert after insert on coach.member_profiles
  referencing new table as new_rows for each statement execute function coach.plan_version_member_profiles();
create trigger plan_version_update after update on coach.member_profiles
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_member_profiles();
create trigger plan_version_delete after delete on coach.member_profiles
  referencing old table as old_rows for each statement execute function coach.plan_version_member_profiles();

-- ---------------------------------------------------------------------------------------------------------
-- The read function.
-- ---------------------------------------------------------------------------------------------------------
create or replace function coach.client_workouts_v1(p_client_user_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_coach uuid;
  v_training boolean;
  v_autonomy boolean;
  v_workouts jsonb;
begin
  if p_client_user_id is null or p_from is null or p_to is null then
    raise exception 'client_workouts_v1: client, from and to are required' using errcode = '22023';
  end if;
  if p_to < p_from or (p_to - p_from) + 1 > 120 then
    raise exception 'client_workouts_v1: the range must be 1 to 120 days' using errcode = '22023';
  end if;

  -- The most recently started active link, with that gym's switches.
  select l.coach_user_id, c.training_enabled, c.autonomy_enabled
    into v_coach, v_training, v_autonomy
    from coach.client_links l
    join coach.gym_clients c on c.gym_id = l.gym_id and c.client_user_id = l.client_user_id and c.status = 'active'
   where l.client_user_id = p_client_user_id and l.status = 'active'
   order by l.started_at desc, l.id
   limit 1;
  if not found then
    return '{"contract":1,"version":"0","coach":null,"services":null,"workouts":[]}'::jsonb;
  end if;

  select coalesce(jsonb_agg(w.item order by w.day, w.position, w.created_at, w.id), '[]'::jsonb)
    into v_workouts
    from (
      select a.day, a.position, a.created_at, a.id,
             jsonb_build_object(
               'id', a.id,
               'day', a.day,
               'position', a.position,
               'type', a.type,
               'title', a.title,
               -- The phone shows no time of day (it was dropped), so these two are ALWAYS null, whatever is stored.
               'startTime', null,
               'sessionLabel', null,
               'coachNote', a.coach_note,
               'status', a.status,
               'exercises', case when a.type = 'rest' then '[]'::jsonb else (
                 select coalesce(jsonb_agg(
                   jsonb_build_object(
                     'id', e.id,
                     'position', e.position,
                     'label', e.label,
                     'block', e.block,
                     'supersetGroup', e.superset_group,
                     'exerciseCode', e.exercise_code,
                     'custom', case when ce.id is null then null else jsonb_build_object(
                       'id', ce.id, 'name', ce.name, 'equipment', ce.equipment, 'videoUrl', ce.video_url) end,
                     'name', e.exercise_name,
                     'coachNote', e.coach_note,
                     'demoVideoUrl', e.demo_video_url,
                     'sets', (
                       select coalesce(jsonb_agg(
                         jsonb_build_object(
                           'position', s.position,
                           'reps', s.reps,
                           'weightGrams', s.weight_grams,
                           'durationSeconds', s.duration_seconds,
                           'distanceMetres', s.distance_metres,
                           'tempo', s.tempo,
                           'rpe', s.rpe,
                           'restSeconds', s.rest_seconds,
                           'perSide', s.per_side,
                           'note', s.note
                         ) order by s.position), '[]'::jsonb)
                         from coach.exercise_sets s
                        where s.workout_exercise_id = e.id)
                   ) order by e.position), '[]'::jsonb)
                   from coach.workout_exercises e
                   left join coach.exercises ce on ce.id = e.custom_exercise_id
                  where e.activity_id = a.id) end
             ) as item
        from coach.calendar_activities a
        join coach.client_links l on l.gym_id = a.gym_id and l.client_user_id = a.client_user_id and l.status = 'active'
        join coach.gym_clients c on c.gym_id = a.gym_id and c.client_user_id = a.client_user_id and c.status = 'active' and c.training_enabled
       where a.client_user_id = p_client_user_id
         and a.type in ('workout', 'rest')
         and a.published_at is not null
         and a.deleted_at is null
         and a.day between p_from and p_to
    ) w;

  return jsonb_build_object(
    'contract', 1,
    'version', coach.client_plan_version_v1(p_client_user_id),
    'coach', jsonb_build_object('name', (select p.display_name from coach.member_profiles p where p.user_id = v_coach)),
    'services', jsonb_build_object('training', v_training, 'autonomy', v_autonomy),
    'workouts', v_workouts
  );
end
$$;

-- Not callable by everyone, and not by coach_api: the coach web API has no business reading what the phone reads.
-- The client API connects as the owner role (postgres), which owns this function; no grant is needed.
revoke all on function coach.client_workouts_v1(uuid, date, date) from public;
