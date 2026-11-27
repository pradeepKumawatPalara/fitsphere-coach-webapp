-- Client plans, diet plans, comments, reactions, attachments, habits, tasks, notifications, audit.

-- A stretch of days with priorities (the design's "Plans"). Coach-only. No overlap per client.
create table coach.client_plans (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  client_user_id uuid not null,
  start_date date not null,
  end_date date not null,
  length_value integer not null check (length_value >= 1),
  length_unit text not null check (length_unit in ('days', 'weeks')),
  priorities text[] not null default '{}',
  daily_notes jsonb not null default '{}'::jsonb,   -- {"mon": "...", "tue": "..."}, repeats weekly
  created_by_user_id uuid references app.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  check (end_date >= start_date),
  check (end_date - start_date <= 364),
  exclude using gist (
    gym_id with =, client_user_id with =, daterange(start_date, end_date, '[]') with &&
  )
);

-- Diet plan as the client app expects it (REQ-PLAN-008): meals by slot, 1 to 3 options each.
create table coach.diet_plans (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  client_user_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  start_date date not null,
  end_date date not null,
  set_by_user_id uuid references app.users (id) on delete set null,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  check (end_date >= start_date)
);
create index diet_plans_client on coach.diet_plans (gym_id, client_user_id, end_date);

create table coach.diet_plan_meals (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  diet_plan_id uuid not null references coach.diet_plans (id) on delete cascade,
  slot text not null check (slot in ('breakfast', 'lunch', 'snack', 'dinner')),
  unique (diet_plan_id, slot)
);

create table coach.diet_plan_options (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  meal_id uuid not null references coach.diet_plan_meals (id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  name text not null check (char_length(name) between 1 and 80),
  kcal numeric(8,2) check (kcal >= 0),
  protein_g numeric(8,2) check (protein_g >= 0),
  unique (meal_id, position)
);

create table coach.diet_plan_option_items (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  option_id uuid not null references coach.diet_plan_options (id) on delete cascade,
  position smallint not null default 0,
  ingredient text not null check (char_length(ingredient) between 1 and 80),
  quantity numeric(10,2) not null check (quantity > 0),
  unit text not null check (unit in ('grams', 'scoops', 'tablespoons', 'pieces')),
  is_protein_source boolean not null default false
);
create index diet_plan_option_items_option on coach.diet_plan_option_items (option_id);

-- Conversation on a calendar item. visibility 'private' is a coach-only note.
create table coach.activity_comments (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  activity_id uuid not null references coach.calendar_activities (id) on delete cascade,
  author_user_id uuid references app.users (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  visibility text not null default 'client' check (visibility in ('client', 'private')),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index activity_comments_activity on coach.activity_comments (activity_id, created_at);

create table coach.activity_reactions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  activity_id uuid not null references coach.calendar_activities (id) on delete cascade,
  workout_exercise_id uuid references coach.workout_exercises (id) on delete cascade,  -- null = the whole workout
  author_user_id uuid not null references app.users (id) on delete cascade,
  reaction text not null check (reaction in ('thumbs_up', 'thumbs_down', 'strong', 'fire', 'love', 'celebrate')),
  created_at timestamptz not null default now()
);
create unique index activity_reactions_once on coach.activity_reactions
  (activity_id, coalesce(workout_exercise_id, '00000000-0000-0000-0000-000000000000'::uuid), author_user_id, reaction);

-- Files on a comment or an item. The file is in object storage (CW-ADR-027); only its key is here.
create table coach.activity_attachments (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  activity_id uuid not null references coach.calendar_activities (id) on delete cascade,
  comment_id uuid references coach.activity_comments (id) on delete cascade,
  kind text not null check (kind in ('image', 'video', 'voice_note', 'file')),
  storage_key text not null check (char_length(storage_key) <= 300),
  content_type text not null check (char_length(content_type) <= 100),
  size_bytes bigint not null check (size_bytes > 0),
  uploaded_by_user_id uuid references app.users (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index activity_attachments_activity on coach.activity_attachments (activity_id);

-- Extra habits (water, mobility ...). Calories, protein, steps and sleep stay in app.targets.
create table coach.lifestyle_targets (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  client_user_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  icon text,
  note text check (char_length(note) <= 200),
  target_value numeric(10,2) not null check (target_value >= 0),
  unit text not null,
  tolerance numeric(10,2) not null default 0 check (tolerance >= 0),
  start_date date not null,
  end_date date,
  reminder_time time,
  repeat_rule text not null default 'none' check (repeat_rule in ('none', 'daily', 'every_other_day', 'weekly', 'weekdays')),
  repeat_weeks integer check (repeat_weeks between 1 and 52),
  created_by_user_id uuid references app.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  check (end_date is null or end_date >= start_date)
);
create index lifestyle_targets_client on coach.lifestyle_targets (gym_id, client_user_id);

create table coach.habit_logs (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  client_user_id uuid not null references app.users (id) on delete cascade,
  target_id uuid not null references coach.lifestyle_targets (id) on delete cascade,
  day date not null,
  value numeric(10,2) not null check (value >= 0),
  source text not null default 'client' check (source in ('client', 'coach')),
  recorded_at timestamptz not null default now(),
  unique (target_id, day)
);
create index habit_logs_client_day on coach.habit_logs (gym_id, client_user_id, day);

create table coach.coach_tasks (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  coach_user_id uuid not null references app.users (id) on delete cascade,
  client_user_id uuid,
  text text not null check (char_length(text) between 1 and 300),
  due_date date,
  status text not null default 'todo' check (status in ('todo', 'done')),
  automatic boolean not null default false,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade,
  check ((status = 'done') = (done_at is not null))
);
create index coach_tasks_coach on coach.coach_tasks (gym_id, coach_user_id, status, due_date);

-- The web app's bell. (The phone's own Notifications list belongs to the client app.)
create table coach.notifications (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  recipient_user_id uuid not null references app.users (id) on delete cascade,
  kind text not null check (kind in ('workout_finished', 'meal_logged', 'checkin_sent', 'comment_reply', 'missed_workout')),
  client_user_id uuid references app.users (id) on delete cascade,
  activity_id uuid references coach.calendar_activities (id) on delete cascade,
  text text not null check (char_length(text) <= 300),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_recipient on coach.notifications (recipient_user_id, created_at desc);
create index notifications_unread on coach.notifications (recipient_user_id) where read_at is null;

-- Append-only record of admin actions (add coach, hand-over, deactivate, move client,
-- bulk assign, export). The API role can insert and read, never update or delete.
create table coach.audit_log (
  id bigint generated always as identity primary key,
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  actor_user_id uuid references app.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 60),
  entity text not null check (char_length(entity) between 1 and 60),
  entity_id text,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index audit_log_gym_at on coach.audit_log (gym_id, at desc);
