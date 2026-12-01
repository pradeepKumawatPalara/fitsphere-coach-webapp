# Data model: schema `coach`

Status: 🟡 Proposal, matches the migrations in `api/migrations` (CW-ADR-025, CW-ADR-028). The part below "Diagrams" is generated; edit `docs/data-model.header.md` and `docs/data-model.screens.md`, then run `npm run erd` in `api/`.

## How it fits with the client app

- Everyone, clients and coaches, is a row in the client app's `app.users`. We reference it and never write it (D-90).
- Our own tables live in schema `coach`. The coach API connects as the restricted role `coach_api`, so row level security applies: every gym table has `gym_id`, and the gym comes from the signed-in person's membership, never from the request.
- The client's logs (workouts, meals, weigh-ins ...) are read through views in schema `coach_read`, which show only the clients of the current gym.
- A coach and a client are linked by `coach.client_links`, created only when the client accepts an invitation (so it is also the consent record).

## Conventions

- Tables are plural `snake_case`; primary keys are `id uuid`.
- Instants are `timestamptz` in UTC; a day the user chose is a `date`.
- A foreign key to `app.users` that names the **owner** of a row cascades. One that only names the **author** is set to null.
- Migrations are additive: new tables and nullable columns, never a rename. Change a table with a new numbered file.

## Diagrams

Generated from the migrations in `api/migrations` (37 tables). Do not edit by hand: run `npm run erd` in `api/`. `app_users` is the client app's `app.users` table, which we reference but never write.

### Gym, people and invitations

```mermaid
erDiagram
  gyms {
    uuid id PK
    text name
    text timezone
    timestamptz created_at
    timestamptz updated_at
  }
  gym_settings {
    uuid gym_id PK,FK
    int4 touchpoint_weekly_goal
    int2 week_reset_day
    timestamptz updated_at
  }
  gym_members {
    uuid id PK
    uuid gym_id FK
    uuid user_id FK
    text role
    text status
    timestamptz invited_at
    timestamptz deactivated_at
    timestamptz created_at
    timestamptz updated_at
  }
  member_profiles {
    uuid user_id PK,FK
    text display_name
    text photo_key
    text theme
    text weight_unit
    text time_zone
    timestamptz created_at
    timestamptz updated_at
  }
  invitations {
    uuid id PK
    uuid gym_id FK
    text kind
    text email
    text invited_name
    text role
    uuid invited_by_user_id FK
    uuid coach_user_id FK
    jsonb services
    text_array tags
    text token_hash
    text status
    timestamptz sent_at
    timestamptz expires_at
    int4 resend_count
    uuid accepted_user_id FK
    timestamptz accepted_at
    timestamptz cancelled_at
    timestamptz created_at
  }
  invitation_sends {
    uuid id PK
    uuid gym_id FK
    uuid invitation_id FK
    uuid sent_by_user_id FK
    timestamptz sent_at
  }
  client_links {
    uuid id PK
    uuid gym_id FK
    uuid coach_user_id FK
    uuid client_user_id FK
    uuid invitation_id FK
    text status
    timestamptz started_at
    timestamptz ended_at
    text end_reason
    uuid ended_by_user_id FK
    timestamptz created_at
  }
  alert_settings {
    uuid id PK
    uuid gym_id FK
    text rule
    numeric threshold
    bool enabled
    timestamptz updated_at
  }
  alert_snoozes {
    uuid id PK
    uuid gym_id FK
    uuid coach_user_id FK
    uuid client_user_id FK
    timestamptz snoozed_until
    timestamptz created_at
  }
  ref_values {
    uuid id PK
    text category
    text code
    text label
    int4 sort_order
    bool is_active
    uuid gym_id FK
    jsonb meta
  }
  app_users {
    uuid id PK
  }
  alert_settings }o--|| gyms : "gym_id (cascade)"
  alert_snoozes }o--|| app_users : "client_user_id (cascade)"
  alert_snoozes }o--|| app_users : "coach_user_id (cascade)"
  alert_snoozes }o--|| gyms : "gym_id (cascade)"
  client_links }o--|| app_users : "client_user_id (cascade)"
  client_links }o--|| app_users : "coach_user_id (cascade)"
  client_links }o--o| app_users : "ended_by_user_id (set null)"
  client_links }o--|| gyms : "gym_id (cascade)"
  client_links }o--o| invitations : "invitation_id (set null)"
  gym_members }o--|| gyms : "gym_id (cascade)"
  gym_members }o--|| app_users : "user_id (cascade)"
  gym_settings }o--|| gyms : "gym_id (cascade)"
  invitation_sends }o--|| gyms : "gym_id (cascade)"
  invitation_sends }o--|| invitations : "invitation_id (cascade)"
  invitation_sends }o--|| app_users : "sent_by_user_id (cascade)"
  invitations }o--o| app_users : "accepted_user_id (set null)"
  invitations }o--o| app_users : "coach_user_id (set null)"
  invitations }o--|| gyms : "gym_id (cascade)"
  invitations }o--o| app_users : "invited_by_user_id (set null)"
  member_profiles }o--|| app_users : "user_id (cascade)"
  ref_values }o--o| gyms : "gym_id (cascade)"
```

