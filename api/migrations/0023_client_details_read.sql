-- A coach reads one client's profile details (CW-ADR-045, Proposed). Migration 0023.
--
-- coach_read.client_profiles (migration 0007) stays NOT granted: it carries more than the Profile and
-- settings card needs, and whether a coach may read a client's profile is the client repo's open question
-- Q-059. This view is the narrow step: email, date of birth, sex, height, phone, the address parts and the
-- latest weigh-in, and only for the clients of the gym set for the request. It has no name and no photo
-- (the name is in coach_read.client_names). The targets are read from coach_read.targets, already granted.
--
-- Removing the grant later turns the card into an error state; the rest of the page keeps working.

create view coach_read.client_details as
  select g.gym_id, g.client_user_id, u.email, p.date_of_birth, p.sex, p.height_mm, p.phone,
         p.address_line1, p.address_line2, p.city, p.state, p.pin_code,
         wi.weight_grams as latest_weight_grams
  from coach_read.gym_client_ids g
  join app.users u on u.id = g.client_user_id
  left join app.profiles p on p.user_id = g.client_user_id
  left join lateral (
    select weight_grams from app.weigh_ins w where w.user_id = g.client_user_id order by w.day desc, w.recorded_at desc limit 1
  ) wi on true;

grant select on coach_read.client_details to coach_api;
