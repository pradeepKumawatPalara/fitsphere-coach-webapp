-- The coaches who were deactivated (the Coaches page "Deactivated" filter, task D04.2).
-- coach.team_members() lists only people who still belong to the team. A deactivated coach keeps their row
-- (their plans and notes still show them as the author), so this lists them, with the day they left, for the
-- head coach. Same shape as team_members(), plus deactivated_at. The API reads app.users only through
-- functions like this one: it returns just the name and email the Coaches page shows, for the current gym.

create or replace function coach.deactivated_members()
returns table (member_id uuid, user_id uuid, role text, status text, display_name text, email text, deactivated_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select m.id, m.user_id, m.role, m.status, p.display_name, u.email, m.deactivated_at
  from coach.gym_members m
  join app.users u on u.id = m.user_id
  left join coach.member_profiles p on p.user_id = m.user_id
  where m.gym_id = coach.current_gym_id() and m.status = 'deactivated'
  order by m.deactivated_at desc, m.created_at
$$;

revoke all on function coach.deactivated_members() from public;
grant execute on function coach.deactivated_members() to coach_api;
