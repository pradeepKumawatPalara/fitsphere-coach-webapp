-- STUB for the FitSphere client repo's CI (thread contract 1, CW-ADR-052). Standalone: needs none of the coach tables.
-- Creates schema coach and the same three functions with the same signatures as the real ones (api/migrations/0031):
--   coach.client_conversation_v1(p_client_user_id uuid, p_workout_id uuid, p_after_message_id uuid default null) returns jsonb
--   coach.client_post_comment_v1(p_client_user_id, p_workout_id, p_body, p_exercise_id default null, p_client_message_id default null) returns jsonb
--   coach.client_conversation_version_v1(p_client_user_id uuid) returns text
-- It keeps a tiny table so a test can post, read, catch up and retry; the real functions keep the same shapes.
--
-- The one workout with a thread is 00000000-0000-4000-8000-000000000001 ("Upper A", the same id as the plan stub),
-- its exercise is 00000000-0000-4000-8000-000000000011. Any other workout id gives the empty answer (canPost false)
-- and a post to it fails with NOT_FOUND. It starts with two coach messages and one coach reaction.
--
-- To test the phone's error handling, post a body that starts with "stub:" followed by a code; the function then
-- raises exactly that code as its whole message, as the real one does: stub:VALIDATION_FAILED, stub:NOT_FOUND,
-- stub:NOT_LINKED, stub:ARCHIVED, stub:TRAINING_OFF, stub:RATE_LIMITED.
--
-- The live events the real database sends on plan:<client user id> (not simulated here) look like this; the "message"
-- has the same shape as an element of "messages" below, and "version" is the conversation version after the change:
--   {"event":"message_added","workoutId":"<uuid>","version":"8","message":{...}}
--   {"event":"message_removed","workoutId":"<uuid>","version":"9","messageId":"<uuid>"}
--   {"event":"reactions_changed","workoutId":"<uuid>","version":"10","reactions":{"workout":[...],"exercises":[...]}}
-- A breaking change becomes _v2; v1 keeps this shape.

create schema if not exists coach;

create table if not exists coach.stub_thread (
  seq bigint generated always as identity primary key,
  id uuid not null unique,
  workout_id uuid not null,
  from_me boolean not null,
  author_name text,
  body text not null,
  created_at timestamptz not null,
  exercise_id uuid,
  client_message_id uuid unique
);
insert into coach.stub_thread (id, workout_id, from_me, author_name, body, created_at, exercise_id)
select * from (values
  ('00000000-0000-4000-8000-0000000000c1'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, false, 'Asha',
   'Great bar speed on sets 1 and 2. Same weight next week.', '2026-12-01T13:10:00Z'::timestamptz, null::uuid),
  ('00000000-0000-4000-8000-0000000000c2'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, false, 'Asha',
   'How did the last set feel?', '2026-12-01T13:12:00Z'::timestamptz, '00000000-0000-4000-8000-000000000011'::uuid)
) v(id, workout_id, from_me, author_name, body, created_at, exercise_id)
where not exists (select 1 from coach.stub_thread);

create or replace function coach._stub_message(p_id uuid) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', t.id, 'from', case when t.from_me then 'me' else 'coach' end,
    'authorName', case when t.from_me then null else t.author_name end,
    'body', t.body,
    'createdAt', to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'editedAt', null, 'exerciseId', t.exercise_id,
    'clientMessageId', case when t.from_me then t.client_message_id else null end)
  from coach.stub_thread t where t.id = p_id
$$;

create or replace function coach._stub_reactions() returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'workout', (select jsonb_agg(jsonb_build_object('reaction', k, 'count', case when k = 'thumbs_up' then 1 else 0 end,
                  'mine', false, 'fromCoach', k = 'thumbs_up') order by o)
                from unnest(array['thumbs_up','thumbs_down','strong','fire','love','celebrate']) with ordinality as x(k, o)),
    'exercises', '[]'::jsonb)
$$;

create or replace function coach.client_conversation_version_v1(p_client_user_id uuid) returns text
language sql stable as $$
  -- rises with every message in the stub, like the real counter rises with every change
  select (6 + count(*))::text from coach.stub_thread
$$;

create or replace function coach.client_conversation_v1(p_client_user_id uuid, p_workout_id uuid, p_after_message_id uuid default null) returns jsonb
language plpgsql stable as $$
declare
  v_seq bigint;
begin
  if p_client_user_id is null or p_workout_id is null then
    raise exception 'client_conversation_v1: client and workout are required' using errcode = '22023';
  end if;
  if p_workout_id <> '00000000-0000-4000-8000-000000000001' then
    return jsonb_build_object('contract', 1, 'version', '0', 'workoutId', p_workout_id, 'coach', null, 'canPost', false,
      'messages', '[]'::jsonb, 'reactions', jsonb_build_object('workout', '[]'::jsonb, 'exercises', '[]'::jsonb));
  end if;
  select seq into v_seq from coach.stub_thread where id = p_after_message_id and workout_id = p_workout_id;
  return jsonb_build_object(
    'contract', 1, 'version', coach.client_conversation_version_v1(p_client_user_id), 'workoutId', p_workout_id,
    'coach', jsonb_build_object('name', 'Asha'), 'canPost', true,
    'messages', coalesce((select jsonb_agg(coach._stub_message(t.id) order by t.created_at, t.id)
                            from coach.stub_thread t where t.workout_id = p_workout_id and (v_seq is null or t.seq > v_seq)), '[]'::jsonb),
    'reactions', coach._stub_reactions());
end
$$;

create or replace function coach.client_post_comment_v1(
  p_client_user_id uuid, p_workout_id uuid, p_body text, p_exercise_id uuid default null, p_client_message_id uuid default null
) returns jsonb
language plpgsql as $$
declare
  v_body text := btrim(p_body);
  v_id uuid;
begin
  if p_client_user_id is null or p_workout_id is null or v_body is null or char_length(v_body) not between 1 and 2000 then
    raise exception 'VALIDATION_FAILED';
  end if;
  if v_body like 'stub:%' then
    raise exception '%', substr(v_body, 6);
  end if;
  if p_workout_id <> '00000000-0000-4000-8000-000000000001' then raise exception 'NOT_FOUND'; end if;
  if p_exercise_id is not null and p_exercise_id <> '00000000-0000-4000-8000-000000000011' then
    raise exception 'VALIDATION_FAILED';
  end if;
  if p_client_message_id is not null then
    select id into v_id from coach.stub_thread where client_message_id = p_client_message_id;
  end if;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into coach.stub_thread (id, workout_id, from_me, body, created_at, exercise_id, client_message_id)
    values (v_id, p_workout_id, true, v_body, now(), p_exercise_id, p_client_message_id);
  end if;
  return jsonb_build_object('message', coach._stub_message(v_id), 'version', coach.client_conversation_version_v1(p_client_user_id));
end
$$;
