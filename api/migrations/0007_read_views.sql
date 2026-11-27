-- Read-only views over the client app's tables (the stable contract, CW-ADR-028).
-- The API reads the client's logs only through these views, so a change in the client repo
-- changes a view here, not the API code. They run with the owner's rights (so they can read
-- app tables that have row level security and no policies) and show only the clients of the
-- gym set for the request. The API narrows further by role: a coach sees their own clients.
-- Whether a coach may read a client's logs follows the permission matrix (client repo,
-- docs/security/data-and-threat-model.md): read-only, after the client accepted the link.

create schema if not exists coach_read;

create view coach_read.gym_client_ids as
  select gc.gym_id, gc.client_user_id
  from coach.gym_clients gc
  where gc.gym_id = coach.current_gym_id();

create view coach_read.workouts as
  select w.user_id as client_user_id, w.id, w.day, w.exercises, w.recorded_at,
         w.timer_started_at, w.timer_counted_seconds, w.timer_running_since, w.timer_done_at
  from app.workouts w
  join coach_read.gym_client_ids g on g.client_user_id = w.user_id
  where w.deleted_at is null;

create view coach_read.meals as
  select m.user_id as client_user_id, m.id, m.day, m.meal_type, m.tags, m.items,
         m.kcal, m.protein_g, m.carbs_g, m.fat_g, m.fibre_g, m.recorded_at
  from app.meals m
  join coach_read.gym_client_ids g on g.client_user_id = m.user_id
  where m.deleted_at is null;

create view coach_read.weigh_ins as
  select x.user_id as client_user_id, x.day, x.weight_grams, x.source, x.recorded_at
  from app.weigh_ins x
  join coach_read.gym_client_ids g on g.client_user_id = x.user_id;

create view coach_read.measurements as
  select x.user_id as client_user_id, x.day, x.upper_waist_mm, x.lower_waist_mm, x.chest_mm,
         x.hips_mm, x.arm_mm, x.thigh_mm, x.notes, x.recorded_at
  from app.measurements x
  join coach_read.gym_client_ids g on g.client_user_id = x.user_id;

create view coach_read.step_counts as
  select x.user_id as client_user_id, x.day, x.steps, x.source, x.recorded_at
  from app.step_counts x
  join coach_read.gym_client_ids g on g.client_user_id = x.user_id;

create view coach_read.sleep_logs as
  select x.user_id as client_user_id, x.day, x.sleep_minutes, x.recorded_at
  from app.sleep_logs x
  join coach_read.gym_client_ids g on g.client_user_id = x.user_id;

-- The client app's own daily water log (migration 0040). Other habits live in coach.habit_logs.
create view coach_read.water_logs as
  select x.user_id as client_user_id, x.day, x.water_ml, x.recorded_at
  from app.water_logs x
  join coach_read.gym_client_ids g on g.client_user_id = x.user_id;

create view coach_read.targets as
  select x.user_id as client_user_id, x.kind, x.day, x.value, x.set_by_user_id, x.set_at
  from app.targets x
  join coach_read.gym_client_ids g on g.client_user_id = x.user_id;

-- FitSphere's exercise library with its first details row (same rule as the client API).
create view coach_read.exercise_library as
  select e.code, e.name, e.exercise_group, e.log_type, e.aliases,
         d.primary_muscle, d.muscles_worked, d.equipment, d.tags, d.video_url
  from app.exercises e
  left join lateral (
    select * from app.exercise_details d where d.exercise_code = e.code order by d.library_row limit 1
  ) d on true;

-- The client's own details for the client list and the CSV export. NOT granted to coach_api
-- yet: whether a coach may read a client's profile is an open question in the client repo
-- (Q-059). Grant it in a later migration once that is decided.
create view coach_read.client_profiles as
  select g.gym_id, u.id as client_user_id, u.email, p.name, p.date_of_birth, p.sex, p.height_mm,
         p.phone, p.address_line1, p.address_line2, p.city, p.state, p.pin_code, p.photo_media_id,
         wi.weight_grams as latest_weight_grams
  from coach_read.gym_client_ids g
  join app.users u on u.id = g.client_user_id
  left join app.profiles p on p.user_id = u.id
  left join lateral (
    select weight_grams from app.weigh_ins w where w.user_id = u.id order by w.day desc limit 1
  ) wi on true;

grant usage on schema coach_read to coach_api;
grant select on
  coach_read.gym_client_ids, coach_read.workouts, coach_read.meals, coach_read.weigh_ins,
  coach_read.measurements, coach_read.step_counts, coach_read.sleep_logs, coach_read.water_logs,
  coach_read.targets,
  coach_read.exercise_library
to coach_api;
