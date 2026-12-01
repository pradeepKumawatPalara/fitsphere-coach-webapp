-- DEVELOPMENT ONLY. Removes what dev/link-test-client.sql installed. Entries it already made stay unless you ran
-- select coach_dev.unlink_test_client('<client email>'); first.
drop function if exists coach_dev.link_test_client(text, text, boolean, boolean);
drop function if exists coach_dev.unlink_test_client(text);
do $$ begin
  if not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'coach_dev') then
    drop schema if exists coach_dev;
  end if;
end $$;
