-- STUB for the FitSphere client repo's CI and ours (coach-filled profile details, CW-ADR-048). Standalone: needs none of the coach tables.
-- Creates schema coach and the two functions FitSphere's API calls in a sync, with the same signatures as the real ones
-- (api/migrations/0020 and 0025), returning FIXED sample data in the contract's shape:
-- coach "Asha Rao", and a whole profile for "Riya Sharma" set by her.
-- The real version only changes through coach.client_profile_v2; v1 keeps this shape.
-- Any client id gets the sample. The empty answer (no coach) is {"version":"0","coach":null,"profile":null}.
--
-- NEVER apply this to fitsphere-dev or any shared database: it would replace the real client_plan_version_v1.
-- (client_plan_version_v1 here is the same fixed value as the other stubs, so they can be loaded together.)

create schema if not exists coach;

create or replace function coach.client_plan_version_v1(p_client_user_id uuid) returns text
language sql stable as $$ select '00000000-0000-4000-8000-0000000000a1:3'::text $$;

create or replace function coach.client_profile_v1(p_client_user_id uuid) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'version', coach.client_plan_version_v1(p_client_user_id),
    'coach', jsonb_build_object('name', 'Asha Rao'),
    'profile', jsonb_build_object(
      'firstName', 'Riya', 'lastName', 'Sharma',
      'dateOfBirth', '1994-03-14', 'sex', 'female', 'heightCm', 165, 'phone', '9876543210',
      'address', jsonb_build_object('line1', '12 Park Street', 'line2', 'Near the clock tower', 'city', 'Pune', 'state', 'Maharashtra', 'pinCode', '411001'),
      'goal', 'fat_loss',
      'setAt', '2026-12-01T03:42:00Z', 'setByName', 'Asha Rao'))
$$;
