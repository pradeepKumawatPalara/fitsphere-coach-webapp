## Every design screen maps to tables

From the design canvas "FitSphere Coach — Web". `coach_read.*` are the read-only views over the client app's data. "Computed" means worked out from the logs and not stored.

| Screen | Tables it uses |
|---|---|
| **01 Dashboard**: needs attention, compliance, touchpoints, to-do, live feed | `alert_settings`, `alert_snoozes`, `coach_tasks`, `gym_clients`, `client_links`, `notifications`; computed from `coach_read.workouts`, `meals`, `weigh_ins`, `targets` |
| **01b Dashboard states**: filters, snooze, coaching services, add task, bell, first visit | `alert_settings`, `alert_snoozes`, `gym_clients` (the five switches), `coach_tasks`, `notifications` |
| **02 Clients**: list, cards, export | `gym_clients`, `client_links`, `client_tags`, `client_tag_links`; names and details from `coach_read.client_profiles` (not granted yet) |
| **02a Client calendar**: weeks, workouts, rest days, add, move, copy | `calendar_activities`, `workout_exercises`, `exercise_sets`, `trainings`, `client_plans` |
| **02b Clients states**: add client, export CSV, tags, row menu, habit target, exercise search, assign program | `invitations`, `gym_clients`, `client_tags`, `lifestyle_targets`, `exercises`, `exercise_patterns`, `exercise_synonyms`, `trainings` |
| **02c Workout drawer**: sets, notes, conversation, reactions, history search | `workout_exercises`, `exercise_sets`, `activity_comments`, `activity_reactions`, `activity_attachments`; history from `coach_read.workouts` |
| **02d Add to an empty day**: workout, rest day, program, paste | `calendar_activities`, `workout_templates`, `trainings`, `programs` |
| **02e and 02f Plans**: list, add plan | `client_plans` |
| **Habits and targets** | `lifestyle_targets`, `habit_logs`; calories, protein, steps and sleep targets from `coach_read.targets`; water from the client app's `water_logs` |
| **03 Coaches**: team list | `gym_members`, `member_profiles`, `invitations`, `client_links` |
| **03b Coaches states**: add coach, resend, cancel, move client, deactivate, hand over | `invitations`, `invitation_sends`, `gym_members`, `client_links`, `audit_log` |
| **04 Programs and 04a builder**: weeks, days, workouts | `programs`, `program_weeks`, `program_days`, `workout_templates`, `workout_exercises`, `exercise_sets` |
| **04b Programs states**: add, assign, settings, clients on a program | `programs`, `trainings`, `gym_clients` |
| **Settings**: name, photo, theme, units, time zone | `member_profiles` |
| **Notifications panel** | `notifications` |
| **Diet plan** (client app requirement, no design screen yet) | `diet_plans`, `diet_plan_meals`, `diet_plan_options`, `diet_plan_option_items` |

Shown in the design but not in the MVP (`CLAUDE.md`), so no tables yet: messages, weekly check-ins and intake forms, client tabs for goals, equipment and files, billing.
