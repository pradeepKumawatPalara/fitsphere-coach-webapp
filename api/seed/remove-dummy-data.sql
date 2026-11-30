-- Removes everything seed/dummy-data.sql added, and nothing else.
-- Your own account, your team and anything you created yourself stay.
--
-- The fake people (emails ending @seed.fitsphere.test) are deleted first; the rows that belong to
-- them (logs, links, calendar entries, plans, programs given to them, notes) go with them. Then the
-- team's own sample items (ids starting 5eed0000-) are deleted.

do $remove$
begin
  delete from app.users where email like '%@seed.fitsphere.test';

  delete from coach.programs where id::text like '5eed0000-%';
  delete from coach.workout_templates where id::text like '5eed0000-%';
  delete from coach.client_tags where id::text like '5eed0000-%';
  delete from coach.notifications where id::text like '5eed0000-%';
  delete from coach.coach_tasks where id::text like '5eed0000-%';
  delete from coach.invitations where id::text like '5eed0000-%';
  delete from coach.audit_log where entity_id like '5eed0000-%';

  raise notice 'Dummy data removed.';
end
$remove$;
