# Database tables for the coach web app: draft for review with developer 2

**Status:** 🟡 Draft proposal, nothing here is decided. It is not an ADR yet.
**Date:** Nov 2026 (revised after reading the design)
**Based on:**
- The Android repo's migrations `0001` to `0037` (copy at `Desktop/fitsphere-health`, branch `main`). This is the migration files, not the live Supabase database, so check the live schema before building.
- The design canvas "FitSphere Coach — Web" (all light screens: dashboard, clients, client calendar, workout drawer, exercise history, plans, coaches, programs and their pop-ups; the dark screens repeat them).

Related: `CW-ADR-025`, `CW-ADR-026`, `CW-ADR-027` (all proposed).

## What changed since the first draft
- Columns now come from the design, not only from the docs.
- `coaching_services` is replaced by yes/no columns on `gym_clients`.
- `program_assignments` is replaced by a batch id on `trainings`.
- New tables: `client_invites`, `client_tags`, `client_plans`, `coach_tasks`, `alert_settings`, `alert_snoozes`, `habit_logs`, `exercise_synonyms`, `program_weeks`, `coach_invites`, `activity_attachments`. Warm-up and cool-down are text columns on the workout for now.
- Section 5 lists design features that are **outside the MVP** in `CLAUDE.md`, and section 6 adds new problems for developer 2.

## 1. Decisions already made by the product owner

| Table | Decision |
|---|---|
| `app.users` | Not used for coaches and admins. Clients stay in it (problem 1). |
| `app.user_roles` | Not used. |
| `app.links` | To check (problem 1). |
| `app.head_coach_permission_answers` | To check. Probably not needed. |
| `app.profiles` | Not used, but may be checked. The design needs its fields for the client list and CSV (section 2.2). |
| Logged data (`workouts`, `meals`, `weigh_ins`, ...) | Needed. |
| `app.targets` | Used if the client can enter their own data. |
| `app.exercises` and `app.exercise_details` | Used for the exercise library. |
| `app.media` | To be decided. |

## 2. Existing `app` tables we use, and the columns they are missing

Every missing column here needs a migration in the **Android repo** (those tables belong to that team), or the data moves into one of our own `coach` tables.

### 2.1 Logged data (clients' own entries)

| Table | Has | Missing for the coach app (from the design) |
|---|---|---|
| `workouts` | `user_id`, `id`, `day`, `exercises` (JSON), timer fields (the design shows "Done · 48 min"), `recorded_at`, `deleted_at`, `change_seq` | `source` (client or coach), `assigned_by_user_id`, `status` (planned, due, done, missed), `name` (e.g. "Upper A") and a type label (Upper, Lower, Engine, Rest), `moved_from_day`, a link to the coach plan. Check what the JSON holds per set (tempo, RPE, rest, drop sets, per-set client comment). |
| `meals` | `day`, `meal_type`, `items` (JSON), macros, `deleted_at` | `source`, `assigned_by_user_id`, and a link to a diet plan meal, if coaches plan meals ("logged lunch from her diet plan"). |
| `weigh_ins`, `measurements`, `step_counts`, `sleep_logs` | one row per user and day | Nothing. |
| *(new)* `habit_logs` | does not exist | Whole table (see 3.5). |

### 2.2 `profiles` (needed for the client list and CSV export)

- **Has:** name, birth date, sex, height, phone, address lines, city, state, PIN code, photo.
- **Still missing for the 22 CSV columns:** email (in `users`), time zone, goal, referred by. These go in `gym_clients` (3.2).

### 2.3 `targets`

- **Has:** `kind` (calories, protein, steps, weekly workouts, body weight, plus nutrient kinds from `0024`), `value`, `set_by_user_id`, `set_at`, `day` (history).
- The design keeps calories, protein, steps and sleep here "so the app has one source for each". Check whether a **sleep** kind exists.
- **Missing:** nothing for those kinds. The extra habits (water, mobility, no screens at night) do not fit, because `kind` is locked by a check. They go in `lifestyle_targets` (3.5).

