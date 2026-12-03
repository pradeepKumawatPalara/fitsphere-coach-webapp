-- STUB for the FitSphere client repo's CI and ours (coach-set targets, CW-ADR-046). Standalone: needs none of the coach tables.
-- Creates schema coach and the two functions FitSphere's API calls in a sync, with the same signatures as the real ones
-- (api/migrations/0020 and 0024), returning FIXED sample data in the contract's shape:
-- coach "Asha Rao", nutrition on, protein set twice (130 on 20 Nov, 140 on 1 Dec, the second by name and id) and calories once.
-- The real version only changes through coach.client_targets_v2; v1 keeps this shape.
-- Any client id gets the sample. The empty answer (no coach) is {"version":"0","coach":null,"targets":[]}.
--
-- NEVER apply this to fitsphere-dev or any shared database: it would replace the real client_plan_version_v1.
-- (client_plan_version_v1 here is the same fixed value as api/test/client-contract-stub.sql, so the two stubs can be loaded together.)

create schema if not exists coach;

create or replace function coach.client_plan_version_v1(p_client_user_id uuid) returns text
language sql stable as $$ select '00000000-0000-4000-8000-0000000000a1:3'::text $$;

create or replace function coach.client_targets_v1(p_client_user_id uuid) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'version', coach.client_plan_version_v1(p_client_user_id),
    'coach', jsonb_build_object('name', 'Asha Rao'),
    'services', jsonb_build_object('nutrition', true),
    'targets', jsonb_build_array(
      jsonb_build_object('kind', 'protein', 'day', '2026-11-20', 'value', 130, 'setAt', '2026-11-20T05:00:00Z', 'setByName', 'Asha Rao'),
      jsonb_build_object('kind', 'calories', 'day', '2026-12-01', 'value', 2200, 'setAt', '2026-12-01T03:42:00Z', 'setByName', 'Asha Rao'),
      jsonb_build_object('kind', 'protein', 'day', '2026-12-01', 'value', 140, 'setAt', '2026-12-01T03:42:00Z', 'setByName', 'Asha Rao',
                         'setByUserId', '00000000-0000-4000-8000-0000000000c1')))
$$;
