# CW-ADR-038 · Needs-attention alert rules, snooze and the "Showing" switcher

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Build authorised** | 1 Dec 2026: the user relayed that the product owner approved the draft rules of section 1 "as recommended", and asked for every other recommendation in this file to be followed. The approver's name and date are not recorded yet, so the status stays 🟡 Proposed until the owner adds them (same as CW-ADR-029). |
| **Confirmed by the user** | 1 Dec 2026, after the build: C2 (show only "No food logged" when both would fire), C3 ("Program ending soon" after D08.3 and D09.1), D1 (thresholds screen after the MVP), D2 (design v2), D3 (keep "Head coach" for now). Sections 3 to 5 (snooze, switcher, tiles, old needs) were not answered and stay as recommended until confirmed. |
| **Log entry** | CW-D-38 in `docs/DECISIONS.md` |
| **Date** | 1 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D09.2: the alert rules behind the Dashboard's Needs attention (CQ-31 in the daily plan sheet, open question 4 in the requirements), their thresholds and windows, snooze, the row menu, the tiles and the "Showing" coach switcher. Answers part of F-05. |
| **Risk tier** | Medium (alerts are advisory and change no data, but they show health-related facts about people to coaches) |

## Context

Row 38 of the daily plan sheet (D09.2) says "decide first: Dashboard v1 or v2; alert thresholds (CQ-31)". CQ-31 is not written down anywhere in the repo, and the requirements (section 5, open question 4) say the rules are TBC and must not be guessed. What the repo already had:

- `coach.alert_settings` (migration 0002) with ten fixed rule codes, a numeric threshold and an on/off switch per gym, and `coach.alert_snoozes` with one snooze per coach and client, no rule column.
- Design board "01b · Dashboard", panel A ("More filters": seven rules with numbers) and panel B (row menu, snooze choices), and the Main / Main2 boards.
- CW-ADR-029 (compliance formulas), which defines "due", training % and nutrition %, and says the system never marks a workout missed.

A draft built from those was sent to the product owner on 1 Dec 2026 and approved as recommended.

## Decision

### 1. The rules (CQ-31)

| # | Code | Tag text | Fires when | Default number |
|---|---|---|---|---|
| 1 | `missed_workouts_in_row` | Missed N workouts in a row | The latest N past workouts in a row are missed **or unmarked** (CW-ADR-029: the app never marks missed, so an unanswered workout counts) | 2 |
| 2 | `training_due` | Workout not logged | At least N past workouts are unmarked ("due" in CW-ADR-029) | 1 |
| 3 | `no_food_logged` | No food logged N days | N full days in a row, ending yesterday, with no meal logged | 2 |
| 4 | `training_under_50` | Training N% · 7 days | Training % of the last 7 days (the D04.1 7-day window) is below N | 50 |
| 5 | `nutrition_under_50` | Nutrition N% · 7 days | Nutrition % of the last 7 days is below N, **unless "No food logged" fires for the client** (decision C2: the same problem told twice) | 50 |
| 6 | `protein_under_target` | Protein under target N days | On at least N of the 7 full days before today, a meal was logged and protein was under 85 % of that day's target | 5 |
| 7 | `no_weigh_in` | No weigh-in for N days / Never weighed in | At least N days since the last weigh-in; a client who never weighed in, N days after joining | 7 |
| 8 | `plan_ends_soon` | Plan ends in N days | The client plan (D08.1, `coach.client_plans`) covering today ends within N days and no later plan is set | 7 |

**Common rules.** Days are in the client's time zone, else the gym's, else `Asia/Kolkata`. Today never counts against the client. A switched-off coaching service switches off its rules: Training rules 1, 2 and 4; Nutrition rules 3, 5 and 6. Rules 7 and 8 belong to no service. A percentage rule judges a window only when it holds at least 2 workouts or days. Order of urgency: the table order.

**Left out** (codes kept in the database, never produced): `checkin_due` and `checkin_overdue` (check-in forms are not in the MVP), lifestyle target missed (habits, D08.2, not built), unread message (chat not in the MVP). **Program ending soon** (decision C3): not in D09.2; to be added after the Programs tasks D08.3 and D09.1 are built, with the Program owner.

**"Training due".** Here it means a *past* workout the client has not marked (CW-ADR-029). The design's "Training due Sat" (an upcoming workout) is not an alert; the Clients list already shows upcoming workouts as "Due in 2 days".

### 2. Thresholds per gym

The numbers above are defaults in `api/src/compliance/alerts.ts`. A gym's row in `coach.alert_settings` (rule, threshold, enabled) overrides them. **No settings screen in the MVP; plan one for after it** (decision D1). No design exists for it yet. The 7-day window, the 85 % protein line and the 2-item minimum are fixed.

### 3. Snooze

- Hides **all** of one client's alerts, from **the person who snoozed** only (a head coach's snooze does not hide the client from their coach). This is what the table's `unique (coach_user_id, client_user_id)` already allows.
- Ends at 00:00 of the chosen day in the gym's time zone. Choices: Tomorrow, In 3 days, Next Monday, or a date from tomorrow to 30 days ahead.
- Can be ended early ("Show now") and undone from the toast. A new alert does not end a snooze early (the table keeps no rule to compare with).
- Snoozed clients are left out of the list, the counts and the "Need you today" tile, and are listed on their own behind "Show N snoozed clients".
- Each snooze and unsnooze writes an `audit_log` row (`alert.snooze`, `alert.unsnooze`); these are not touchpoints.

