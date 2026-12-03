-- Coach-set targets (CW-ADR-046): a rename raises the version for the clients whose targets that person set.
-- Migration 0026. This was first added at the end of 0024 after 0024 had already been applied; 0024 is back to what
-- was applied and the change lives here instead (the migration runner refuses a file changed after it was applied).
--
-- setByName in coach.client_targets_v1 follows the coach's current name. A rename already raises the version for the
-- coach's own active clients (migration 0020, plan_version_member_profiles: coach.name). This adds the clients whose
-- targets were set by that person while they are not the client's coach (for example the head coach), so their phones
-- get the new setByName at the next sync. One raise per client per transaction (coach.bump_client_plan_versions).
--
-- Note for the contract comment in 0024: the standalone stub is api/test/coach-targets-contract-stub.sql.

create or replace function coach.plan_version_target_authors() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform coach.bump_client_plan_versions((
    select jsonb_agg(distinct jsonb_build_object('g', t.gym_id, 'c', t.client_user_id))
      from new_rows n
      join old_rows o on o.user_id = n.user_id
      join coach.client_targets t on t.set_by_user_id = n.user_id
     where n.display_name is distinct from o.display_name));
  return null;
end
$$;
revoke all on function coach.plan_version_target_authors() from public;

drop trigger if exists plan_version_target_authors on coach.member_profiles;
create trigger plan_version_target_authors after update on coach.member_profiles
  referencing old table as old_rows new table as new_rows for each statement execute function coach.plan_version_target_authors();
