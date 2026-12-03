-- CW-D-49: the bell gets its notifications (task D07.3). Two database triggers write into coach.notifications:
--   1. workout_finished: a published calendar workout goes to status 'done' (coach.calendar_activities);
--   2. meal_logged:      the client logs a meal (app.meals, a row of the client app).
-- Missed workouts do not notify yet (nothing happens at the moment of a miss; it needs a daily job).
--
-- Who gets it: the client's assigned coach (the active coach.client_links row) of each gym the client is active in.
-- The head coach is not copied, unless they are the assigned coach. Nothing is written when the client has no coach,
-- is archived, or has that service (training for workouts, nutrition for meals) switched off.
--
-- Safe by design:
--   * The meal trigger sits on the client app's table, so any error inside it is swallowed: it can never fail a
--     client's meal log. The workout trigger does the same, so it never fails the client's "done".
--   * The functions run with the owner's rights (like the read views), so the API's row level security does not
--     stop a write made on the client's behalf. The text holds a name, a title and a meal type only: no food, no
--     calories, no health data.
--   * A bulk writer such as the dummy-data seed can switch the triggers off for its own transaction with
--     set_config('coach.skip_notifications', 'on', true); nobody else sets it.
--   * Additive only: two functions and two triggers. Nothing existing is edited.

-- The name shown in the text: the client's own profile, else what the coach typed, else the email (as migration 0027).
create or replace function coach.notification_client_name(p_gym uuid, p_client uuid) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(
    nullif(pg_catalog.btrim(p.name), ''),
    nullif(pg_catalog.btrim(pg_catalog.concat_ws(' ', cp.first_name, cp.last_name)), ''),
    u.email,
    'A client'
  )
  from (select 1) one
  left join app.profiles p on p.user_id = p_client
  left join coach.client_profiles cp on cp.gym_id = p_gym and cp.client_user_id = p_client
  left join app.users u on u.id = p_client
$$;
revoke all on function coach.notification_client_name(uuid, uuid) from public;

-- 1. Workout finished.
create or replace function coach.notify_workout_finished() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if coalesce(pg_catalog.current_setting('coach.skip_notifications', true), '') <> 'on'
     and new.type = 'workout' and new.status = 'done' and old.status is distinct from 'done'
     and new.published_at is not null and new.deleted_at is null then
    begin
      insert into coach.notifications (gym_id, recipient_user_id, kind, client_user_id, activity_id, text)
      select new.gym_id, l.coach_user_id, 'workout_finished', new.client_user_id, new.id,
             pg_catalog.left(
               coach.notification_client_name(new.gym_id, new.client_user_id) || ' finished '
                 || coalesce(nullif(pg_catalog.btrim(new.title), ''), 'a workout'),
               300)
        from coach.gym_clients c
        join coach.client_links l on l.gym_id = c.gym_id and l.client_user_id = c.client_user_id and l.status = 'active'
       where c.gym_id = new.gym_id and c.client_user_id = new.client_user_id
         and c.status = 'active' and c.training_enabled;
    exception when others then
      null; -- never block the client's save
    end;
  end if;
  return null;
end
$$;
revoke all on function coach.notify_workout_finished() from public;

create trigger notify_workout_finished
  after update of status on coach.calendar_activities
  for each row execute function coach.notify_workout_finished();

-- 2. Meal logged: one notification for each new meal row (not for each food in it, and not for later edits).
create or replace function coach.notify_meal_logged() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if coalesce(pg_catalog.current_setting('coach.skip_notifications', true), '') <> 'on' and new.deleted_at is null then
    begin
      insert into coach.notifications (gym_id, recipient_user_id, kind, client_user_id, text)
      select c.gym_id, l.coach_user_id, 'meal_logged', new.user_id,
             pg_catalog.left(
               coach.notification_client_name(c.gym_id, new.user_id) || ' logged '
                 || coalesce('a ' || nullif(pg_catalog.btrim(lower(new.meal_type)), ''), 'a meal'),
               300)
        from coach.gym_clients c
        join coach.client_links l on l.gym_id = c.gym_id and l.client_user_id = c.client_user_id and l.status = 'active'
       where c.client_user_id = new.user_id and c.status = 'active' and c.nutrition_enabled;
    exception when others then
      null; -- never block the client's meal log
    end;
  end if;
  return null;
end
$$;
revoke all on function coach.notify_meal_logged() from public;

create trigger notify_meal_logged
  after insert on app.meals
  for each row execute function coach.notify_meal_logged();
