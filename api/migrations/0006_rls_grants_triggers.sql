-- Row level security by gym, grants for the API role, and updated_at triggers (CW-ADR-025).
-- Row level security applies to coach_api because it does not own the tables. The owner (the
-- migration runner) bypasses it, which is why the API must never connect as the owner.

do $$
declare
  t text;
begin
  -- Tables where every row belongs to one gym.
  foreach t in array array[
    'gym_settings', 'gym_members', 'invitations', 'client_links', 'alert_settings', 'alert_snoozes',
    'gym_clients', 'client_tags', 'client_tag_links', 'exercises', 'trainings', 'calendar_activities',
    'client_plans', 'diet_plans', 'diet_plan_meals', 'diet_plan_options', 'diet_plan_option_items',
    'activity_comments', 'activity_reactions', 'activity_attachments', 'lifestyle_targets',
    'habit_logs', 'coach_tasks', 'notifications'
  ] loop
    execute format('alter table coach.%I enable row level security', t);
    execute format(
      'create policy gym_isolation on coach.%I to coach_api using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id())', t);
    execute format('grant select, insert, update, delete on coach.%I to coach_api', t);
  end loop;

  -- Tables where gym_id is null for built-in rows every gym can read, and set for a gym's own.
  foreach t in array array[
    'workout_templates', 'workout_exercises', 'exercise_sets', 'programs', 'program_weeks',
    'program_days', 'exercise_synonyms', 'ref_values'
  ] loop
    execute format('alter table coach.%I enable row level security', t);
    execute format(
      'create policy read_builtin_and_own on coach.%I for select to coach_api using (gym_id is null or gym_id = coach.current_gym_id())', t);
    execute format(
      'create policy insert_own on coach.%I for insert to coach_api with check (gym_id = coach.current_gym_id())', t);
    execute format(
      'create policy update_own on coach.%I for update to coach_api using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id())', t);
    execute format(
      'create policy delete_own on coach.%I for delete to coach_api using (gym_id = coach.current_gym_id())', t);
    execute format('grant select, insert, update, delete on coach.%I to coach_api', t);
  end loop;
end
$$;

-- gyms: the API sees only its own gym.
alter table coach.gyms enable row level security;
create policy own_gym on coach.gyms to coach_api
  using (id = coach.current_gym_id()) with check (id = coach.current_gym_id());
grant select, insert, update, delete on coach.gyms to coach_api;

-- audit_log: insert and read only, scoped to the gym.
alter table coach.audit_log enable row level security;
create policy gym_read on coach.audit_log for select to coach_api using (gym_id = coach.current_gym_id());
create policy gym_insert on coach.audit_log for insert to coach_api with check (gym_id = coach.current_gym_id());
grant select, insert on coach.audit_log to coach_api;

-- exercise_patterns: shared reference data, read only.
alter table coach.exercise_patterns enable row level security;
create policy read_all on coach.exercise_patterns for select to coach_api using (true);
grant select on coach.exercise_patterns to coach_api;

-- Keep updated_at current on every table that has the column.
do $$
declare
  r record;
begin
  for r in
    select table_name from information_schema.columns
    where table_schema = 'coach' and column_name = 'updated_at'
  loop
    execute format(
      'create trigger touch_updated_at before update on coach.%I for each row execute function coach.touch_updated_at()',
      r.table_name);
  end loop;
end
$$;
