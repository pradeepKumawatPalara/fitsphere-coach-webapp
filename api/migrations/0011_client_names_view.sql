-- Clients' names for the coach screens (Coaches page, then Clients). The design shows a client's name
-- everywhere, so the coach API needs it. coach_read.client_profiles (name, birth date, phone,
-- address ...) stays NOT granted: whether a coach may read a client's profile is still an open
-- question in the client repo (Q-059). This view carries the name only, and only for the clients of
-- the gym the request is for.

create view coach_read.client_names as
  select g.gym_id, g.client_user_id, p.name
  from coach_read.gym_client_ids g
  left join app.profiles p on p.user_id = g.client_user_id;

grant select on coach_read.client_names to coach_api;