### 2.4 Exercises (`exercises` and `exercise_details`)

- **Has:** code, name, equipment group, log type, aliases, MET value, category, sub group, primary muscle, muscles worked, equipment, tags, how-to, watch-for, `video_url`.
- **Missing:**
  - `movement_pattern` (squat, hinge, push, pull ...). The picker shows "Patterns: Squat 212, Split squat 34".
  - Owner and gym for custom exercises. The design labels each result "FitSphere" or the gym's name, so there must be a source.
  - A thumbnail (derive from the video link) and a demo-video preview.

### 2.5 `media`

- **Has:** `user_id`, `id`, `meal_id`, `kind` (`meal` or `profile`), `created_at`, `deleted_at`, `files_removed_at`.
- **Missing:** a `kind` for calendar attachments, a link to the activity or comment, `uploaded_by_user_id`, content type, size. The design also has **video recording and voice notes** (see problem 6).

### 2.6 `links` (coach ↔ client)

- **Has:** `kind`, coach and client ids, `status`, `started_at`, `ended_at`, `end_reason`. One active coach per client is enforced.
- **Missing if used:** `gym_id`, `created_by_user_id`, `ended_by_user_id`, and new `end_reason` values (`reassigned`, `coach_deactivated`, `handed_over`, `archived`).

## 3. New tables in our `coach` schema (proposal)

Every table has `gym_id`, row-level security and an index on `gym_id` (`CW-ADR-025`).

### 3.1 Gym and people

| Table | Columns |
|---|---|
| `gyms` | id, name (e.g. "Iron Gym"), timezone (default `Asia/Kolkata`), created_at |
| `gym_members` | gym_id, auth user id, first_name, last_name, email, role (`head_coach` or `coach`, see problem 5), status (`invited`, `active`, `deactivated`), invited_at, deactivated_at |
| `coach_invites` | gym_id, email, role, invited_by, token_hash, expires_at, sent_at, accepted_at, cancelled_at |
| `alert_settings` | gym_id, rule (e.g. `missed_workouts_in_row`), threshold, enabled. Rules in the design: missed 2+ workouts, no food 2+ days, training under 50%, nutrition under 50%, protein under target 5+ days, no weigh-in 7+ days, plan ends within 7 days |
| `alert_snoozes` | gym_id, coach, client, snoozed_until |
| `exercise_synonyms` | gym_id (nullable), term, matches (for close-match search, `CW-ADR-026`) |

### 3.2 Clients

| Table | Columns |
|---|---|
| `client_invites` | gym_id, email, first_name, last_name, coach, services (training, nutrition, check-ins, touchpoints, autonomy), token_hash, status, sent_at, resend_count, accepted_at, cancelled_at. The design says "she gets an email to join in the FitSphere app", and the client's `app.users` row is created only when they sign up. So the client cannot be in `gym_clients` until they accept. |
| `gym_clients` | gym_id, client user id, status (`active`, `archived`), started_at, archived_at, goal (e.g. "Fat loss"), referred_by, time_zone, **training_enabled, nutrition_enabled, checkins_enabled, touchpoints_enabled, autonomy_enabled** (the five switches in "Manage coaching services") |
| `client_tags` | gym_id, name (unique per gym) |
| `client_tag_links` | client, tag |
| `client_assignments` | gym_id, coach, client, status, started_at, ended_at, end_reason, changed_by (only if problem 1 option B). Hand-over, deactivation and "move to another coach" end the old row and start a new one |

### 3.3 Exercises, workouts and programs

