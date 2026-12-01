-- Workouts: Publish, a working copy for held changes, soft deletes, a per-client plan version, free-text movement
-- patterns per gym, and read-only views for the client app (Programs slice P2, CW-ADR-037).

-- 1. Calendar items: published or draft, a working copy, warm-up and cool-down, soft delete.
-- published_at defaults to now() so every writer that existed before this migration (seed data, the client app's
-- API, tests) keeps creating visible items; the coach calendar API creates drafts by setting it to null on purpose.
-- Existing rows get a value too, so nothing a client can see today disappears.
alter table coach.calendar_activities
  add column published_at timestamptz default now(),
  add column draft jsonb,
  add column warmup_text text check (char_length(warmup_text) <= 1000),
  add column cooldown_text text check (char_length(cooldown_text) <= 1000),
  add column deleted_at timestamptz;
update coach.calendar_activities set published_at = created_at;
create index calendar_activities_client_updated on coach.calendar_activities (gym_id, client_user_id, updated_at);

-- 2. The plan version per client. Raised by the trigger below on every change a client could see; phones compare
-- it with the version they last downloaded. Written only by the trigger function (security definer), so any writer,
-- whatever its role, keeps it right.
create table coach.client_plan_versions (
  gym_id uuid not null,
  client_user_id uuid not null,
  version bigint not null default 0 check (version >= 0),
  changed_at timestamptz not null default now(),
  primary key (gym_id, client_user_id),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade
);
alter table coach.client_plan_versions enable row level security;
create policy gym_read on coach.client_plan_versions for select to coach_api using (gym_id = coach.current_gym_id());
grant select on coach.client_plan_versions to coach_api;

create or replace function coach.bump_plan_version()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  r record;
  visible boolean := false;
begin
  if tg_op = 'DELETE' then
    r := old;
    visible := old.published_at is not null;
  elsif tg_op = 'INSERT' then
    r := new;
    visible := new.published_at is not null and new.deleted_at is null;
  else
    r := new;
    -- A change only to the working copy (draft) or to updated_at is not something the client sees.
    visible := (old.published_at is distinct from new.published_at)
      or (new.published_at is not null and (
        old.day, old.position, old.deleted_at, old.status, old.title, old.coach_note, old.warmup_text, old.cooldown_text, old.type
      ) is distinct from (
        new.day, new.position, new.deleted_at, new.status, new.title, new.coach_note, new.warmup_text, new.cooldown_text, new.type
      ));
  end if;
  if visible and tg_op = 'DELETE' then
    -- A hard delete happens when the client leaves the gym (cascade from gym_clients): raise an existing version,
    -- never create one for a client who is being removed.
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
revoke all on function coach.bump_plan_version() from public;

create trigger bump_plan_version
  after insert or update or delete on coach.calendar_activities
  for each row execute function coach.bump_plan_version();

-- 3. Movement pattern the coach writes for an exercise, kept per gym (free text, CW-ADR-037 point 3).
create table coach.gym_exercise_patterns (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  exercise_code text,
  custom_exercise_id uuid references coach.exercises (id) on delete cascade,
  pattern text not null check (char_length(pattern) between 1 and 40),
  updated_at timestamptz not null default now(),
  check ((exercise_code is not null) <> (custom_exercise_id is not null))
);
create unique index gym_exercise_patterns_code on coach.gym_exercise_patterns (gym_id, exercise_code) where exercise_code is not null;
create unique index gym_exercise_patterns_custom on coach.gym_exercise_patterns (gym_id, custom_exercise_id) where custom_exercise_id is not null;
alter table coach.gym_exercise_patterns enable row level security;
create policy gym_isolation on coach.gym_exercise_patterns to coach_api
  using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id());
grant select, insert, update, delete on coach.gym_exercise_patterns to coach_api;
create trigger touch_updated_at before update on coach.gym_exercise_patterns for each row execute function coach.touch_updated_at();

-- 4. What the client app may read: published items only (deleted ones as tombstones), their exercises and sets, and
-- the plan versions. Drafts and working copies are never here. No grants: the client repo grants these to its API's
-- role when it builds the phone's read path (CW-ADR-037 open point 1).
create schema coach_client;
revoke all on schema coach_client from public;

create view coach_client.plan_versions as
  select gym_id, client_user_id, version, changed_at from coach.client_plan_versions;

create view coach_client.plan_activities as
  select a.id, a.gym_id, a.client_user_id, a.day, a.type, a.position,
         case when a.deleted_at is null then a.title end as title,
         a.status,
         case when a.deleted_at is null then a.coach_note end as coach_note,
         case when a.deleted_at is null then a.warmup_text end as warmup_text,
         case when a.deleted_at is null then a.cooldown_text end as cooldown_text,
         a.training_id, a.published_at, a.updated_at, (a.deleted_at is not null) as deleted
  from coach.calendar_activities a
  where a.published_at is not null;

create view coach_client.plan_exercises as
  select e.id, e.activity_id, a.gym_id, a.client_user_id, e.position, e.label, e.block, e.exercise_code,
         e.custom_exercise_id, e.exercise_name, e.superset_group, e.coach_note, e.demo_video_url
  from coach.workout_exercises e
  join coach.calendar_activities a on a.id = e.activity_id
  where a.published_at is not null and a.deleted_at is null;

create view coach_client.plan_sets as
  select s.id, s.workout_exercise_id, e.activity_id, a.gym_id, a.client_user_id, s.position, s.reps, s.weight_grams,
         s.tempo, s.rpe, s.rest_seconds, s.duration_seconds, s.distance_metres, s.per_side, s.note
  from coach.exercise_sets s
  join coach.workout_exercises e on e.id = s.workout_exercise_id
  join coach.calendar_activities a on a.id = e.activity_id
  where a.published_at is not null and a.deleted_at is null;
