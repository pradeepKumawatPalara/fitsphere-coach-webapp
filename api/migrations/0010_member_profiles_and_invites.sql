-- Coach profiles and settings (D03.4), invitation sends and lookups (D03.5).

-- The person the current request is for. Set by the API inside each transaction, from the verified
-- token (like coach.gym_id). Used for rows that belong to one person, not to a gym.
create or replace function coach.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('coach.user_id', true), '')::uuid
$$;

-- A coach's own profile and settings. The client app's app.profiles is private to the client and
-- we never write the app schema, so the coach's name and photo live here.
create table coach.member_profiles (
  user_id uuid primary key references app.users (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 80),
  photo_key text check (char_length(photo_key) <= 300),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lb')),
  time_zone text not null default 'Asia/Kolkata' check (char_length(time_zone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table coach.member_profiles enable row level security;
create policy own_profile on coach.member_profiles to coach_api
  using (user_id = coach.current_user_id()) with check (user_id = coach.current_user_id());
grant select, insert, update on coach.member_profiles to coach_api;
create trigger touch_updated_at before update on coach.member_profiles
  for each row execute function coach.touch_updated_at();

-- One row per invitation email sent (first send and every resend). The 20-a-day limit counts these.
create table coach.invitation_sends (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references coach.gyms (id) on delete cascade,
  invitation_id uuid not null references coach.invitations (id) on delete cascade,
  sent_by_user_id uuid not null references app.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);
create index invitation_sends_sender on coach.invitation_sends (sent_by_user_id, sent_at);
alter table coach.invitation_sends enable row level security;
create policy gym_isolation on coach.invitation_sends to coach_api
  using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id());
grant select, insert on coach.invitation_sends to coach_api;

-- Lookups that run before the gym is known, or need app.users (which the API role cannot read).
-- Each takes only what it needs and returns only what the caller may see.

-- An invitation by the hash of the token in its email link.
create or replace function coach.invitation_by_token(p_token_hash text)
returns table (id uuid, gym_id uuid, gym_name text, email text, invited_name text, role text, status text, expires_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select i.id, i.gym_id, g.name, i.email, i.invited_name, i.role, i.status, i.expires_at
  from coach.invitations i join coach.gyms g on g.id = i.gym_id
  where i.token_hash = p_token_hash and i.kind = 'coach'
$$;

-- Pending coach invitations addressed to an email (the in-app "pending invite").
create or replace function coach.invitations_for_email(p_email text)
returns table (id uuid, gym_id uuid, gym_name text, email text, invited_name text, role text, status text, expires_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select i.id, i.gym_id, g.name, i.email, i.invited_name, i.role, i.status, i.expires_at
  from coach.invitations i join coach.gyms g on g.id = i.gym_id
  where i.email = lower(p_email) and i.kind = 'coach' and i.status = 'pending' and i.expires_at > now()
  order by i.sent_at desc
$$;

-- The people in the current gym, with the name they set and their email.
create or replace function coach.team_members()
returns table (member_id uuid, user_id uuid, role text, status text, display_name text, email text)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select m.id, m.user_id, m.role, m.status, p.display_name, u.email
  from coach.gym_members m
  join app.users u on u.id = m.user_id
  left join coach.member_profiles p on p.user_id = m.user_id
  where m.gym_id = coach.current_gym_id() and m.status <> 'deactivated'
  order by m.created_at
$$;

-- Whether an email already belongs to a member of the current gym.
create or replace function coach.member_exists_by_email(p_email text)
returns boolean
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select exists (
    select 1 from coach.gym_members m join app.users u on u.id = m.user_id
    where m.gym_id = coach.current_gym_id() and m.status <> 'deactivated' and u.email = lower(p_email)
  )
$$;

revoke all on function coach.invitation_by_token(text) from public;
revoke all on function coach.invitations_for_email(text) from public;
revoke all on function coach.team_members() from public;
revoke all on function coach.member_exists_by_email(text) from public;
grant execute on function coach.invitation_by_token(text) to coach_api;
grant execute on function coach.invitations_for_email(text) to coach_api;
grant execute on function coach.team_members() to coach_api;
grant execute on function coach.member_exists_by_email(text) to coach_api;
