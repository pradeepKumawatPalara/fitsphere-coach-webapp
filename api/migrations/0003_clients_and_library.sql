-- Gym clients, tags, custom exercises, exercise search helpers.

-- The gym's side of a client. The client's own details (name, birth date, phone ...) stay in
-- app.users and app.profiles and are read through the coach_read views.
create table coach.gym_clients (
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  client_user_id uuid not null references app.users (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'archived')),
  started_at timestamptz not null default now(),
  archived_at timestamptz,
  goal text,
  referred_by text check (char_length(referred_by) between 1 and 100),
  time_zone text,
  training_enabled boolean not null default true,
  nutrition_enabled boolean not null default true,
  checkins_enabled boolean not null default true,
  touchpoints_enabled boolean not null default true,
  autonomy_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (gym_id, client_user_id),
  check ((status = 'archived') = (archived_at is not null))
);
create index gym_clients_client on coach.gym_clients (client_user_id);

create table coach.client_tags (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index client_tags_name on coach.client_tags (gym_id, lower(name));

create table coach.client_tag_links (
  gym_id uuid not null,
  client_user_id uuid not null,
  tag_id uuid not null references coach.client_tags (id) on delete cascade,
  primary key (tag_id, client_user_id),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade
);
create index client_tag_links_client on coach.client_tag_links (gym_id, client_user_id);

-- Exercises a gym adds on top of FitSphere's library (app.exercises).
create table coach.exercises (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  owner_user_id uuid references app.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  equipment text check (char_length(equipment) between 1 and 40),
  movement_pattern text,
  video_url text check (video_url ~ '^https?://' and char_length(video_url) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index exercises_name on coach.exercises (gym_id, lower(name));

-- Movement pattern for FitSphere's own exercises, kept here so app.exercises stays unchanged.
-- No foreign key: app.exercises is replaced whole by its importer.
create table coach.exercise_patterns (
  exercise_code text not null,
  movement_pattern text not null,
  primary key (exercise_code, movement_pattern)
);

-- "Close match" search ("Dumble" finds dumbbell). gym_id null = built in (CW-ADR-026).
create table coach.exercise_synonyms (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid references coach.gyms (id) on delete cascade,
  term text not null check (char_length(term) between 1 and 60),
  matches text[] not null check (cardinality(matches) >= 1)
);
create index exercise_synonyms_gym on coach.exercise_synonyms (gym_id);
