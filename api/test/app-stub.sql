-- A minimal copy of the client app's `app` tables, with only the columns the coach migrations
-- use, so the migrations can be tested without the client repo. Synthetic, never real data.
-- Column names and types follow docs/contracts/data-model.md in the client repo.
create schema app;

create table app.users (
  id uuid primary key default gen_random_uuid(),
  auth_subject text unique,
  email text not null unique,
  onboarded_at timestamptz,
  age_confirmed_at timestamptz not null default now(),
  age_confirmation_text_version text not null default '2026-10-27'
);
create table app.profiles (
  user_id uuid primary key references app.users (id) on delete cascade,
  name text, date_of_birth date, sex text, height_mm integer, phone text,
  address_line1 text, address_line2 text, city text, state text, pin_code text, photo_media_id uuid,
  set_at timestamptz not null default now()
);
create table app.user_roles (
  user_id uuid not null references app.users (id) on delete cascade,
  role text not null check (role in ('personal', 'coach', 'head_coach')),
  primary key (user_id, role)
);
create table app.workouts (
  user_id uuid not null references app.users (id) on delete cascade, id uuid not null,
  day date not null, exercises jsonb, recorded_at timestamptz not null default now(),
  timer_started_at timestamptz, timer_counted_seconds integer, timer_running_since timestamptz,
  timer_done_at timestamptz, deleted_at timestamptz, primary key (user_id, id)
);
-- A coach workout's progress on the client's phone (client repo migration 0044, D-177): one row per workout.
create table app.coach_workout_progress (
  user_id uuid not null references app.users (id) on delete cascade,
  day date not null, workout_id text not null,
  logs jsonb not null default '{}', saved_at timestamptz,
  timer_started_at timestamptz, timer_running_since timestamptz, timer_done_at timestamptz,
  timer_counted_seconds integer,
  changed_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, day, workout_id)
);
-- Photo rows (client repo 0010): a coach workout's photo has kind 'coach_workout' (their D-177).
create table app.media (
  user_id uuid not null references app.users (id) on delete cascade, id uuid not null,
  meal_id uuid, created_at timestamptz not null default now(), deleted_at timestamptz,
  files_removed_at timestamptz, kind text not null default 'meal', photo_bytes integer, thumbnail_bytes integer,
  primary key (user_id, id)
);
create table app.meals (
  user_id uuid not null references app.users (id) on delete cascade, id uuid not null,
  day date not null, meal_type text, tags text[] not null default '{}', items jsonb,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fibre_g numeric,
  recorded_at timestamptz not null default now(), deleted_at timestamptz, primary key (user_id, id)
);
create table app.weigh_ins (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references app.users (id) on delete cascade,
  day date not null, weight_grams integer not null, source text not null default 'manual',
  recorded_at timestamptz not null default now(),
  unique (user_id, day)
);
create table app.measurements (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references app.users (id) on delete cascade,
  day date not null, upper_waist_mm integer not null, lower_waist_mm integer not null, chest_mm integer,
  hips_mm integer, arm_mm integer, thigh_mm integer, notes text, recorded_at timestamptz not null default now()
);
create table app.step_counts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references app.users (id) on delete cascade,
  day date not null, steps integer not null, source text not null default 'manual',
  recorded_at timestamptz not null default now(),
  unique (user_id, day)
);
create table app.sleep_logs (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references app.users (id) on delete cascade,
  day date not null, sleep_minutes integer not null,
  recorded_at timestamptz not null default now()
);
create table app.water_logs (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references app.users (id) on delete cascade,
  day date not null, water_ml integer not null, recorded_at timestamptz not null default now()
);
create table app.targets (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references app.users (id) on delete cascade,
  kind text not null, day date not null, value integer not null,
  set_by_user_id uuid references app.users (id) on delete set null, set_at timestamptz not null default now(),
  unique (user_id, kind, day)
);
create table app.exercises (
  code text primary key, name text not null, exercise_group text not null, log_type text not null,
  aliases text[] not null default '{}'
);
create table app.exercise_details (
  library_row integer primary key, exercise_code text not null references app.exercises (code) on delete cascade,
  primary_muscle text, muscles_worked text[], equipment text, tags text[], video_url text
);

-- Like the real tables: row level security on, no policies, so only the owner can read them.
alter table app.users enable row level security;
alter table app.profiles enable row level security;
alter table app.workouts enable row level security;
alter table app.coach_workout_progress enable row level security;
alter table app.media enable row level security;
alter table app.meals enable row level security;
alter table app.weigh_ins enable row level security;
alter table app.measurements enable row level security;
alter table app.step_counts enable row level security;
alter table app.sleep_logs enable row level security;
alter table app.water_logs enable row level security;
alter table app.targets enable row level security;
alter table app.exercises enable row level security;
alter table app.exercise_details enable row level security;
