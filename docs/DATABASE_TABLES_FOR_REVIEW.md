# Database tables for the coach web app: for review with developer 2

**Status:** 🟡 Proposal, nothing here is accepted. Version 4: matches the migrations in `api/migrations`, which are **applied to the shared Supabase project** (Nov 2026: 35 tables in schema `coach`, 11 views in `coach_read`, role `coach_api` without login). The design decisions are still proposals and can change by new migrations.
**Date:** Nov 2026
**Based on:** the client app repo (`Desktop/fitsphere-health`, `main`): `docs/contracts/data-model.md`, the permission matrix, `requirements.md`, decision D-90, migrations `0001` to `0037`; and the design canvas "FitSphere Coach — Web". It is the migration files, not the live database.
**Decision record:** `CW-ADR-028` (proposed), `CW-ADR-025`, `CW-ADR-027`.

## 1. Rules we follow (from the client repo)
1. **D-90:** shared tables stay in `app` and change only through the client repo's migrations, at our request. Our tables are in schema `coach`. A `coach` table pointing at `app.users` is deleted with the user.
2. **Access to another person's data comes only from an accepted link.** Our `coach.client_links` row is created only when the client accepts, so it is the consent record.
3. **Plans and targets** show on the phone as "Set by <name>", so the coach is an `app.users` row.
4. **Profile data is private** until the client repo decides what a coach may see (open question Q-059).

## 2. What we use from the client app's `app` schema

| `app` table | Use | How |
|---|---|---|
| `users` | **Yes, for everyone** | Clients and coaches are rows here. We reference it; we never write it |
| `user_roles`, `links`, `head_coach_permission_answers` | **No** | Roles live in `coach.gym_members`, links in `coach.client_links` (CW-ADR-028) |
| `workouts`, `meals`, `weigh_ins`, `measurements`, `step_counts`, `sleep_logs`, `water_logs` | Yes | Read-only, through `coach_read` views. `water_logs` (daily ml) is new in the live database (client migration 0040), so the water habit needs no table of ours |
| `targets` | Yes | Read through a view. **Writing coach-set targets needs an agreed path** (open) |
| `exercises`, `exercise_details` | Yes | Read-only, through `coach_read.exercise_library` |
| `profiles` | Later | View `coach_read.client_profiles` exists but is **not granted** until Q-059 is decided |
| `media`, `settings`, `ai_consents`, `ai_readings`, `my_foods`, `saved_meals`, `foods` and the other food tables | No | Not needed |

### Missing in `app` (to ask the client repo for)
- **`app.workouts.plan_activity_id`** (nullable): which coach plan item the client logged the workout from. This is the only new column.
- Check that `app.targets` has a **sleep** kind. The extra habits (water ...) do not fit its fixed kinds, so they go in `coach.lifestyle_targets`.
- A **movement pattern** for FitSphere's exercises is kept in our own `coach.exercise_patterns`, so `app.exercises` stays unchanged.

## 3. Tables we created in schema `coach`

Every table has `gym_id`, row level security for the role `coach_api`, and an index on `gym_id` (CW-ADR-025). Built-in rows (FitSphere ready-made programs and workouts, shared reference values) have `gym_id` null.

