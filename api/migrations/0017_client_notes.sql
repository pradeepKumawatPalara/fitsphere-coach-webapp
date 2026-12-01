-- Private coach notes about a client, with pin (task D05.2, CW-ADR-035).
-- A note is about the person, not about one calendar item (that is coach.activity_comments). It is never shown
-- to the client: the client app has no access to schema coach. Row level security keeps it inside the gym;
-- which coach may read it (the assigned coach and the head coach) is decided by the API.

create table coach.client_notes (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  client_user_id uuid not null,
  author_user_id uuid references app.users (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  foreign key (gym_id, client_user_id) references coach.gym_clients (gym_id, client_user_id) on delete cascade
);
create index client_notes_client on coach.client_notes (gym_id, client_user_id, pinned desc, created_at desc);

alter table coach.client_notes enable row level security;
create policy gym_isolation on coach.client_notes to coach_api
  using (gym_id = coach.current_gym_id()) with check (gym_id = coach.current_gym_id());
grant select, insert, update, delete on coach.client_notes to coach_api;
