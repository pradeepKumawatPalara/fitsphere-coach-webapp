-- Adding a client directly (task D04.3, CW-ADR-033): the client is active at once, no invitation.
--
-- The client's user row (app.users) is a PENDING user made by the client repo's own function (in
-- development, the stand-in coach_dev.create_pending_client). This function only does the coach side, once
-- that id exists: the client row, the coach link and the audit entry, in the caller's transaction.
--
-- It runs with the CALLER's rights (no security definer): row level security keeps it inside the gym the
-- API set for the request, and it never writes the `app` schema.
--
-- It returns a word instead of raising, so the API can answer with the right error and roll back:
--   added | coach_unavailable | already_client

create or replace function coach.add_client_direct(
  p_client_user_id uuid, p_coach_user_id uuid, p_actor_user_id uuid, p_services jsonb, p_details jsonb
)
returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  v_gym uuid := coach.current_gym_id();
begin
  if v_gym is null then raise exception 'no gym set for this request'; end if;
  if not exists (
    select 1 from coach.gym_members m where m.gym_id = v_gym and m.user_id = p_coach_user_id and m.status = 'active'
  ) then return 'coach_unavailable'; end if;
  -- One active client per person inside one gym: the key (gym_id, client_user_id) holds it even if two
  -- coaches add the same email at the same moment (the second insert fails and the API answers already_client).
  if exists (select 1 from coach.gym_clients c where c.gym_id = v_gym and c.client_user_id = p_client_user_id) then
    return 'already_client';
  end if;

  insert into coach.gym_clients (gym_id, client_user_id, goal, referred_by, time_zone, training_enabled, nutrition_enabled, checkins_enabled, touchpoints_enabled, autonomy_enabled)
  values (
    v_gym, p_client_user_id,
    nullif(p_details ->> 'goal', ''),
    nullif(p_details ->> 'referredBy', ''),
    nullif(p_details ->> 'timeZone', ''),
    coalesce((p_services ->> 'training')::boolean, true),
    coalesce((p_services ->> 'nutrition')::boolean, true),
    coalesce((p_services ->> 'checkins')::boolean, true),
    coalesce((p_services ->> 'touchpoints')::boolean, true),
    coalesce((p_services ->> 'autonomy')::boolean, false)
  );

  -- the link is the coach's access; it starts now, because the client is added directly (CW-ADR-033)
  insert into coach.client_links (gym_id, coach_user_id, client_user_id)
  values (v_gym, p_coach_user_id, p_client_user_id);

  -- only which kinds of detail were given, never their values (they are personal data)
  insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after)
  values (
    v_gym, p_actor_user_id, 'client.add', 'client', p_client_user_id::text,
    jsonb_build_object(
      'coach', p_coach_user_id,
      'services', p_services,
      'details', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(p_details) as k), '[]'::jsonb)
    )
  );

  return 'added';
end
$$;

revoke all on function coach.add_client_direct(uuid, uuid, uuid, jsonb, jsonb) from public;
grant execute on function coach.add_client_direct(uuid, uuid, uuid, jsonb, jsonb) to coach_api;
