-- Assigning programs and sending program changes to clients (Programs slice P4, task D09.1, CW-ADR-038).

-- 1. Where a calendar item came from, and whether a coach changed it on the client's calendar (sync then leaves it).
alter table coach.calendar_activities
  add column program_day_id uuid references coach.program_days (id) on delete set null,
  add column coach_edited_at timestamptz;
create index calendar_activities_training_day on coach.calendar_activities (training_id, day) where training_id is not null;

-- 2. The program page's "Send my changes to assigned clients" switch.
alter table coach.programs add column sync_to_clients boolean not null default true;

-- 3. Raising the plan version once per client for a whole assign or publish, instead of once per row. Inside such a
-- transaction the API sets coach.defer_plan_bump = 'on'; the row trigger then skips, and the API calls
-- coach.bump_plan_version_for() once per client at the end. Any other writer is unaffected.
create or replace function coach.bump_plan_version()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  r record;
  visible boolean := false;
begin
  if coalesce(current_setting('coach.defer_plan_bump', true), '') = 'on' then
    return null;
  end if;
  if tg_op = 'DELETE' then
    r := old;
    visible := old.published_at is not null;
  elsif tg_op = 'INSERT' then
    r := new;
    visible := new.published_at is not null and new.deleted_at is null;
  else
    r := new;
    visible := (old.published_at is distinct from new.published_at)
      or (new.published_at is not null and (
        old.day, old.position, old.deleted_at, old.status, old.title, old.coach_note, old.warmup_text, old.cooldown_text, old.type
      ) is distinct from (
        new.day, new.position, new.deleted_at, new.status, new.title, new.coach_note, new.warmup_text, new.cooldown_text, new.type
      ));
  end if;
  if visible and tg_op = 'DELETE' then
    update coach.client_plan_versions set version = version + 1, changed_at = now()
      where gym_id = r.gym_id and client_user_id = r.client_user_id;
  elsif visible then
    insert into coach.client_plan_versions as v (gym_id, client_user_id, version, changed_at)
    values (r.gym_id, r.client_user_id, 1, now())
    on conflict (gym_id, client_user_id) do update set version = v.version + 1, changed_at = now();
  end if;
  return null;
end
$$;

-- Raises one client's plan version, for a client of the current gym only.
create or replace function coach.bump_plan_version_for(p_client uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  g uuid := coach.current_gym_id();
begin
  if g is null or not exists (select 1 from coach.gym_clients where gym_id = g and client_user_id = p_client) then
    return;
  end if;
  insert into coach.client_plan_versions as v (gym_id, client_user_id, version, changed_at)
  values (g, p_client, 1, now())
  on conflict (gym_id, client_user_id) do update set version = v.version + 1, changed_at = now();
end
$$;
revoke all on function coach.bump_plan_version_for(uuid) from public;
grant execute on function coach.bump_plan_version_for(uuid) to coach_api;

-- 4. Each client's active programs with their settings, for the client app (granted by the client repo, as the other
-- coach_client views).
create view coach_client.plan_trainings as
  select t.id as training_id, t.gym_id, t.client_user_id, t.program_id, p.name as program_name, p.type as program_type,
         t.start_date, p.clients_can_comment, p.clients_can_message_coach, p.clients_can_upload_videos,
         p.show_past_days, p.show_upcoming_days
  from coach.trainings t
  join coach.programs p on p.id = t.program_id
  where t.status = 'active';
