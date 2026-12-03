-- A client's name for the coach screens, with fallbacks. Migration 0027 (replaces the view of 0011).
--
-- The name came from the client's own profile (app.profiles) only. A client the coach has added who has not signed up
-- in the FitSphere app yet has no profile, so every screen showed "Unnamed client" and the coach could not tell who
-- was who. The name is now, in this order:
--   1. the name in the client's own profile (as before);
--   2. the first and last name the coach typed on the client's Profile tab (coach.client_profiles, migration 0025);
--   3. the client's email address.
-- Same columns as before (gym_id, client_user_id, name), so every screen that reads the view keeps working. The
-- email is already readable by coaches (coach_read.client_details, migration 0023); this only shows it where a name
-- would be. Still only the clients of the gym the request is for (coach_read.gym_client_ids).

create or replace view coach_read.client_names as
  select g.gym_id, g.client_user_id,
         coalesce(
           nullif(pg_catalog.btrim(p.name), ''),
           nullif(pg_catalog.btrim(pg_catalog.concat_ws(' ', cp.first_name, cp.last_name)), ''),
           u.email
         ) as name
  from coach_read.gym_client_ids g
  left join app.profiles p on p.user_id = g.client_user_id
  left join coach.client_profiles cp on cp.gym_id = g.gym_id and cp.client_user_id = g.client_user_id
  left join app.users u on u.id = g.client_user_id;
