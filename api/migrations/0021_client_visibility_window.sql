-- D06.4 (CW-D-41): the program's "Show past workouts" and "Show upcoming" settings (coach.programs.show_past_days
-- and show_upcoming_days, set in the Program settings dialog) now limit what the client app is given.
--   * A client sees days from (today - show_past_days) to (today + show_upcoming_days - 1). Today is always inside:
--     past 0 means "none before today", upcoming 7 means "this week only" = today and the next 6 days.
--   * null means all. A client on several active programs gets the most generous of them ("all" beats any number).
--     A client with no active program has no limit.
--   * It applies to every published day of the client, including workouts the coach added by hand.
--   * "Today" is the client's own: gym_clients.time_zone, else the gym's time zone.
--   * Nothing else about the contract changes: same keys, same range rules (still 1 to 120 days asked).
-- The answer now depends on the programs a client is on, and on the date. So the plan version is raised when a
-- program's two settings change, and when a client's training starts, ends or is removed. (It does not move on its
-- own at midnight: the phone has to ask again on a new day to see the window slide.)
-- client_workouts_v1 below is 0020's function with the two lateral joins and the two day conditions added.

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
        join coach.gyms gy on gy.id = a.gym_id
        -- the client's own today: their time zone, else the gym's
        cross join lateral (select (now() at time zone coalesce(c.time_zone, gy.timezone))::date as today) d
        -- how far back and ahead this client may see in this gym (CW-D-41): the most generous of their active
        -- programs, where "all" (null) beats any number of days, and no active program means "all"
        cross join lateral (
          select case when coalesce(bool_or(p.show_past_days is null), true) then null else max(p.show_past_days) end as past,
                 case when coalesce(bool_or(p.show_upcoming_days is null), true) then null else max(p.show_upcoming_days) end as upcoming
            from coach.trainings t
            join coach.programs p on p.id = t.program_id
           where t.gym_id = a.gym_id and t.client_user_id = a.client_user_id and t.status = 'active'
        ) lim
       where a.client_user_id = p_client_user_id
         and a.type in ('workout', 'rest')
         and a.published_at is not null
         and a.deleted_at is null
         and a.day between p_from and p_to
         and (lim.past is null or a.day >= d.today - lim.past)
         and (lim.upcoming is null or a.day <= d.today + greatest(lim.upcoming - 1, 0))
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

revoke all on function coach.client_workouts_v1(uuid, date, date) from public;


-- ---------------------------------------------------------------------------------------------------------
-- The version moves when the limit changes. Statement-level triggers, one raise per client per transaction (the
-- helper from 0020 also stays quiet while coach.defer_plan_bump = 'on', as in assign and publish).
-- ---------------------------------------------------------------------------------------------------------

-- A program's two visibility settings changed: everyone with an active training on it.
create or replace function coach.plan_version_program_visibility() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform coach.bump_client_plan_versions((
    select jsonb_agg(jsonb_build_object('g', t.gym_id, 'c', t.client_user_id))
      from new_rows n
      join old_rows o on o.id = n.id
      join coach.trainings t on t.program_id = n.id and t.status = 'active'
     where (n.show_past_days, n.show_upcoming_days) is distinct from (o.show_past_days, o.show_upcoming_days)));
  return null;
end
$$;
revoke all on function coach.plan_version_program_visibility() from public;
create trigger plan_version_visibility after update on coach.programs
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_program_visibility();

-- A training starts, ends or is removed (status change) or is deleted: that client's limit may change.
create or replace function coach.plan_version_trainings() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id)) from new_rows n where n.status = 'active'));
  elsif tg_op = 'DELETE' then
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', o.gym_id, 'c', o.client_user_id)) from old_rows o where o.status = 'active'));
  else
    perform coach.bump_client_plan_versions((
      select jsonb_agg(jsonb_build_object('g', n.gym_id, 'c', n.client_user_id))
        from new_rows n join old_rows o on o.id = n.id
       where (n.status, n.program_id) is distinct from (o.status, o.program_id)));
  end if;
  return null;
end
$$;
revoke all on function coach.plan_version_trainings() from public;
create trigger plan_version_insert after insert on coach.trainings
  referencing new table as new_rows for each statement execute function coach.plan_version_trainings();
create trigger plan_version_update after update on coach.trainings
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_trainings();
create trigger plan_version_delete after delete on coach.trainings
  referencing old table as old_rows for each statement execute function coach.plan_version_trainings();