| Table | Columns |
|---|---|
| `exercises` (custom) | gym_id, owner coach, name, movement_pattern, equipment, video_url |
| `workout_templates` | gym_id, owner coach, name, type label, coach_note, warmup_text, cooldown_text |
| `workout_exercises` | workout_id, position, label (A1, B1), block (`main` or `conditioning`), exercise code or custom id, superset_group, coach_note, demo_video_url |
| `exercise_sets` | workout_exercise_id, position, reps, weight, weight_unit, tempo (e.g. 20X1), rpe, rest_seconds, duration_seconds, distance, per_side (yes/no), note (e.g. "then drop to 10 kg for 15") |
| `programs` | gym_id (null for FitSphere ready-made), owner coach, name, description, type (`standard` or `live`), level (beginner, intermediate, advanced, all), is_template, settings: clients_can_comment, clients_can_message_coach, clients_can_upload_videos, show_past (all or limited), show_upcoming (this week only or all), version |
| `program_weeks` | program_id, week_no, name (Build, Push, Deload, Test) |
| `program_days` | program_id, week_no, day_no (standard) or calendar date (live), workout_id or rest note ("Walk 8,000 steps") |
| `trainings` | gym_id, client, program_id, **assignment_batch_id** (bulk assign), start_date, start_from_day, keep_in_sync, status (active, completed, removed), removed_at, program_version_synced. Removing a client keeps past workouts and deletes the future ones |

### 3.4 Calendar

| Table | Columns |
|---|---|
| `calendar_activities` | gym_id, client, day, type (workout, meal, rest, lifestyle), position, title, status, moved_from_day, coach_note (the "note for Aisha"), training_id, workout_template_id, logged workout id (link to `app.workouts`) |
| `activity_comments` | activity_id, author, body, **visibility** (`client` or `private` note), created_at |
| `activity_reactions` | target (activity or exercise result), author, reaction (thumbs up, thumbs down, strong, fire, love, celebrate) |
| `activity_attachments` | comment or activity id, media id, kind (image, video, voice note, file) |
| `client_plans` | gym_id, client, start_date, end_date, length_value, length_unit (days or weeks), priorities (list of tags), daily_notes (Mon to Sun text, repeats weekly), coach-only. No overlap between a client's plans, maximum 365 days |

### 3.5 Habits and lifestyle

| Table | Columns |
|---|---|
| `lifestyle_targets` | gym_id, client, name (Water), icon, note, target_value, unit (litres), tolerance (± 0.5), start_date, reminder_time, repeat_rule (none, daily for N weeks, every other day, weekly, weekdays), end_date |
| `habit_logs` | client, target id, day, value, source (client or coach) |

### 3.6 Dashboard, notifications and audit

| Table | Columns |
|---|---|
| `coach_tasks` | gym_id, coach, client (optional), text, due_date, status (to do or done), automatic (e.g. "invite not accepted"), created_at, done_at |
| `notifications` | gym_id, recipient member, kind (workout finished, meal logged, check-in sent, comment reply, missed workout), client, activity, text, created_at, read_at |
| `audit_log` | gym_id, actor, action, entity, before, after, at. Covers add coach, hand-over, deactivate, move client, bulk assign, export |