### Clients and library

```mermaid
erDiagram
  gym_clients {
    uuid gym_id PK,FK
    uuid client_user_id PK,FK
    text status
    timestamptz started_at
    timestamptz archived_at
    text goal
    text referred_by
    text time_zone
    bool training_enabled
    bool nutrition_enabled
    bool checkins_enabled
    bool touchpoints_enabled
    bool autonomy_enabled
    timestamptz created_at
    timestamptz updated_at
  }
  client_tags {
    uuid id PK
    uuid gym_id FK
    text name
    timestamptz created_at
  }
  client_tag_links {
    uuid gym_id FK
    uuid client_user_id PK,FK
    uuid tag_id PK,FK
  }
  client_notes {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    uuid author_user_id FK
    text body
    boolean pinned
    timestamptz created_at
    timestamptz edited_at
  }
  exercises {
    uuid id PK
    uuid gym_id FK
    uuid owner_user_id FK
    text name
    text equipment
    text movement_pattern
    text video_url
    timestamptz created_at
    timestamptz updated_at
  }
  exercise_patterns {
    text exercise_code PK
    text movement_pattern PK
  }
  exercise_synonyms {
    uuid id PK
    uuid gym_id FK
    text term
    text_array matches
  }
  app_users {
    uuid id PK
  }
  gyms {
    uuid id
  }
  client_tag_links }o--|| gym_clients : "gym_id, client_user_id (cascade)"
  client_tag_links }o--|| client_tags : "tag_id (cascade)"
  client_tags }o--|| gyms : "gym_id (cascade)"
  client_notes }o--|| gym_clients : "gym_id, client_user_id (cascade)"
  exercise_synonyms }o--o| gyms : "gym_id (cascade)"
  exercises }o--|| gyms : "gym_id (cascade)"
  exercises }o--o| app_users : "owner_user_id (set null)"
  gym_clients }o--|| app_users : "client_user_id (cascade)"
  gym_clients }o--|| gyms : "gym_id (cascade)"
```

### Workouts, programs and calendar

```mermaid
erDiagram
  workout_templates {
    uuid id PK
    uuid gym_id FK
    uuid owner_user_id FK
    text name
    text workout_label
    text coach_note
    text warmup_text
    text cooldown_text
    timestamptz created_at
    timestamptz updated_at
  }
  workout_exercises {
    uuid id PK
    uuid gym_id FK
    uuid workout_id FK
    uuid activity_id FK
    int4 position
    text label
    text block
    text exercise_code
    uuid custom_exercise_id FK
    text exercise_name
    int2 superset_group
    text coach_note
    text demo_video_url
  }
  exercise_sets {
    uuid id PK
    uuid gym_id FK
    uuid workout_exercise_id FK
    int4 position
    int4 reps
    int4 weight_grams
    text tempo
    numeric rpe
    int4 rest_seconds
    int4 duration_seconds
    int4 distance_metres
    bool per_side
    text note
  }
  programs {
    uuid id PK
    uuid gym_id FK
    uuid owner_user_id FK
    text name
    text description
    text type
    text level
    bool is_template
    bool clients_can_comment
    bool clients_can_message_coach
    bool clients_can_upload_videos
    int4 show_past_days
    int4 show_upcoming_days
    int4 version
    timestamptz archived_at
    timestamptz created_at
    timestamptz updated_at
  }
  program_weeks {
    uuid id PK
    uuid gym_id FK
    uuid program_id FK
    int2 week_no
    text name
  }
  program_days {
    uuid id PK
    uuid gym_id FK
    uuid program_id FK
    int2 week_no FK
    int2 day_no
    date calendar_date
    int4 position
    uuid workout_id FK
    text rest_note
  }
  trainings {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    uuid program_id FK
    uuid assignment_batch_id
    uuid assigned_by_user_id FK
    date start_date
    int4 start_from_day
    bool keep_in_sync
    text status
    timestamptz removed_at
    int4 program_version_synced
    timestamptz created_at
    timestamptz updated_at
  }
  calendar_activities {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    date day
    text type
    int4 position
    text title
    text status
    date moved_from_day
    text coach_note
    uuid training_id FK
    uuid workout_template_id FK
    uuid created_by_user_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  app_users {
    uuid id PK
  }
  exercises {
    uuid id
  }
  gym_clients {
    uuid id
  }
  gyms {
    uuid id
  }
  calendar_activities }o--o| app_users : "created_by_user_id (set null)"
  calendar_activities }o--|| gym_clients : "gym_id, client_user_id (cascade)"
  calendar_activities }o--o| trainings : "training_id (set null)"
  calendar_activities }o--o| workout_templates : "workout_template_id (set null)"
  exercise_sets }o--o| gyms : "gym_id (cascade)"
  exercise_sets }o--|| workout_exercises : "workout_exercise_id (cascade)"
  program_days }o--o| gyms : "gym_id (cascade)"
  program_days }o--|| programs : "program_id (cascade)"
  program_days }o--o| program_weeks : "program_id, week_no (cascade)"
  program_days }o--o| workout_templates : "workout_id (set null)"
  program_weeks }o--o| gyms : "gym_id (cascade)"
  program_weeks }o--|| programs : "program_id (cascade)"
  programs }o--o| gyms : "gym_id (cascade)"
  programs }o--o| app_users : "owner_user_id (set null)"
  trainings }o--o| app_users : "assigned_by_user_id (set null)"
  trainings }o--|| gym_clients : "gym_id, client_user_id (cascade)"
  trainings }o--|| programs : "program_id (restrict)"
  workout_exercises }o--o| calendar_activities : "activity_id (cascade)"
  workout_exercises }o--o| exercises : "custom_exercise_id (set null)"
  workout_exercises }o--o| gyms : "gym_id (cascade)"
  workout_exercises }o--o| workout_templates : "workout_id (cascade)"
  workout_templates }o--o| gyms : "gym_id (cascade)"
  workout_templates }o--o| app_users : "owner_user_id (set null)"
```

