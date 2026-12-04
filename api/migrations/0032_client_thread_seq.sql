-- CW-D-53: the coach web app learns that a client's thread changed (task D07.7, coach side).
-- The phone's counter (coach.client_conversation_versions, migration 0031) deliberately ignores private notes. A coach
-- must see those too, and a deletion, so the coach side has its own counter: one row per client in their gym that rises on
-- ANY change to a comment (private ones included) or a reaction. It carries no content, only a number.
-- The coach API reads it about once a second for each open stream (api/src/routes/calendar-thread-events.ts), through the
-- ordinary pooled connection: no LISTEN is needed (the transaction pooler does not support it).
-- Additive only: one table, two functions, two triggers. Nothing existing is edited.

create table coach.client_thread_seq (
  gym_id uuid not null,
  client_user_id uuid not null,
  seq bigint not null default 1 check (seq >= 1),
  changed_at timestamptz not null default now(),
  primary key (gym_id, client_user_id),
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade
);
alter table coach.client_thread_seq enable row level security;
create policy gym_read on coach.client_thread_seq for select to coach_api using (gym_id = coach.current_gym_id());
grant select on coach.client_thread_seq to coach_api;

-- Raise the counter for the client the activity belongs to. A comment whose workout is gone (a workout being deleted
-- takes its comments with it) is skipped, as is a client no longer in the gym.
create or replace function coach.bump_thread_seq() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_activity uuid := case when tg_op = 'DELETE' then old.activity_id else new.activity_id end;
begin
  insert into coach.client_thread_seq as s (gym_id, client_user_id, seq, changed_at)
  select a.gym_id, a.client_user_id, 1, pg_catalog.now()
    from coach.calendar_activities a
   where a.id = v_activity
     and exists (select 1 from coach.gym_clients c where c.gym_id = a.gym_id and c.client_user_id = a.client_user_id)
  on conflict (gym_id, client_user_id) do update set seq = s.seq + 1, changed_at = pg_catalog.now();
  return null;
end
$$;
revoke all on function coach.bump_thread_seq() from public;

create trigger thread_seq_comment after insert or update or delete on coach.activity_comments
  for each row execute function coach.bump_thread_seq();
create trigger thread_seq_reaction after insert or delete on coach.activity_reactions
  for each row execute function coach.bump_thread_seq();
