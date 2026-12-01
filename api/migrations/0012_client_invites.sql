-- Client invitations (task D04.3, CW-ADR-030).
-- An invited client is a pending row in coach.invitations (kind 'client'); coach.gym_clients and
-- coach.client_links exist only after acceptance. No new table. This lookup is needed because the
-- API role cannot read app.users: it answers only "is this email already a client of this gym?".

create or replace function coach.client_exists_by_email(p_email text)
returns boolean
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select exists (
    select 1 from coach.gym_clients c join app.users u on u.id = c.client_user_id
    where c.gym_id = coach.current_gym_id() and u.email = lower(p_email)
  )
$$;

revoke all on function coach.client_exists_by_email(text) from public;
grant execute on function coach.client_exists_by_email(text) to coach_api;
