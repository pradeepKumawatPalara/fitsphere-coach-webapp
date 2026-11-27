-- Built-in reference values (gym_id null). A gym adds its own with its gym_id.
-- Values come from the design; the movement-pattern list is incomplete on purpose: the coaches
-- confirm the full list (only Squat and Split squat are shown in the design).

insert into coach.ref_values (category, code, label, sort_order) values
  ('client_goal', 'fat_loss', 'Fat loss', 1),
  ('client_goal', 'muscle_gain', 'Muscle gain', 2),
  ('client_goal', 'recomp', 'Recomp', 3),
  ('client_goal', 'strength', 'Strength', 4),
  ('client_goal', 'general_fitness', 'General fitness', 5),
  ('movement_pattern', 'squat', 'Squat', 1),
  ('movement_pattern', 'split_squat', 'Split squat', 2),
  ('habit_unit', 'litres', 'litres', 1),
  ('workout_label', 'upper', 'Upper', 1),
  ('workout_label', 'lower', 'Lower', 2),
  ('workout_label', 'engine', 'Engine', 3),
  ('workout_label', 'conditioning', 'Conditioning', 4),
  ('workout_label', 'rest', 'Rest', 5);
