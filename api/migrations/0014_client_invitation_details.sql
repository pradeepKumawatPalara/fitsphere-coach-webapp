-- Details a coach can fill when adding a client (task D04.3, CW-ADR-032). All optional.
--
-- coach.invitations.details holds:
--   goal, referredBy, timeZone   coach-owned: copied onto coach.gym_clients when the client accepts
--   profile, targets             suggestions for the client's OWN profile and targets (the client owns them,
--                                and the coach API never writes the app schema). Personal data: never
--                                returned by a list or detail route, never logged, and removed from the
--                                invitation when it is accepted or cancelled.
-- The API checks every field against the client app's own limits before it is saved.

alter table coach.invitations add column details jsonb not null default '{}'::jsonb;
alter table coach.invitations add constraint invitations_details_size check (octet_length(details::text) <= 4096);

-- Replaces the function from 0013: the same rules, plus the coach-owned details, plus removing the
-- suggested profile and targets from the invitation once it is accepted.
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

  update coach.invitations
     set status = 'accepted', accepted_user_id = p_client_user_id, accepted_at = now(),
         details = details - 'profile' - 'targets'
   where id = inv.id;

  insert into coach.gym_clients (gym_id, client_user_id, goal, referred_by, time_zone, training_enabled, nutrition_enabled, checkins_enabled, touchpoints_enabled, autonomy_enabled)
  values (
    inv.gym_id, p_client_user_id,
    nullif(inv.details ->> 'goal', ''),
    nullif(inv.details ->> 'referredBy', ''),
    nullif(inv.details ->> 'timeZone', ''),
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
