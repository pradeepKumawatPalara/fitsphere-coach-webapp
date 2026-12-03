-- What a client did with a coach's workout on the phone, read-only (CW-ADR-028 views; the client repo's D-177).
-- The phone saves each Save and timer step of a coach workout to app.coach_workout_progress (client repo migration
-- 0044), one row per (user_id, day, workout_id): workout_id is our calendar_activities.id as text, and `logs` is keyed by
-- our workout_exercises.id as text: { "mark": "complete" | "skipped" | null, "comment": text, "files": [{ id, kind }] }.
-- Rows are never deleted; clearing the marks saves an empty `logs`.
--
-- Same rules as 0007: a view with the owner's rights (the table has row level security and no policies, so only its
-- owner can read it) that shows only the gym of the request, granted to coach_api only, never to anon or
-- authenticated. The API narrows further to the coach's own clients (an admin sees the gym's). Nothing is written.
-- Needs app.coach_workout_progress to exist (client repo 0044): run this migration only where it does.
--
-- The view is owned by whoever runs this migration, which must be the role that owns app.coach_workout_progress
-- (the same owner as app.workouts, which coach_read.workouts relies on). Check with:
--   select pg_get_userbyid(relowner) from pg_class where oid = 'app.coach_workout_progress'::regclass;
--
-- Photos: `logs` holds only app.media ids in `files`; showing one needs a link signed by the client API, which does not
-- exist yet (videos stay on the phone), so the API must not return those ids until then. Progress is read on the workout's own day and id: a workout moved to another day shows
-- there unmarked, and its old progress stays under the old day (matching on both is the caller's join).

create view coach_read.coach_workout_progress as
  select p.user_id as client_user_id, p.day, p.workout_id, p.logs, p.saved_at,
         p.timer_started_at, p.timer_running_since, p.timer_done_at, p.timer_counted_seconds, p.changed_at
  from app.coach_workout_progress p
  join coach_read.gym_client_ids g on g.client_user_id = p.user_id;

grant select on coach_read.coach_workout_progress to coach_api;
