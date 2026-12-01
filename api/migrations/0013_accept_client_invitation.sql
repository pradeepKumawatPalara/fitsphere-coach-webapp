-- The one place an accepted client invitation becomes an active client (task D04.3, CW-ADR-030).
-- It is used by the dev-only simulated accept now, and by the client app's real accept path later (C-D7).
--
-- It runs with the CALLER's rights (no security definer): row level security still scopes everything to
-- the gym the API set for the request, so a caller can only accept an invitation of their own gym, and
-- it gains no power the API role did not already have there. It never writes the `app` schema.
--
-- It returns a word instead of raising, so the API can answer with the right error and roll back:
--   accepted | not_found | not_pending | expired | coach_unavailable | already_client

create or replace function coach.accept_client_invitation(p_invitation_id uuid, p_client_user_id uuid)
returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  inv coach.invitations%rowtype;
begin
  select * into inv from coach.invitations where id = p_invitation_id and kind = 'client' for update;
  if not found then return 'not_found'; end if;
  if inv.status in ('accepted', 'cancelled') then return 'not_pending'; end if;
  if inv.status = 'expired' or inv.expires_at <= now() then return 'expired'; end if;
  if inv.coach_user_id is null or not exists (
    select 1 from coach.gym_members m where m.gym_id = inv.gym_id and m.user_id = inv.coach_user_id and m.status = 'active'
  ) then return 'coach_unavailable'; end if;
  if exists (select 1 from coach.gym_clients c where c.gym_id = inv.gym_id and c.client_user_id = p_client_user_id) then
    return 'already_client';
  end if;

  update coach.invitations set status = 'accepted', accepted_user_id = p_client_user_id, accepted_at = now() where id = inv.id;

  insert into coach.gym_clients (gym_id, client_user_id, training_enabled, nutrition_enabled, checkins_enabled, touchpoints_enabled, autonomy_enabled)
  values (
    inv.gym_id, p_client_user_id,
    coalesce((inv.services ->> 'training')::boolean, true),
    coalesce((inv.services ->> 'nutrition')::boolean, true),
    coalesce((inv.services ->> 'checkins')::boolean, true),
    coalesce((inv.services ->> 'touchpoints')::boolean, true),
    coalesce((inv.services ->> 'autonomy')::boolean, false)
  );

  -- the acceptance is the consent record (CW-ADR-028)
  insert into coach.client_links (gym_id, coach_user_id, client_user_id, invitation_id)
  values (inv.gym_id, inv.coach_user_id, p_client_user_id, inv.id);

  -- tags chosen on the invitation, matched by name to the gym's tags
  insert into coach.client_tag_links (gym_id, client_user_id, tag_id)
  select inv.gym_id, p_client_user_id, t.id from coach.client_tags t
  where t.gym_id = inv.gym_id and lower(t.name) in (select lower(x) from unnest(inv.tags) x)
  on conflict do nothing;

  insert into coach.audit_log (gym_id, actor_user_id, action, entity, entity_id, after)
  values (inv.gym_id, p_client_user_id, 'client_invitation.accept', 'invitation', inv.id, jsonb_build_object('coach', inv.coach_user_id));

  return 'accepted';
end
$$;

revoke all on function coach.accept_client_invitation(uuid, uuid) from public;
grant execute on function coach.accept_client_invitation(uuid, uuid) to coach_api;
