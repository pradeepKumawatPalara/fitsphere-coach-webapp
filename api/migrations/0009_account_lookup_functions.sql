-- Two lookups the API needs BEFORE it knows which gym a request is for (D03.1).
-- Row level security hides every gym row until coach.gym_id is set, and the API cannot read
-- app.users at all, so these two small functions run with the owner's rights, return only what
-- is needed, and take the caller's identity as the one argument. Nothing else is exposed.
-- The API takes the argument from the verified token, never from a request body.

create or replace function coach.find_account(p_subject text)
returns table (id uuid, email text, onboarded_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select u.id, u.email, u.onboarded_at
  from app.users u
  where u.auth_subject = p_subject
$$;

create or replace function coach.memberships_of(p_user_id uuid)
returns table (gym_id uuid, gym_name text, role text, status text)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select m.gym_id, g.name, m.role, m.status
  from coach.gym_members m
  join coach.gyms g on g.id = m.gym_id
  where m.user_id = p_user_id and m.status <> 'deactivated'
  order by m.created_at
$$;

revoke all on function coach.find_account(text) from public;
revoke all on function coach.memberships_of(uuid) from public;
grant execute on function coach.find_account(text) to coach_api;
grant execute on function coach.memberships_of(uuid) to coach_api;
