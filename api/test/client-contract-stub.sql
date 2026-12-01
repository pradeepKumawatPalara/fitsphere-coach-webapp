-- STUB for the FitSphere client repo's CI (contract 1). Standalone: needs none of the coach tables.
-- Creates schema coach and the same two functions with the same signatures as the real ones
-- (api/migrations/0019 and 0020), returning FIXED sample data in the contract's shape:
-- one workout "Upper A" with a superset pair (A1, A2) and a conditioning exercise, and one rest day.
-- The real version only changes through coach.client_workouts_v2; v1 keeps this shape.
-- Any client id gets the sample; the empty answer is {"contract":1,"version":"0","coach":null,"services":null,"workouts":[]}.
-- Dates are given by the caller's range: the sample sits on p_from and p_from + 1, so a test can always see them.

create schema if not exists coach;

create or replace function coach.client_plan_version_v1(p_client_user_id uuid) returns text
language sql stable as $$ select '00000000-0000-4000-8000-0000000000a1:3'::text $$;

create or replace function coach.client_workouts_v1(p_client_user_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable as $$
begin
  if p_client_user_id is null or p_from is null or p_to is null then
    raise exception 'client_workouts_v1: client, from and to are required' using errcode = '22023';
  end if;
  if p_to < p_from or (p_to - p_from) + 1 > 120 then
    raise exception 'client_workouts_v1: the range must be 1 to 120 days' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'contract', 1,
    'version', coach.client_plan_version_v1(p_client_user_id),
    'coach', jsonb_build_object('name', 'Asha'),
    'services', jsonb_build_object('training', true, 'autonomy', false),
    'workouts', jsonb_build_array(
      jsonb_build_object(
        'id', '00000000-0000-4000-8000-000000000001', 'day', to_char(p_from, 'YYYY-MM-DD'), 'position', 0,
        'type', 'workout', 'title', 'Upper A', 'startTime', null, 'sessionLabel', null,
        'coachNote', 'Keep 1-2 reps in the tank on bench.', 'status', 'planned',
        'exercises', jsonb_build_array(
          jsonb_build_object(
            'id', '00000000-0000-4000-8000-000000000011', 'position', 0, 'label', 'A1', 'block', 'main', 'supersetGroup', 1,
            'exerciseCode', 'barbell-flat-bench-press', 'custom', null, 'name', 'Barbell Flat Bench Press',
            'coachNote', 'Pause 1 second on your chest.', 'demoVideoUrl', null,
            'sets', jsonb_build_array(
              jsonb_build_object('position', 0, 'reps', 8, 'weightGrams', 40000, 'durationSeconds', null, 'distanceMetres', null, 'tempo', '20X1', 'rpe', 7, 'restSeconds', 120, 'perSide', false, 'note', null),
              jsonb_build_object('position', 1, 'reps', 8, 'weightGrams', 40000, 'durationSeconds', null, 'distanceMetres', null, 'tempo', null, 'rpe', null, 'restSeconds', 120, 'perSide', false, 'note', null))),
          jsonb_build_object(
            'id', '00000000-0000-4000-8000-000000000012', 'position', 1, 'label', 'A2', 'block', 'main', 'supersetGroup', 1,
            'exerciseCode', 'front-plank-forearm', 'custom', null, 'name', 'Front Plank (Forearm)', 'coachNote', null, 'demoVideoUrl', null,
            'sets', jsonb_build_array(
              jsonb_build_object('position', 0, 'reps', null, 'weightGrams', null, 'durationSeconds', 45, 'distanceMetres', null, 'tempo', null, 'rpe', null, 'restSeconds', 60, 'perSide', false, 'note', null))))),
      jsonb_build_object(
        'id', '00000000-0000-4000-8000-000000000002', 'day', to_char(p_from + 1, 'YYYY-MM-DD'), 'position', 0,
        'type', 'rest', 'title', 'Rest', 'startTime', null, 'sessionLabel', null,
        'coachNote', 'Walk 8,000 steps', 'status', 'planned', 'exercises', '[]'::jsonb)));
end
$$;
