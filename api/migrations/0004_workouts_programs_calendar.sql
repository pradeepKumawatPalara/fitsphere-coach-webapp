-- Workout builder, programs, trainings and the client calendar.
-- gym_id is null on built-in (FitSphere ready-made) workouts and programs, set on a gym's own.

create table coach.workout_templates (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  owner_user_id uuid references app.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  workout_label text,
  coach_note text check (char_length(coach_note) <= 1000),
  warmup_text text check (char_length(warmup_text) <= 1000),
  cooldown_text text check (char_length(cooldown_text) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workout_templates_gym on coach.workout_templates (gym_id);

create table coach.programs (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  owner_user_id uuid references app.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 1000),
  type text not null default 'standard' check (type in ('standard', 'live')),
  level text not null default 'all' check (level in ('beginner', 'intermediate', 'advanced', 'all')),
  is_template boolean not null default false,
  clients_can_comment boolean not null default true,
  clients_can_message_coach boolean not null default true,
  clients_can_upload_videos boolean not null default false,
  show_past_days integer check (show_past_days >= 0),          -- null = all past workouts
  show_upcoming_days integer check (show_upcoming_days >= 0),  -- null = all; 7 = this week only
  version integer not null default 1 check (version >= 1),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (gym_id is not null or is_template)
);
create index programs_gym on coach.programs (gym_id) where archived_at is null;

create table coach.program_weeks (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  program_id uuid not null references coach.programs (id) on delete cascade,
  week_no smallint not null check (week_no between 1 and 104),
  name text check (char_length(name) between 1 and 40),
  unique (program_id, week_no)
);

-- A program given to one client. Bulk assignment shares assignment_batch_id.
create table coach.trainings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  client_user_id uuid not null,
  program_id uuid not null references coach.programs (id) on delete restrict,
  assignment_batch_id uuid,
  assigned_by_user_id uuid references app.users (id) on delete set null,
  start_date date not null,
  start_from_day integer not null default 1 check (start_from_day >= 1),
  keep_in_sync boolean not null default true,
  status text not null default 'active' check (status in ('active', 'completed', 'removed')),
  removed_at timestamptz,
  program_version_synced integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  check ((status = 'removed') = (removed_at is not null))
);
create index trainings_client on coach.trainings (gym_id, client_user_id, status);
create index trainings_program on coach.trainings (program_id);
create index trainings_batch on coach.trainings (assignment_batch_id) where assignment_batch_id is not null;

-- One item on a client's calendar. A workout here has its own copy of the exercises
-- (workout_exercises.activity_id), so editing a day never changes the template.
create table coach.calendar_activities (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  client_user_id uuid not null,
  day date not null,
  type text not null check (type in ('workout', 'meal', 'rest', 'lifestyle')),
  position integer not null default 0,
  title text check (char_length(title) <= 80),
  status text not null default 'planned' check (status in ('planned', 'done', 'missed')),
  moved_from_day date,
  coach_note text check (char_length(coach_note) <= 1000),
  training_id uuid references coach.trainings (id) on delete set null,
  workout_template_id uuid references coach.workout_templates (id) on delete set null,
  created_by_user_id uuid references app.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade
);
create index calendar_activities_client_day on coach.calendar_activities (gym_id, client_user_id, day);
create index calendar_activities_training on coach.calendar_activities (training_id) where training_id is not null;

-- Exercises of a workout template, or of one calendar workout (exactly one of the two).
create table coach.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  workout_id uuid references coach.workout_templates (id) on delete cascade,
  activity_id uuid references coach.calendar_activities (id) on delete cascade,
  position integer not null check (position >= 0),
  label text check (char_length(label) <= 4),                  -- A1, B1
  block text not null default 'main' check (block in ('main', 'conditioning')),
  exercise_code text,                                           -- app.exercises.code, no foreign key (replaced whole)
  custom_exercise_id uuid references coach.exercises (id) on delete set null,
  exercise_name text not null check (char_length(exercise_name) between 1 and 80),
  superset_group smallint,
  coach_note text check (char_length(coach_note) <= 500),
  demo_video_url text check (demo_video_url ~ '^https?://' and char_length(demo_video_url) <= 500),
  check ((workout_id is not null) <> (activity_id is not null)),
  check (exercise_code is not null or custom_exercise_id is not null),
  check (activity_id is null or gym_id is not null)
);
create unique index workout_exercises_template_position on coach.workout_exercises (workout_id, position) where workout_id is not null;
create unique index workout_exercises_activity_position on coach.workout_exercises (activity_id, position) where activity_id is not null;

create table coach.exercise_sets (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  workout_exercise_id uuid not null references coach.workout_exercises (id) on delete cascade,
  position integer not null check (position >= 0),
  reps integer check (reps between 1 and 200),
  weight_grams integer check (weight_grams between 100 and 500000),   -- grams, like app.workouts
  tempo text check (char_length(tempo) <= 10),                         -- e.g. 20X1
  rpe numeric(3,1) check (rpe between 1 and 10),
  rest_seconds integer check (rest_seconds between 0 and 3600),
  duration_seconds integer check (duration_seconds between 1 and 86400),
  distance_metres integer check (distance_metres between 1 and 500000),
  per_side boolean not null default false,
  note text check (char_length(note) <= 200),
  unique (workout_exercise_id, position)
);

-- Which workout sits on which day of a program. Standard programs use week_no + day_no,
-- live programs use a calendar date.
create table coach.program_days (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  program_id uuid not null references coach.programs (id) on delete cascade,
  week_no smallint,
  day_no smallint check (day_no between 1 and 7),
  calendar_date date,
  position integer not null default 0,
  workout_id uuid references coach.workout_templates (id) on delete set null,
  rest_note text check (char_length(rest_note) <= 200),
  foreign key (program_id, week_no) references coach.program_weeks (program_id, week_no) on delete cascade,
  check (
    (week_no is not null and day_no is not null and calendar_date is null)
    or (week_no is null and day_no is null and calendar_date is not null)
  ),
  check (workout_id is not null or rest_note is not null)
);
create index program_days_program on coach.program_days (program_id, week_no, day_no);
