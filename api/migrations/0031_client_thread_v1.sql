-- CW-D-52: the client can reply to a coach's comment on a workout, so a workout has a thread (task D07.6, D07.7).
-- The phone is built by the client team against exactly these functions (brief: docs/specs/D07.10-thread-client-team-brief.md).
-- ONE migration, additive only: two columns, one table, nine functions, four triggers. Nothing existing is edited.
-- Run it as the owner role (postgres): that role owns the functions and is the role the client API connects as, so no
-- grant is needed (execute is revoked from public and never given to coach_api, anon or authenticated).
--
-- CONTRACT 1 (client_conversation_v1, client_post_comment_v1, client_conversation_version_v1): a breaking change
-- becomes _v2 and v1 keeps working.
--   * The client API passes the signed-in user's OWN id. Everything below filters by it and by an ACTIVE
--     coach.client_links row and an ACTIVE coach.gym_clients row with training on, and never uses coach.current_gym_id().
--   * The client sees only visibility 'client' messages. A private coach note is never returned and never broadcast.
--   * One flat thread per published workout (a calendar_activities row of type 'workout'); a message may name one
--     exercise of that workout (workout_exercise_id).
--   * Not returned, ever: private notes, author ids, gym ids, other clients' rows, audit data.
--   * No audit row is written for a client's message: the touchpoint counter (CW-ADR-029) counts coach actions only.
-- Live delivery (CW-D-43's channel): each client-visible change is sent, with its content, on the private Realtime
-- channel plan:<client user id> as message_added, message_removed or reactions_changed. Only that client may listen
-- (policy of migration 0022). The send never fails a save: any error inside it is swallowed.

-- 1. The exercise a message is about, and the phone's own id for it (a retry returns the first message).
alter table coach.activity_comments
  add column workout_exercise_id uuid references coach.workout_exercises (id) on delete set null,
  add column client_message_id uuid;
create unique index activity_comments_client_message on coach.activity_comments (author_user_id, client_message_id)
  where client_message_id is not null;
create index activity_comments_author_recent on coach.activity_comments (author_user_id, created_at);

-- 2. One counter per client for all their threads. Written only by the trigger functions below (security definer);
-- row level security is on with no policy and no grant, so no API role can read or write it.
create table coach.client_conversation_versions (
  client_user_id uuid primary key references app.users (id) on delete cascade,
  version bigint not null default 1 check (version >= 1),
  changed_at timestamptz not null default now()
);
alter table coach.client_conversation_versions enable row level security;

-- 3. Which gym a client may use a workout's thread in: the workout is theirs, published, a workout (not a rest day),
-- not deleted, within the last 120 days (the plan's window), and the client is active with training on and an active
-- coach link. Null when any of that is false: the callers never say which.
create or replace function coach.thread_gym(p_client uuid, p_workout uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select a.gym_id
    from coach.calendar_activities a
    join coach.client_links l on l.gym_id = a.gym_id and l.client_user_id = a.client_user_id and l.status = 'active'
    join coach.gym_clients c on c.gym_id = a.gym_id and c.client_user_id = a.client_user_id and c.status = 'active' and c.training_enabled
   where a.id = p_workout and a.client_user_id = p_client and a.type = 'workout'
     and a.published_at is not null and a.deleted_at is null
     and a.day >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date - 120
   limit 1
$$;
revoke all on function coach.thread_gym(uuid, uuid) from public;

-- 4. One message as the phone sees it. Null for a private note, so nothing private can leave through this function.
create or replace function coach.thread_message_json(p_comment uuid, p_client uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select pg_catalog.jsonb_build_object(
           'id', c.id,
           'from', case when c.author_user_id = p_client then 'me' else 'coach' end,
           -- null for the client's own message and for a coach who has left the team
           'authorName', case when c.author_user_id = p_client then null else (
              select nullif(pg_catalog.btrim(p.display_name), '')
                from coach.gym_members m left join coach.member_profiles p on p.user_id = m.user_id
               where m.gym_id = c.gym_id and m.user_id = c.author_user_id and m.status <> 'deactivated') end,
           'body', c.body,
           'createdAt', pg_catalog.to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'editedAt', case when c.edited_at is null then null
                       else pg_catalog.to_char(c.edited_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
           'exerciseId', c.workout_exercise_id,
           'clientMessageId', case when c.author_user_id = p_client then c.client_message_id else null end)
    from coach.activity_comments c
   where c.id = p_comment and c.visibility = 'client'
$$;
revoke all on function coach.thread_message_json(uuid, uuid) from public;

-- 5. The reactions on a workout and on its exercises: six kinds each, as the coach API counts them.
create or replace function coach.thread_reactions_json(p_workout uuid, p_client uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  with kinds(reaction, ord) as (
    values ('thumbs_up', 1), ('thumbs_down', 2), ('strong', 3), ('fire', 4), ('love', 5), ('celebrate', 6)),
  r as (select reaction, workout_exercise_id as ex, author_user_id as author from coach.activity_reactions where activity_id = p_workout),
  scopes as (select null::uuid as ex union select distinct ex from r where ex is not null),
  grid as (
    select s.ex, k.reaction, k.ord,
           (select pg_catalog.count(*) from r where r.reaction = k.reaction and r.ex is not distinct from s.ex) as n,
           exists (select 1 from r where r.reaction = k.reaction and r.ex is not distinct from s.ex and r.author = p_client) as mine,
           exists (select 1 from r where r.reaction = k.reaction and r.ex is not distinct from s.ex and r.author <> p_client) as from_coach
      from scopes s cross join kinds k)
  select pg_catalog.jsonb_build_object(
    'workout', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('reaction', reaction, 'count', n, 'mine', mine, 'fromCoach', from_coach) order by ord)
                  from grid where ex is null),
    'exercises', coalesce((select pg_catalog.jsonb_agg(x.o order by x.ex) from (
                    select g.ex, pg_catalog.jsonb_build_object('exerciseId', g.ex, 'reactions', pg_catalog.jsonb_agg(
                             pg_catalog.jsonb_build_object('reaction', g.reaction, 'count', g.n, 'mine', g.mine, 'fromCoach', g.from_coach) order by g.ord)) as o
                      from grid g where g.ex is not null group by g.ex) x), '[]'::jsonb))
$$;
revoke all on function coach.thread_reactions_json(uuid, uuid) from public;

-- 6. The cheap "did I miss anything?" check: one counter for all the client's threads. '0' while the client has no
-- active link and active gym client, so it equals what the read function says for its empty answer.
create or replace function coach.client_conversation_version_v1(p_client_user_id uuid) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select case when exists (
           select 1 from coach.client_links l
             join coach.gym_clients c on c.gym_id = l.gym_id and c.client_user_id = l.client_user_id and c.status = 'active'
            where l.client_user_id = p_client_user_id and l.status = 'active')
         then coalesce((select v.version from coach.client_conversation_versions v where v.client_user_id = p_client_user_id), 0)::text
         else '0' end
$$;
revoke all on function coach.client_conversation_version_v1(uuid) from public;

-- 7. The thread. p_after_message_id gives only the messages after that one (the catch-up after a reconnect); an id
-- that is not in this thread gives the whole thread. Reactions are always whole. At most 500 messages, oldest first.
create or replace function coach.client_conversation_v1(p_client_user_id uuid, p_workout_id uuid, p_after_message_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_gym uuid;
  v_coach text;
  v_at timestamptz;
  v_id uuid;
begin
  if p_client_user_id is null or p_workout_id is null then
    raise exception 'client_conversation_v1: client and workout are required' using errcode = '22023';
  end if;
  v_gym := coach.thread_gym(p_client_user_id, p_workout_id);
  if v_gym is null then
    return pg_catalog.jsonb_build_object('contract', 1, 'version', '0', 'workoutId', p_workout_id, 'coach', null, 'canPost', false,
      'messages', '[]'::jsonb, 'reactions', pg_catalog.jsonb_build_object('workout', '[]'::jsonb, 'exercises', '[]'::jsonb));
  end if;
  select nullif(pg_catalog.btrim(p.display_name), '') into v_coach
    from coach.client_links l
    left join coach.gym_members m on m.gym_id = l.gym_id and m.user_id = l.coach_user_id and m.status <> 'deactivated'
    left join coach.member_profiles p on p.user_id = m.user_id
   where l.gym_id = v_gym and l.client_user_id = p_client_user_id and l.status = 'active'
   order by l.started_at desc limit 1;
  if p_after_message_id is not null then
    select c.created_at, c.id into v_at, v_id from coach.activity_comments c
     where c.id = p_after_message_id and c.activity_id = p_workout_id and c.visibility = 'client';
  end if;
  return pg_catalog.jsonb_build_object(
    'contract', 1,
    'version', coach.client_conversation_version_v1(p_client_user_id),
    'workoutId', p_workout_id,
    'coach', pg_catalog.jsonb_build_object('name', v_coach),
    'canPost', true,
    'messages', coalesce((
       select pg_catalog.jsonb_agg(coach.thread_message_json(x.id, p_client_user_id) order by x.created_at, x.id)
         from (select c.id, c.created_at from coach.activity_comments c
                where c.activity_id = p_workout_id and c.visibility = 'client'
                  and (v_id is null or (c.created_at, c.id) > (v_at, v_id))
                order by c.created_at, c.id limit 500) x), '[]'::jsonb),
    'reactions', coach.thread_reactions_json(p_workout_id, p_client_user_id));
end
$$;
revoke all on function coach.client_conversation_v1(uuid, uuid, uuid) from public;

-- 8. A client's reply. Refusals are raised with the code as the whole message (the client API maps them):
-- VALIDATION_FAILED, NOT_FOUND (also a draft, a rest day, too old, or another client's workout), NOT_LINKED, ARCHIVED,
-- TRAINING_OFF, RATE_LIMITED (20 messages an hour). The same p_client_message_id again returns the first message.
create or replace function coach.client_post_comment_v1(
  p_client_user_id uuid, p_workout_id uuid, p_body text, p_exercise_id uuid default null, p_client_message_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_body text := pg_catalog.btrim(p_body);
  v_gym uuid;
  v_status text;
  v_training boolean;
  v_id uuid;
  v_activity uuid;
begin
  if p_client_user_id is null or p_workout_id is null or v_body is null
     or pg_catalog.char_length(v_body) not between 1 and 2000 then
    raise exception 'VALIDATION_FAILED';
  end if;
  -- the workout: the client's own, published, a workout, not deleted, in the window
  select a.gym_id into v_gym from coach.calendar_activities a
   where a.id = p_workout_id and a.client_user_id = p_client_user_id and a.type = 'workout'
     and a.published_at is not null and a.deleted_at is null
     and a.day >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date - 120;
  if v_gym is null then raise exception 'NOT_FOUND'; end if;
  -- a retry: the same phone-made id returns the first message, before any limit is looked at
  if p_client_message_id is not null then
    select c.id, c.activity_id into v_id, v_activity from coach.activity_comments c
     where c.author_user_id = p_client_user_id and c.client_message_id = p_client_message_id;
    if v_id is not null then
      if v_activity <> p_workout_id then raise exception 'VALIDATION_FAILED'; end if;
      return pg_catalog.jsonb_build_object('message', coach.thread_message_json(v_id, p_client_user_id),
                                           'version', coach.client_conversation_version_v1(p_client_user_id));
    end if;
  end if;
  if not exists (select 1 from coach.client_links l where l.gym_id = v_gym and l.client_user_id = p_client_user_id and l.status = 'active') then
    raise exception 'NOT_LINKED';
  end if;
  select c.status, c.training_enabled into v_status, v_training from coach.gym_clients c
   where c.gym_id = v_gym and c.client_user_id = p_client_user_id;
  if v_status is distinct from 'active' then raise exception 'ARCHIVED'; end if;
  if not coalesce(v_training, false) then raise exception 'TRAINING_OFF'; end if;
  if p_exercise_id is not null and not exists (
       select 1 from coach.workout_exercises e where e.id = p_exercise_id and e.activity_id = p_workout_id) then
    raise exception 'VALIDATION_FAILED';
  end if;
  if (select pg_catalog.count(*) from coach.activity_comments c
       where c.author_user_id = p_client_user_id and c.created_at > pg_catalog.now() - interval '1 hour') >= 20 then
    raise exception 'RATE_LIMITED';
  end if;
  insert into coach.activity_comments (gym_id, activity_id, author_user_id, body, visibility, workout_exercise_id, client_message_id)
  values (v_gym, p_workout_id, p_client_user_id, v_body, 'client', p_exercise_id, p_client_message_id)
  on conflict (author_user_id, client_message_id) where client_message_id is not null do nothing
  returning id into v_id;
  if v_id is null then -- two retries at once: the other one won
    select c.id into v_id from coach.activity_comments c where c.author_user_id = p_client_user_id and c.client_message_id = p_client_message_id;
  end if;
  return pg_catalog.jsonb_build_object('message', coach.thread_message_json(v_id, p_client_user_id),
                                       'version', coach.client_conversation_version_v1(p_client_user_id));
end
$$;
revoke all on function coach.client_post_comment_v1(uuid, uuid, text, uuid, uuid) from public;

-- 9. Raise the client's counter and send one event on plan:<client id>. Both are best effort for the send only: a
-- failure to send is swallowed (the phone catches up on its next check), the counter is part of the save.
create or replace function coach.announce_thread_event(p_client uuid, p_event text, p_workout uuid, p_extra jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_version bigint;
begin
  insert into coach.client_conversation_versions as v (client_user_id, version, changed_at)
  values (p_client, 1, pg_catalog.now())
  on conflict (client_user_id) do update set version = v.version + 1, changed_at = pg_catalog.now()
  returning v.version into v_version;
  if pg_catalog.to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  begin
    execute 'select realtime.send($1, $2, $3, true)'
      using pg_catalog.jsonb_build_object('event', p_event, 'workoutId', p_workout, 'version', v_version::text) || coalesce(p_extra, '{}'::jsonb),
            p_event, 'plan:' || p_client::text;
  exception when others then
    null; -- never block a save
  end;
end
$$;
revoke all on function coach.announce_thread_event(uuid, text, uuid, jsonb) from public;

-- Comments: a client-visible message added, edited or deleted (a private note changes nothing here). A workout that is
-- being deleted takes its comments with it; the workout's own trigger already raises the plan version then, so a
-- comment whose workout is gone is skipped.
create or replace function coach.thread_comment_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_client uuid;
begin
  if tg_op = 'DELETE' then
    if old.visibility <> 'client' then return null; end if;
    select a.client_user_id into v_client from coach.calendar_activities a where a.id = old.activity_id;
    if v_client is not null then
      perform coach.announce_thread_event(v_client, 'message_removed', old.activity_id, pg_catalog.jsonb_build_object('messageId', old.id));
    end if;
    return null;
  end if;
  if new.visibility <> 'client' and (tg_op = 'INSERT' or old.visibility <> 'client') then return null; end if;
  select a.client_user_id into v_client from coach.calendar_activities a where a.id = new.activity_id;
  if v_client is null then return null; end if;
  if new.visibility = 'client' then
    perform coach.announce_thread_event(v_client, 'message_added', new.activity_id,
      pg_catalog.jsonb_build_object('message', coach.thread_message_json(new.id, v_client)));
  else -- turned private: it leaves the client's thread
    perform coach.announce_thread_event(v_client, 'message_removed', new.activity_id, pg_catalog.jsonb_build_object('messageId', new.id));
  end if;
  return null;
end
$$;
revoke all on function coach.thread_comment_changed() from public;
create trigger thread_comment_insert_update after insert or update on coach.activity_comments
  for each row execute function coach.thread_comment_changed();
create trigger thread_comment_delete after delete on coach.activity_comments
  for each row execute function coach.thread_comment_changed();

-- Reactions: any add or removal changes what the client sees.
create or replace function coach.thread_reaction_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_activity uuid := case when tg_op = 'DELETE' then old.activity_id else new.activity_id end;
  v_client uuid;
begin
  select a.client_user_id into v_client from coach.calendar_activities a where a.id = v_activity;
  if v_client is null then return null; end if;
  perform coach.announce_thread_event(v_client, 'reactions_changed', v_activity,
    pg_catalog.jsonb_build_object('reactions', coach.thread_reactions_json(v_activity, v_client)));
  return null;
end
$$;
revoke all on function coach.thread_reaction_changed() from public;
create trigger thread_reaction_changed after insert or delete on coach.activity_reactions
  for each row execute function coach.thread_reaction_changed();
