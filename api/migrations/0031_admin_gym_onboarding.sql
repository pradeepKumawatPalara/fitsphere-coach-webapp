-- Admin-led gym onboarding (CW-ADR-052, Proposed).
-- The FitSphere admin (Appbay) onboards every gym and invites its one head coach. Nobody creates
-- their own gym any more. This migration only adds: a list of platform admins, gym contact
-- details, the head coach's optional mobile on an invitation, one pending head coach invitation
-- per gym, and lookups the admin needs across gyms. Existing rows and policies are unchanged.

-- 1. Platform admins, by verified email. The API role cannot read this table: it asks
--    coach.is_platform_admin() instead. Grants are added and revoked here by an operator with SQL,
--    so no admin email is ever stored in the repo. There is no "only one admin" rule on purpose:
--    a second admin can be added later without a migration.
create table coach.platform_admins (
  email text primary key check (email = lower(email) and char_length(email) between 3 and 254),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  note text check (char_length(note) <= 200)
);
alter table coach.platform_admins enable row level security;
revoke all on coach.platform_admins from public;

create or replace function coach.is_platform_admin(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select exists (
    select 1 from coach.platform_admins a join app.users u on u.email = a.email
    where u.id = p_user_id and a.revoked_at is null
  )
$$;

-- The account lookup now also says whether the person is a platform admin, so every request can
-- refuse an admin on member routes without another query. The return type changes, so the
-- function is dropped and created again (only the API calls it).
drop function coach.find_account(text);
create function coach.find_account(p_subject text)
returns table (id uuid, email text, onboarded_at timestamptz, is_admin boolean)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select u.id, u.email, u.onboarded_at, coach.is_platform_admin(u.id)
  from app.users u
  where u.auth_subject = p_subject
$$;

-- 2. Gym details asked when the admin onboards a gym. All nullable: gyms made before this
--    change keep working with none of them set. request_key makes a retried "Save" create one gym.
alter table coach.gyms
  add column created_by_user_id uuid references app.users (id) on delete set null,
  add column request_key uuid unique,
  add column phone text check (char_length(phone) between 6 and 20),
  add column email text check (email = lower(email) and char_length(email) between 3 and 254),
  add column address_line text check (char_length(address_line) between 1 and 160),
  add column area text check (char_length(area) between 1 and 80),
  add column city text check (char_length(city) between 1 and 80),
  add column state text check (char_length(state) between 1 and 60),
  add column pin_code text check (pin_code ~ '^[1-9][0-9]{5}$'),
  add column gstin text check (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$');

-- The head coach's mobile, if the admin gave one. Only the admin sees it.
alter table coach.invitations
  add column invited_phone text check (char_length(invited_phone) between 6 and 20);

-- 3. One pending head coach invitation per gym. (One gym per person is checked when inviting, by
--    coach.invite_blockers(), and again on accept, where a person already in a gym is refused.)
do $$
begin
  if exists (
    select gym_id from coach.invitations
    where kind = 'coach' and role = 'head_coach' and status = 'pending'
    group by gym_id having count(*) > 1
  ) then
    raise exception 'more than one pending head coach invitation in a gym: resolve before migrating';
  end if;
end
$$;
create unique index invitations_one_pending_head_coach
  on coach.invitations (gym_id) where kind = 'coach' and role = 'head_coach' and status = 'pending';

-- 4. What stops an email from being invited: the gym they already belong to, whether they are a
--    platform admin, and a live head coach invitation in another gym. Returns ids only.
create or replace function coach.invite_blockers(p_email text)
returns table (member_gym_id uuid, is_admin boolean, head_invite_gym_id uuid)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select
    (select m.gym_id from coach.gym_members m join app.users u on u.id = m.user_id
      where u.email = lower(p_email) and m.status <> 'deactivated' order by m.created_at limit 1),
    exists (select 1 from coach.platform_admins a where a.email = lower(p_email) and a.revoked_at is null),
    (select i.gym_id from coach.invitations i
      where i.email = lower(p_email) and i.kind = 'coach' and i.role = 'head_coach'
        and i.status = 'pending' and i.expires_at > now()
      order by i.sent_at desc limit 1)
$$;

-- 5. Every gym, for the admin's Gyms page: details, head coach, the live head coach invitation,
--    and counts. Client data is never returned, only how many. Returns nothing unless p_admin is
--    a platform admin (the API checks first; this is the second check).
create or replace function coach.admin_gyms(p_admin uuid)
returns table (
  gym_id uuid, name text, created_at timestamptz, timezone text,
  phone text, email text, address_line text, area text, city text, state text, pin_code text, gstin text,
  head_user_id uuid, head_name text, head_email text, head_phone text, head_since timestamptz, head_clients integer,
  invite_id uuid, invite_name text, invite_email text, invite_sent_at timestamptz, invite_expires_at timestamptz,
  coaches integer, clients integer, open_invites integer, status text
)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  with g as (select * from coach.gyms where coach.is_platform_admin(p_admin)),
  head as (
    select m.gym_id, m.user_id, m.updated_at, u.email, p.display_name
    from coach.gym_members m
    join app.users u on u.id = m.user_id
    left join coach.member_profiles p on p.user_id = m.user_id
    where m.role = 'head_coach' and m.status <> 'deactivated'
  ),
  inv as (
    select distinct on (i.gym_id) i.gym_id, i.id, i.invited_name, i.email, i.sent_at, i.expires_at
    from coach.invitations i
    where i.kind = 'coach' and i.role = 'head_coach' and i.status = 'pending'
    order by i.gym_id, i.sent_at desc
  )
  select
    g.id, g.name, g.created_at, g.timezone,
    g.phone, g.email, g.address_line, g.area, g.city, g.state, g.pin_code, g.gstin,
    h.user_id,
    coalesce(h.display_name, (
      select a.invited_name from coach.invitations a
      where a.gym_id = g.id and a.accepted_user_id = h.user_id order by a.accepted_at desc limit 1)),
    h.email,
    (select a.invited_phone from coach.invitations a
      where a.gym_id = g.id and a.accepted_user_id = h.user_id and a.role = 'head_coach' order by a.accepted_at desc limit 1),
    h.updated_at,
    (select count(*)::int from coach.client_links l where l.gym_id = g.id and l.coach_user_id = h.user_id and l.status = 'active'),
    inv.id, inv.invited_name, inv.email, inv.sent_at, inv.expires_at,
    (select count(*)::int from coach.gym_members m where m.gym_id = g.id and m.status = 'active'),
    (select count(*)::int from coach.gym_clients c where c.gym_id = g.id and c.status = 'active'),
    (select count(*)::int from coach.invitations i
      where i.gym_id = g.id and i.kind = 'coach' and i.status = 'pending' and i.expires_at > now()),
    case
      when h.user_id is not null then 'active'
      when inv.id is not null and inv.expires_at > now() then 'pending'
      when inv.id is not null then 'expired'
      else 'none'
    end
  from g
  left join head h on h.gym_id = g.id
  left join inv on inv.gym_id = g.id
$$;

-- 6. The gym a retried onboarding request already created (same request_key), for the admin only.
create or replace function coach.admin_gym_by_request_key(p_admin uuid, p_key uuid)
returns table (id uuid, name text)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select g.id, g.name from coach.gyms g
  where g.request_key = p_key and coach.is_platform_admin(p_admin)
$$;

revoke all on function coach.admin_gym_by_request_key(uuid, uuid) from public;
grant execute on function coach.admin_gym_by_request_key(uuid, uuid) to coach_api;
revoke all on function coach.is_platform_admin(uuid) from public;
revoke all on function coach.find_account(text) from public;
revoke all on function coach.invite_blockers(text) from public;
revoke all on function coach.admin_gyms(uuid) from public;
grant execute on function coach.is_platform_admin(uuid) to coach_api;
grant execute on function coach.find_account(text) to coach_api;
grant execute on function coach.invite_blockers(text) to coach_api;
grant execute on function coach.admin_gyms(uuid) to coach_api;
