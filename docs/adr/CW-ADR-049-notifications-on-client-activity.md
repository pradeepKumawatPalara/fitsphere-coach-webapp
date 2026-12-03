# CW-ADR-049 · Notifications on client activity (database triggers)

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-49 in `docs/DECISIONS.md` |
| **Date** | 3 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Events and recipients chosen in chat on 3 Dec 2026. |
| **Scope** | Task D07.3: how rows get into `coach.notifications` (the bell). Migration 0028. |
| **Risk tier** | High (a trigger on a table of the client app; client activity is health data) |

## Context

The bell panel, the unread count, `GET /v1/coach/notifications` and "mark all as read" exist (`api/src/routes/summary.ts`, `src/components/notifications-panel.tsx`, table `coach.notifications`, migration 0005), but nothing writes a row. Clients log workouts and meals in the Android app, which writes `app.workouts` and `app.meals` in the shared database. We read those only through the `coach_read` views (CW-ADR-028); the Dashboard's Live feed (`api/src/routes/dashboard-feed.ts`) reads them on request and writes nothing. The web API never sees the moment a client logs something, so the notification must be created inside the database.

A workout counts as finished the way the feed counts it: a published calendar workout whose `status` is `done`.

## Options considered

Security, privacy and legal are pass/fail first; all options pass if the text holds no food, calories or health data.

| Criterion (weight) | A. Triggers (proposed) | B. API polls the read views on a timer | C. Write when the coach opens the page |
|---|---|---|---|
| Security (20%) | 4 (owner-rights function, fixed `search_path`, no health data in the text) | 4 | 4 |
| Maintainability (20%) | 4 (small, additive) | 2 (scheduler, cursors, de-duplication) | 2 (duplicates on every open) |
| Reliability (15%) | 5 (same transaction; errors swallowed so the client's save never fails) | 3 (misses if the job is down) | 2 |
| Performance (15%) | 5 (one small insert) | 2 (re-scans client logs each cycle) | 3 |
| Scalability (10%) | 4 | 2 | 2 |
| Cost (10%) | 5 | 3 (a scheduled Cloud Run job) | 4 |
| Integration (10%) | 3 (a trigger on `app.meals`, a client-app table) | 4 | 4 |
| **Weighted** | **4.3** | **2.8** | **2.8** |

Scores are a proposal for the owner to review.

## Decision

Migration 0028 adds two `after` triggers with owner-rights functions:

1. **`workout_finished`**: `coach.calendar_activities` goes to `status = 'done'` (a workout, published, not deleted, and not already done). Text: "<name> finished <title>", or "a workout" when untitled. Stores `activity_id`.
2. **`meal_logged`**: a new row in `app.meals` (not deleted). One per meal row, not per food, and not for later edits. Text: "<name> logged a <meal type>", or "a meal".

Who receives it: the client's **assigned coach** (the active `coach.client_links` row), for each gym the client is active in. The head coach is not copied unless they are the assigned coach. Nothing is written when the client has no active coach, is archived, or has the service off (training for workouts, nutrition for meals).

The name is the client's profile name, else the first and last name the coach typed, else the email (the order of migration 0027). The text holds no food, calories, weight or other health data.

Both functions swallow every error, so a failed notification can never fail a client's meal log or "done". A bulk writer can switch the triggers off for its own transaction with `set_config('coach.skip_notifications', 'on', true)`; the dummy-data seed does, so fake people never fill a real bell. No API route changes: the existing list, unread count and read-all serve the new rows.

## Why

It is the only option that sees the event when it happens, in the same transaction, with no new scheduler. The pattern is the one of CW-ADR-043 (migration 0022).

## Rejected

- **Polling the read views:** needs a scheduler and de-duplication, and re-reads client logs.
- **Creating rows when the coach opens the page:** not real time, and duplicates.
- **Copying the head coach on everything:** noisy; the head coach already sees the whole gym in the Live feed.
- **A trigger on `app.workouts`:** the phone rewrites that row while the timer runs, so it would fire repeatedly; the calendar status is one clean change.

## Consequences

- The migration runner must own (or be allowed to create triggers on) `app.meals` in the hosted database. If it cannot, the migration fails loudly and the meal trigger moves to the client repo.
- A meal logged by the phone for a day long past still notifies; there is no age limit yet.
- Notification text keeps the name as it was when written; a rename does not change old rows.
- Rows are never deleted by the web app; there is no retention rule yet.
- Anything else that inserts many meals or finishes many workouts at once (an import, a back-fill) must set `coach.skip_notifications`, or it fills the bell.

## Related decisions

CW-D-28 (own client link and read views), CW-D-43 (trigger-based broadcast), CW-D-44 (dashboard feed), CW-D-39 (alert rules).

## Open points

- **Missed workout** does not notify yet: nothing happens at the moment of a miss, so it needs a daily job. The kind stays allowed in the table.
- **Check-in and comment kinds** stay allowed but unused (chat and check-ins are not in the MVP).
- **CQ-35** is not written down in the repo; the owner has not said what it covers. Confirm it does not change the events or recipients above.
- A retention rule for old notifications, and an age limit for old meals.
- Whether the bell should expand an item to the client or calendar day (the row already has `client_user_id` and `activity_id`).