### 3.7 Not stored (computed from the logs)
- Streak and best streak, training and nutrition compliance (30, 60, 90 days), the "last 4 weeks" strip.
- Touchpoints this week (a message, comment, reaction or check-in review counts; the design's goal is 1 per client a week).
- Needs-attention tags (rules in `alert_settings`).
- Live feed, exercise history search and metrics (best set, estimated 1-rep max, sessions, top weight).
- CSV export (a query). Add `export_jobs` only if "export all" is too slow for one request.

## 4. What the design needs from existing tables, in short
Name, birth date, sex, height, phone, address, photo and weight come from `profiles` and `weigh_ins`. Email comes from `users` (problem 3). Workouts done, meals logged and last check-in come from the logs.

## 5. Design features outside the MVP in `CLAUDE.md`
The design shows these, but `CLAUDE.md` says "not in the MVP": chat, check-in forms, invite links, challenges. Confirm with the owner before building any table below.

| Feature in the design | Tables it would need |
|---|---|
| Messages ("Message" buttons, Messages menu) | `conversations`, `messages` |
| Weekly check-ins and intake forms (tags "check-in due", "Check-in and intake forms" in the Library) | `checkin_forms`, `checkin_questions`, `checkins`, `checkin_answers` |
| Touchpoint goal settings | `gym_settings` (weekly goal, reset day) |
| Diet plans ("Diet plan till 6 Dec", "publish the next one") | `diet_plans`, `diet_plan_meals` |
| Client tabs: Goals, Training days, Equipment, Files | `client_goals`, `client_training_days`, `client_equipment`, `client_files` |
| Reusable warm-up, cool-down and conditioning library | `routine_templates` (kind, name, text) |
| Per-client billing ("you pay per client") | billing tables (not designed) |
| Email invite for clients | `client_invites` (3.2). `CLAUDE.md` lists "invite links" as not in the MVP, but the design uses an email invite. |

## 6. Problems to discuss with developer 2

### Problem 1: who can be a coach in a link
- **Cause:** every log table and `links` points to `app.users.id`, and the database rejects ids that are not in `users`. Clients must stay in `users`. Coaches and admins (kept in `gym_members`) cannot be in `links`.
- **Option A:** coaches also get a row in `app.users`; we reuse `links`.
- **Option B:** we use our own `coach.client_assignments`. The client side still points to `users`.
- **Proposed:** option B. It leaves the Android team's tables alone and fits the decision not to use `users`.

### Problem 2: how the plan reaches the client app
- **Cause:** the phone reads the `app` tables. `CW-ADR-025` says the coach API never writes to `app`. Plans stored only in `coach` tables would never show on the phone.
- **Option A:** the coach API writes planned rows into `app.workouts` (and `app.meals`). The phone needs no change. This breaks the "never write to `app`" rule and needs the columns in 2.1.
- **Option B:** the Android API reads our plan tables and sends them to the phone. More Android code per plan type.
- **Option C:** a small agreed hand-off (a view or function) that shows the plan to the Android API. Most setup, but neither side edits the other's tables.
- **Proposed:** option A for the first version, if the Android repo's owner agrees. Option C if clean boundaries matter more than speed.

### Problem 3: client email
The CSV and "Add client" use the client's email, which lives in `app.users`. If `users` is not read, where does the email come from (the invite row, or Supabase Auth)?

### Problem 4: invites come before the client exists
The design invites clients by email and creates nothing until they accept. A client has no `app.users` row until they sign up and confirm their age. So invites need their own table (`client_invites`), and the link to the coach is made when they accept. Who creates it, and does the Android sign-up flow accept an invite token?

### Problem 5: "Head coach" or "Admin"
The design says **head coach** (one per gym, hand-over needs the old head coach's password). `CW-ADR-020` and `CLAUDE.md` say **admin** and coach. `app.user_roles` already has `head_coach`. Pick one name and confirm there is only one per gym.

### Problem 6: media in the design vs the rules
`CLAUDE.md` says images go to upload endpoints and exercise videos are external links. The design lets coaches and clients **record videos and voice notes** and attach files to comments. That needs bigger limits than the 1 MB per file in the client app (`CW-ADR-027`), plus a new media `kind` for each.

### Problem 7: where client-logged data for the design lives
Per-set client comments ("Last set was a grind"), form-check videos and the "client freedom" switch (autonomy) need the client app to read and write them. Check whether the Android app already stores these.

### Further questions
1. Which team adds the missing columns in section 2, and when?
2. Should the coach API's database role get read access to `app` tables? Today it cannot (row-level security is on with no policies).
3. Is there a sleep target kind in `app.targets`?
4. Where do habit logs (water and similar) live: `app` or `coach`?
5. How does the existing sync (`change_seq`) pick up rows the coach API writes?
6. Is the data in the live database the same as these migration files?

## 7. After the discussion
Record the outcome as new 🟡 Proposed ADRs: one to supersede part of `CW-ADR-025` with the final table list and exact Android-repo migrations, and one for roles if the head coach name is chosen. Do not mark anything Accepted until the business owner approves.