### Plans, comments and habits

```mermaid
erDiagram
  client_plans {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    date start_date
    date end_date
    int4 length_value
    text length_unit
    text_array priorities
    jsonb daily_notes
    uuid created_by_user_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  diet_plans {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    text name
    date start_date
    date end_date
    uuid set_by_user_id FK
    int4 version
    timestamptz created_at
    timestamptz updated_at
  }
  diet_plan_meals {
    uuid id PK
    uuid gym_id FK
    uuid diet_plan_id FK
    text slot
  }
  diet_plan_options {
    uuid id PK
    uuid gym_id FK
    uuid meal_id FK
    int2 position
    text name
    numeric kcal
    numeric protein_g
  }
  diet_plan_option_items {
    uuid id PK
    uuid gym_id FK
    uuid option_id FK
    int2 position
    text ingredient
    numeric quantity
    text unit
    bool is_protein_source
  }
  activity_comments {
    uuid id PK
    uuid gym_id FK
    uuid activity_id FK
    uuid author_user_id FK
    text body
    text visibility
    timestamptz created_at
    timestamptz edited_at
  }
  activity_reactions {
    uuid id PK
    uuid gym_id FK
    uuid activity_id FK
    uuid workout_exercise_id FK
    uuid author_user_id FK
    text reaction
    timestamptz created_at
  }
  activity_attachments {
    uuid id PK
    uuid gym_id FK
    uuid activity_id FK
    uuid comment_id FK
    text kind
    text storage_key
    text content_type
    int8 size_bytes
    uuid uploaded_by_user_id FK
    timestamptz created_at
    timestamptz deleted_at
  }
  lifestyle_targets {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    text name
    text icon
    text note
    numeric target_value
    text unit
    numeric tolerance
    date start_date
    date end_date
    time reminder_time
    text repeat_rule
    int4 repeat_weeks
    uuid created_by_user_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  habit_logs {
    uuid id PK
    uuid gym_id FK
    uuid client_user_id FK
    uuid target_id FK
    date day
    numeric value
    text source
    timestamptz recorded_at
  }
  app_users {
    uuid id PK
  }
  calendar_activities {
    uuid id
  }
  gym_clients {
    uuid id
  }
  gyms {
    uuid id
  }
  workout_exercises {
    uuid id
  }
  activity_attachments }o--|| calendar_activities : "activity_id (cascade)"
  activity_attachments }o--o| activity_comments : "comment_id (cascade)"
  activity_attachments }o--|| gyms : "gym_id (cascade)"
  activity_attachments }o--o| app_users : "uploaded_by_user_id (set null)"
  activity_comments }o--|| calendar_activities : "activity_id (cascade)"
  activity_comments }o--o| app_users : "author_user_id (set null)"
  activity_comments }o--|| gyms : "gym_id (cascade)"
  activity_reactions }o--|| calendar_activities : "activity_id (cascade)"
  activity_reactions }o--|| app_users : "author_user_id (cascade)"
  activity_reactions }o--|| gyms : "gym_id (cascade)"
  activity_reactions }o--o| workout_exercises : "workout_exercise_id (cascade)"
  client_plans }o--o| app_users : "created_by_user_id (set null)"
  client_plans }o--|| gym_clients : "gym_id, client_user_id (cascade)"
  diet_plan_meals }o--|| diet_plans : "diet_plan_id (cascade)"
  diet_plan_meals }o--|| gyms : "gym_id (cascade)"
  diet_plan_option_items }o--|| gyms : "gym_id (cascade)"
  diet_plan_option_items }o--|| diet_plan_options : "option_id (cascade)"
  diet_plan_options }o--|| gyms : "gym_id (cascade)"
  diet_plan_options }o--|| diet_plan_meals : "meal_id (cascade)"
  diet_plans }o--|| gym_clients : "gym_id, client_user_id (cascade)"
  diet_plans }o--o| app_users : "set_by_user_id (set null)"
  habit_logs }o--|| app_users : "client_user_id (cascade)"
  habit_logs }o--|| gyms : "gym_id (cascade)"
  habit_logs }o--|| lifestyle_targets : "target_id (cascade)"
  lifestyle_targets }o--o| app_users : "created_by_user_id (set null)"
  lifestyle_targets }o--|| gym_clients : "gym_id, client_user_id (cascade)"
```

