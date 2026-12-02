-- CW-D-43: tell the client app at once when its plan changes (Supabase Realtime Broadcast).
-- Whenever a client's plan version is raised (CW-ADR-037 decision 6, migration 0018), the database sends one tiny
-- message on a private channel named plan:<client user id>, event plan_changed, payload {"version": "<text>"}.
-- The phone subscribes to its own channel and, on a message, calls client_plan_version_v1 / client_workouts_v1 as today.
-- Nothing about the plan itself is in the message: no titles, no exercises, no personal data.
--
-- Safe by design:
--   * The send never fails a coach's save: any error inside it is swallowed (the phone then simply catches up on its next check).
--   * Where Supabase Realtime is not there (the local test database), the trigger sends nothing and the policy is skipped.
--   * Additive only: one function, one trigger, one policy. Nothing existing is edited.

-- 1. Who may listen: a signed-in client may join only the channel that carries their own id.
create or replace function coach.my_plan_topic() returns text
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_topic text;
begin
  -- plpgsql, so auth.uid() (Supabase only) is looked up when called, not when this file is applied
  select 'plan:' || u.id::text into v_topic from app.users u where u.auth_subject = (select auth.uid())::text limit 1;
  return v_topic;
end
$$;
revoke all on function coach.my_plan_topic() from public;

-- 2. Send the message when the version row is created or raised.
create or replace function coach.announce_plan_version() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return null;
  end if;
  begin
    execute 'select realtime.send($1, $2, $3, true)'
      using jsonb_build_object('version', new.version::text), 'plan_changed', 'plan:' || new.client_user_id::text;
  exception when others then
    null; -- never block the coach's save
  end;
  return null;
end
$$;
revoke all on function coach.announce_plan_version() from public;

create trigger announce_plan_version
  after insert or update of version on coach.client_plan_versions
  for each row execute function coach.announce_plan_version();

-- 3. Realtime's rule for private channels: read-only, own channel only.
do $$
begin
  if to_regclass('realtime.messages') is not null and exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function coach.my_plan_topic() to authenticated';
    execute 'grant usage on schema coach to authenticated';
    execute $p$create policy client_reads_own_plan_channel on realtime.messages
      for select to authenticated
      using (realtime.messages.extension = 'broadcast' and (select realtime.topic()) = (select coach.my_plan_topic()))$p$;
  end if;
end
$$;
