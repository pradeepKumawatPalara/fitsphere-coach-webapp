-- DEVELOPMENT ONLY. Removes what dev/simulated-accept.sql installed. The fake client accounts it made are
-- removed by `npm run seed:remove` (their emails end @seed.fitsphere.test).
drop function if exists coach_dev.simulate_client_account(text);
drop function if exists coach_dev.simulate_client_account(text, jsonb);
drop function if exists coach_dev.create_pending_client(text, text, jsonb);
drop function if exists coach_dev.update_client_details(uuid, uuid, jsonb);
-- the schema goes only when nothing else (dev/link-test-client.sql) still lives in it
do $$ begin
  if not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'coach_dev') then
    drop schema if exists coach_dev;
  end if;
end $$;