### Tasks, notifications and audit

```mermaid
erDiagram
  coach_tasks {
    uuid id PK
    uuid gym_id FK
    uuid coach_user_id FK
    uuid client_user_id FK
    text text
    date due_date
    text status
    bool automatic
    timestamptz created_at
    timestamptz done_at
  }
  notifications {
    uuid id PK
    uuid gym_id FK
    uuid recipient_user_id FK
    text kind
    uuid client_user_id FK
    uuid activity_id FK
    text text
    timestamptz created_at
    timestamptz read_at
  }
  audit_log {
    int8 id PK
    uuid gym_id FK
    uuid actor_user_id FK
    text action
    text entity
    text entity_id
    jsonb before
    jsonb after
    timestamptz at
  }
  app_users {
    uuid id PK
  }
  calendar_activities {
    uuid id
  }
  gym_clients {
    uuid id
  }
  gyms {
    uuid id
  }
  audit_log }o--o| app_users : "actor_user_id (set null)"
  audit_log }o--|| gyms : "gym_id (cascade)"
  coach_tasks }o--|| app_users : "coach_user_id (cascade)"
  coach_tasks }o--o| gym_clients : "gym_id, client_user_id (cascade)"
  notifications }o--o| calendar_activities : "activity_id (cascade)"
  notifications }o--o| app_users : "client_user_id (cascade)"
  notifications }o--|| gyms : "gym_id (cascade)"
  notifications }o--|| app_users : "recipient_user_id (cascade)"
```

## What happens to our rows when a user is deleted

Every foreign key from a `coach` table to `app.users` either **cascades** (the row belongs to that person and goes with them) or is **set to null** (the person only authored or acted on the row, which outlives them). A test (`api/test/migrations.test.mjs`) fails if any other rule appears.

| Table | Column | When the user is deleted |
|---|---|---|
| `activity_attachments` | `uploaded_by_user_id` | set null |
| `activity_comments` | `author_user_id` | set null |
| `activity_reactions` | `author_user_id` | cascade |
| `alert_snoozes` | `client_user_id` | cascade |
| `alert_snoozes` | `coach_user_id` | cascade |
| `audit_log` | `actor_user_id` | set null |
| `calendar_activities` | `created_by_user_id` | set null |
| `client_links` | `client_user_id` | cascade |
| `client_links` | `coach_user_id` | cascade |
| `client_links` | `ended_by_user_id` | set null |
| `client_plans` | `created_by_user_id` | set null |
| `coach_tasks` | `coach_user_id` | cascade |
| `diet_plans` | `set_by_user_id` | set null |
| `exercises` | `owner_user_id` | set null |
| `gym_clients` | `client_user_id` | cascade |
| `gym_members` | `user_id` | cascade |
| `habit_logs` | `client_user_id` | cascade |
| `invitation_sends` | `sent_by_user_id` | cascade |
| `invitations` | `accepted_user_id` | set null |
| `invitations` | `coach_user_id` | set null |
| `invitations` | `invited_by_user_id` | set null |
| `lifestyle_targets` | `created_by_user_id` | set null |
| `member_profiles` | `user_id` | cascade |
| `notifications` | `client_user_id` | cascade |
| `notifications` | `recipient_user_id` | cascade |
| `programs` | `owner_user_id` | set null |
| `trainings` | `assigned_by_user_id` | set null |
| `workout_templates` | `owner_user_id` | set null |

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
