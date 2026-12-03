-- Which coach-workout photos of a client are still there, read-only (CW-ADR-051, photos).
-- The phone's progress (coach_read.coach_workout_progress, 0029) names a photo only by its app.media id. Before the API
-- signs a link to a photo's file it must know the photo is the client's own, of the coach-workout kind, and not deleted
-- (deleted_at) or already cleared from storage (files_removed_at). This view shows exactly that and nothing else: no keys,
-- file names, sizes or meal ids.
--
-- Same rules as 0007 and 0029: a view with the owner's rights (app.media has row level security and no policies), only the
-- gym of the request (coach_read.gym_client_ids), `select` for coach_api only. Needs client migration 0010 (app.media) and
-- 0044 (the coach-workout kind and progress); run it only where they exist.

create view coach_read.coach_workout_photos as
  select m.user_id as client_user_id, m.id, m.created_at
  from app.media m
  join coach_read.gym_client_ids g on g.client_user_id = m.user_id
  where m.kind = 'coach_workout' and m.deleted_at is null and m.files_removed_at is null;

grant select on coach_read.coach_workout_photos to coach_api;
