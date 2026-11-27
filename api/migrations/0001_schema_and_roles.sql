-- Coach schema, helper functions and the restricted API role (CW-ADR-025, CW-ADR-028).
-- Conventions for every migration in this folder:
--   * Everything lives in schema `coach`. Nothing here changes the `app` schema (D-90).
--   * Columns that name the OWNER of a row (a client, a coach's membership) reference app.users
--     and are deleted with the user (on delete cascade). Columns that only name the AUTHOR of
--     something (created_by, set_by, author) are set to null instead, so a plan or a comment
--     outlives the account of the person who wrote it.
--   * Every gym table has gym_id. Rows are isolated by row level security for the role coach_api.
--   * Migrations are additive: new tables and nullable columns, never a rename.

create schema if not exists coach;

-- Needed for the "no overlapping plans" rule (client_plans).
create extension if not exists btree_gist;

-- The gym the current request works for. The API sets it inside each transaction:
--   select set_config('coach.gym_id', '<gym uuid>', true);
-- It is never taken from a request body (CW-ADR-025).
create or replace function coach.current_gym_id() returns uuid
language sql stable as $$
  select nullif(current_setting('coach.gym_id', true), '')::uuid
$$;

create or replace function coach.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end
$$;

-- The role the coach API connects as. It does not own the tables, so row level security applies
-- to it. It has no login here: the operator gives it a password outside the repository.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'coach_api') then
    create role coach_api nologin;
  end if;
end
$$;

grant usage on schema coach to coach_api;
