-- Gyms, members, invitations, client links, alert settings, reference values.

create table coach.gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table coach.gym_settings (
  gym_id uuid primary key references coach.gyms (id) on delete cascade,
  touchpoint_weekly_goal integer not null default 1 check (touchpoint_weekly_goal between 0 and 50),
  week_reset_day smallint not null default 1 check (week_reset_day between 0 and 6),
  updated_at timestamptz not null default now()
);

-- A coach or head coach in a gym. Their identity is an app.users row.
create table coach.gym_members (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  user_id uuid not null references app.users (id) on delete cascade,
  role text not null check (role in ('head_coach', 'coach')),
  status text not null default 'active' check (status in ('invited', 'active', 'deactivated')),
  invited_at timestamptz,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gym_id, user_id),
  check ((status = 'deactivated') = (deactivated_at is not null))
);
-- One head coach per gym (the design: "a gym has one head coach").
create unique index gym_members_one_head_coach
  on coach.gym_members (gym_id) where role = 'head_coach' and status <> 'deactivated';
create index gym_members_user on coach.gym_members (user_id);

-- Invitations for a client or a coach. The link or membership exists only after acceptance.
create table coach.invitations (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  kind text not null check (kind in ('client', 'coach')),
  email text not null check (email = lower(email)),
  invited_name text check (char_length(invited_name) between 1 and 100),
  role text check (role in ('head_coach', 'coach')),
  invited_by_user_id uuid references app.users (id) on delete set null,
  coach_user_id uuid references app.users (id) on delete set null,
  services jsonb not null default '{}'::jsonb,
  tags text[] not null default '{}',
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled', 'expired')),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  resend_count integer not null default 0 check (resend_count >= 0),
  accepted_user_id uuid references app.users (id) on delete set null,
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'coach') = (role is not null)),
  check ((status = 'accepted') = (accepted_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create unique index invitations_one_pending
  on coach.invitations (gym_id, kind, email) where status = 'pending';
create index invitations_gym_status on coach.invitations (gym_id, status);

-- Who coaches whom (C-D7: our own link, not app.links). A row exists only once the client has
-- accepted (started_at is the acceptance time), so it is also the consent record.
create table coach.client_links (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  coach_user_id uuid not null references app.users (id) on delete cascade,
  client_user_id uuid not null references app.users (id) on delete cascade,
  invitation_id uuid references coach.invitations (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'ended')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text check (end_reason in (
    'removed', 'left', 'switched', 'account_deleted', 'reassigned',
    'coach_deactivated', 'handed_over', 'archived'
  )),
  ended_by_user_id uuid references app.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (coach_user_id <> client_user_id),
  check (
    (status = 'active' and ended_at is null and end_reason is null)
    or (status = 'ended' and ended_at is not null and end_reason is not null)
  )
);
-- One active coach per client per gym (the MVP rule; relax later with a new migration).
create unique index client_links_one_active_coach
  on coach.client_links (gym_id, client_user_id) where status = 'active';
create index client_links_coach on coach.client_links (gym_id, coach_user_id) where status = 'active';

create table coach.alert_settings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  rule text not null check (rule in (
    'missed_workouts_in_row', 'no_food_logged', 'training_under_50', 'nutrition_under_50',
    'protein_under_target', 'no_weigh_in', 'plan_ends_soon', 'checkin_due', 'checkin_overdue',
    'training_due'
  )),
  threshold numeric(8,2),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (gym_id, rule)
);

create table coach.alert_snoozes (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  coach_user_id uuid not null references app.users (id) on delete cascade,
  client_user_id uuid not null references app.users (id) on delete cascade,
  snoozed_until timestamptz not null,
  created_at timestamptz not null default now(),
  unique (coach_user_id, client_user_id)
);

-- Lists that change without a release (client goals, movement patterns, ...). Fixed lists that
-- the code depends on use CHECK constraints instead. gym_id null = built in for every gym.
create table coach.ref_values (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('client_goal', 'movement_pattern', 'habit_unit', 'workout_label')),
  code text not null check (code ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  label text not null check (char_length(label) between 1 and 60),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  gym_id uuid references coach.gyms (id) on delete cascade,
  meta jsonb not null default '{}'::jsonb,
  unique nulls not distinct (category, code, gym_id)
);