### 4. Role and "Showing" switcher

Head coach only. The role is called **"Head coach" for now** (decision D3); CW-D-20, which says "Admin", is a separate decision and is not changed here. It narrows the list, its counts and the tiles to one coach's clients. A coach sees only their own clients; a coach who names another coach gets nobody (the API is the check).

### 5. The screen

- Design: **v2**, board Main2 ("01 · Dashboard · Needs attention as a list... | 2") (decision D2). For D09.2 it is identical to Main (v1) except for the Live feed (D09.3) and a "Client insights" label, which is left out.
- Filters: "All N" plus "More filters" with a checkbox and count per rule (board "01b" A). The design's group chips ("Training due 3", "Nutrition due 2", "Check-in due 2") are left out: a group count would not equal its rows (FUNC-021) without a second count from the API.
- Row icons: Snooze, Open calendar, More. The Message icon is left out (chat is not in the MVP). The row menu: Manage coaching services, Open client profile, Send message (greyed out, "Soon"), Move to another coach (head coach).
- Tiles: "Need you today" counts the clients with alerts (not snoozed); Compliance and Touchpoints follow the "Showing" switcher. The design's 30/60/90-day picker and per-coach percentages on the Clients tile are left out (D04.1 has no 60-day figure).
- The four D04.1 "needs" stay on the Clients list; the Dashboard's "No touchpoint yet this week" card (D09.3) keeps using `no_touchpoint`.

### 6. API

- `GET /v1/coach/dashboard/alerts?q&coaches&alerts&sort=urgent|name|newest&snoozed=true|false&limit&offset` returns `{ total, all, snoozed, counts, clients }`; each client is a Clients-list item plus `alerts` and `snoozedUntil`. Computed on request (as CW-ADR-029 option A), one query per kind of data in chunks of 100 clients. `Cache-Control: private, no-store`.
- `POST /v1/coach/clients/:id/snooze { until: "YYYY-MM-DD" }` and `DELETE /v1/coach/clients/:id/snooze`; a client the caller cannot see gets 404.
- `GET /v1/coach/clients/overview` takes an optional `coaches` list.

## Options considered

| Criterion (weight) | A. Compute on request from the plan and logs (chosen) | B. Store alerts in a table updated by a job |
|---|---|---|
| Security (20 %) | 5: no new copy of personal data | 4: a second store of health-related facts |
| Maintainability (20 %) | 5: one pure module, same pattern as D04.1 | 3: job, table and module |
| Reliability (15 %) | 5: always current | 3: stale until the job runs |
| Performance (15 %) | 3: measures every client in scope per request | 5: one read |
| Scalability (10 %) | 3: fine for a gym of a few hundred clients | 5 |
| Cost (10 %) | 5: nothing new to run | 3: a scheduled job |
| Integration (10 %) | 5: reuses the D04.1 loaders | 4 |
| **Weighted** | **4.6** | **3.8** |

Security, privacy and legal pass for both. Scores are a proposal for the owner to review.

## Why

The rules are the ones the owner approved. Computing on request keeps one source of truth and matches CW-ADR-029. A per-person, whole-client snooze is what the existing table and the design's "Hide Dev's alerts until…" describe.

## Rejected

- Counting only client-marked misses for rule 1: a client who stops opening the app would never be flagged.
- Using "Training due" for upcoming workouts: it conflicts with CW-ADR-029.
- A snooze shared by every coach: one person could hide a client from the coach responsible for them.
- An alert settings screen in D09.2: no design, and not asked for in the MVP.

## Consequences

- A client who logs no food would also score a low nutrition % (CW-ADR-029 counts a day with nothing logged as off target); decision C2 shows only "No food logged" then. If a gym switches "No food logged" off, the percentage tag shows again.
- The seed data (`api/seed/dummy-data.sql`) sets protein targets of 94 to 134 g while its sample meals add up to at most 70 g a day, so "Protein under target" and "Nutrition under 50%" show on most seeded clients. The rules are right; the sample data is not realistic.
- Large gyms: the list measures every client in scope on each request. Review if gyms grow well beyond a few hundred clients (same note as D04.1).

## Related decisions

CW-D-29 (compliance formulas), CW-D-20 (roles, Proposed), CW-D-21 (calendar inside each client), CW-D-25 (tenancy), CW-D-34 (Clients row menu).

## Open points

1. Owner's name and approval date for this file.
2. Not yet answered, built as recommended: snooze covers all alerts (A1), is personal (A2), ends at 00:00 gym time (A3), up to 30 days (A4), Undo and "Show now" (A5), not woken by a new alert (A6); switcher for the head coach only (B1); tiles follow it (B2); no period picker (B3) or per-coach figures (B4); the D04.1 needs replaced on the Dashboard (C1).
3. Follow-up tasks to plan: "Program ending soon" after D08.3 and D09.1 (C3); a thresholds settings screen after the MVP (D1).