| Group | Table | Main columns (from the design) |
|---|---|---|
| Gym | `gyms` | name, timezone |
| | `gym_settings` | touchpoint_weekly_goal, week_reset_day |
| | `gym_members` | user_id, role (`head_coach`, `coach`), status (invited, active, deactivated). One head coach per gym |
| | `invitations` | kind (client or coach), email, invited_name, role, coach, services, tags, token_hash, status, expires_at, resend_count, accepted_at, cancelled_at |
| | `client_links` | coach, client, status, started_at (acceptance), ended_at, end_reason, ended_by. One active coach per client per gym |
| | `alert_settings`, `alert_snoozes` | rule, threshold, enabled; coach, client, snoozed_until |
| | `ref_values` | category (client_goal, movement_pattern, habit_unit, workout_label), code, label |
| Clients | `gym_clients` | status, started_at, archived_at, goal, referred_by, time_zone, and the five switches: training, nutrition, check-ins, touchpoints, client freedom (autonomy) |
| | `client_tags`, `client_tag_links` | name per gym; client ↔ tag |
| Library | `exercises` | custom exercises: name, equipment, movement_pattern, video_url |
| | `exercise_patterns`, `exercise_synonyms` | pattern per FitSphere exercise; terms for close-match search |
| Workouts | `workout_templates` | name, label, coach_note, warmup_text, cooldown_text |
| | `workout_exercises` | belongs to a template **or** to one calendar workout; position, label (A1, B1), block, exercise, superset_group, note, demo video |
| | `exercise_sets` | reps, weight, tempo, rpe, rest, duration, distance, per_side, note |
| Programs | `programs` | type (standard or live), level, is_template, comment/message/upload switches, show_past_days, show_upcoming_days, version |
| | `program_weeks`, `program_days` | week names (Build, Deload ...); standard = week + day, live = calendar date |
| | `trainings` | a program given to one client: batch id, start_date, start_from_day, keep_in_sync, status |
| Calendar | `calendar_activities` | client, day, type, position, title, status, moved_from_day, coach_note, training |
| | `activity_comments` | author, body, visibility (client or private note) |
| | `activity_reactions` | thumbs up, thumbs down, strong, fire, love, celebrate (on a workout or one exercise) |
| | `activity_attachments` | kind (image, video, voice note, file), storage key, content type, size |
| Plans | `client_plans` | start, end, length, priorities, daily notes. No overlap per client, at most 365 days |
| | `diet_plans`, `diet_plan_meals`, `diet_plan_options`, `diet_plan_option_items` | slots, 1–3 options, ingredients with unit, protein source (the client app's REQ-PLAN-008) |
| Habits | `lifestyle_targets`, `habit_logs` | name, target, unit, tolerance, reminder, repeat; daily value |
| Operations | `coach_tasks`, `notifications`, `audit_log` | to-dos; the web bell; append-only record of admin actions |

**Views for reading `app` data (schema `coach_read`):** `workouts`, `meals`, `weigh_ins`, `measurements`, `step_counts`, `sleep_logs`, `water_logs`, `targets`, `exercise_library`, `gym_client_ids`, and `client_profiles` (not granted yet). They show only the clients of the gym set for the request.

**Not stored (computed):** streaks, compliance, the last-4-weeks strip, touchpoints, needs-attention tags, the live feed, exercise history search, the CSV export.

**Applied:** all 8 migrations are in Supabase. The role `coach_api` has no login yet; the operator sets its password outside the repository.

## 4. Where client details live

| Detail | Table |
|---|---|
| Email, client ID | `app.users` |
| Name, birth date, sex, height, phone, address, photo | `app.profiles` (view not granted yet) |
| Weight | latest `app.weigh_ins` |
| Coach and start date | `coach.client_links` |
| Status, archive date, goal, referred by, time zone, coaching switches | `coach.gym_clients` |
| Tags | `coach.client_tags`, `coach.client_tag_links` |
| Workouts done, meals logged, streak | counted from the logs |
| Last check-in | not in the MVP |

The client owns their profile (private); the gym owns the coaching details. That is why they are in different tables.

## 5. Design features outside the MVP in `CLAUDE.md`
No tables were built for these. Confirm with the owner first: messages (`conversations`, `messages`), weekly check-ins and intake forms, client tabs (Goals, Training days, Equipment, Files), a reusable warm-up and cool-down library, billing per client. The diet plan tables above follow the client app's requirement, but the design has no builder screen yet.

## 6. Problems to discuss with developer 2
1. **Head coach access.** The design lets the head coach see every client. The client app allows it only after the trainee agrees. Pick one, with the owner.
2. **How a plan reaches the phone.** Plans stay in `coach` tables. The client API needs a read path to show them, and the phone saves `plan_activity_id` on a logged workout (the one new column). Writing planned rows into `app.workouts` would clash with the phone's sync and with D-90.
3. **How coach-set targets are written.** `app.targets` is the one table a coach should write. It needs an agreed path, since we do not write `app` (D-90).
4. **How the coach API reaches `app` in production.** D-90 leaves it open and the client repo says its API is the only path. Our views assume the coach API connects as the restricted role on the same database; that needs a replacing ADR on their side.
5. **Invitations.** The client repo plans its own `invitations` table (7-day expiry, only the invited email can accept, 20 a day). We built our own for now. Agree which one wins, so there is one.
6. **Media.** `CLAUDE.md` says videos are external links, but the design records videos and voice notes. The client app's limit is 1 MB per file. We store a key, type and size in `activity_attachments`; limits need agreeing.
7. **Profile visibility (Q-059)** for the client list and CSV.
8. **Audit.** Which log records a coach reading a client's data: ours or the client repo's.
9. **The live database is ahead of the client repo copy we read.** It has client migrations up to `0040` (`water_logs`, `reference_lists`, media sizes), and `app.sleep_logs` has no `source` column although `weigh_ins` and `step_counts` do. Ask the client repo for a current schema export, and have them tell us when a migration changes a table our views read.

## 7. Next
Review the tables, then record the outcome of section 6 as new 🟡 Proposed ADRs. Changes go in new migration files, never edits to applied ones. Nothing is marked Accepted until the business owner approves.
