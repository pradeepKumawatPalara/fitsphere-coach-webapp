# CW-ADR-047 · Plans: coach-only priorities for a stretch of days

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-47 in `docs/DECISIONS.md` |
| **Date** | 3 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | D08.1 Plans: the Plans API, the Plans drawer and Add plan form, the orange underline, the "Plan · week N" tag, the "Current plan" band and the coach-only day notes on the client calendar. Table `coach.client_plans` (migration 0005). Boards 02e (Plans) and 02f (Add plan), light and dark. |
| **Risk tier** | Low (coach-written notes, never shown to the client) |

## Context

A coach sets what a client should focus on for a stretch of days: a few priorities ("single-arm push, slow tempo on squats") and, optionally, a note for each weekday that repeats every week of the plan. The coach sees it on the client calendar and the client does not.

`coach.client_plans` already holds this (migration 0005): start and end date, a length in days or weeks, `priorities text[]`, `daily_notes jsonb` keyed `mon` to `sun`, and an exclusion constraint so two plans of one client cannot overlap. Nothing reads or writes it yet, except the dashboard's "Plan ends soon" alert (read only).

Until now the calendar drew the orange underline and the "Plan · week N" tag from the **program** (training) a day belongs to, as a stand-in until plans existed. The boards draw both from plans.

Rules that apply: web app talks only to the API (CW-D-04); every request is scoped by gym and role (CW-D-25); the client app reads coach data only through the functions of CW-D-40, and none of them returns plans.

## Options considered

Security, privacy and legal are pass/fail first. Scores are 1 to 5 (5 = best) and are the architect's proposal for the owner to review.

| Criterion (weight) | A. Plans API over the existing `client_plans` table | B. A new table or a JSON field on the client |
|---|---|---|
| Security / privacy gate | Pass | Pass |
| Security (20%) | 5 | 4 |
| Maintainability (20%) | 5 | 3 |
| Reliability (15%) | 5 (the database refuses overlaps itself) | 3 |
| Performance (15%) | 5 | 4 |
| Scalability (10%) | 4 | 4 |
| Cost (10%) | 5 | 4 |
| Integration (10%) | 5 (the dashboard alert already reads it) | 2 |
| **Weighted score** | **4.9** | **3.3** |

## Proposed decision

1. **Plans API**, all under `/v1/coach/clients/:clientId/plans`: `GET` (the client's plans, with a status and today in the client's time zone), `POST`, `PATCH /:planId` and `DELETE /:planId`. Access is the calendar's: the head coach any client of the gym, a coach their own, anyone else 404; an archived client's plans are read-only (409). Each change writes an audit row.
2. **A plan** is a start date and a length in days or weeks (1 to 365 days); the end date is worked out (`start + days - 1`). Priorities are separate short texts. The daily plan is an optional note for each weekday and repeats every week of the plan.
3. **No overlap.** The database refuses it; the API answers 409 `PLAN_OVERLAP` and the form says "These dates overlap another plan".
4. **Coach-only.** The client app never reads plans: `client_workouts_v1` and `client_plan_version_v1` do not return them and no plan change raises the plan version.
5. **Screens follow board "02a · Client calendar | 2"** (the calendar with plans) and the Add plan form of 02f: "Add plan" under ACTIONS in the sidebar (shown on a client's pages) opens the form over the client's calendar; the week's "Plan · week N" pill opens that plan in the same form, where it can be changed or deleted; the calendar shows the orange line under each day a plan covers, the pill on the week and, next to the date in a day's header, the plan's note for that weekday as a tag (up to two lines; pressing it opens the whole note, marked "Plan · coach only"). **No Plans button and no "Current plan" band on the calendar** (owner, 3 Dec 2026). The drawer follows the address, `?plan=new` or `?plan=<id>`.
6. **The underline and the tag follow plans, not programs.** The program name stays on the week header as before. This replaces the stand-in in `calendar-weeks.ts`.
7. **Status words** on a plan: Current (today is inside it), Upcoming (starts later) and Completed (ended), worked out with the client's own today.

## Why

- The table, its overlap rule and its grants exist, so the API is small and the database enforces the one rule that is easy to get wrong.
- Plans are written for the coach. Keeping them out of the client functions means a plan can never reach a phone by accident.
- The boards were approved; this follows them.

## Rejected

- **A new table or a field on the client:** nothing the existing table does not already give, and the dashboard alert would have to change.
- **Showing plans to the client:** the board says "Clients don't see plans" and the daily plan is for coaches only.
- **Keeping the program-driven underline and tag:** two meanings for one orange line; the boards say the line is a plan.

## Consequences

- New API route file, tests (access, overlap, validation, status) and one new error code (`PLAN_OVERLAP`).
- Web: a plans query and mutations, the Plans drawer and form, and small additions to the calendar toolbar, the week header and the day column.
- The orange line and the "Plan · week N" tag disappear for clients who have a program but no plan.
- No migration: the table already exists.

## Related decisions

CW-D-04, CW-D-21 (calendar placement), CW-D-25, CW-D-37, CW-D-40, CW-D-42 (habits use the same calendar).

## Open points

- **No plan list:** the boards (02a | 2, 02i | 2) show Add plan in the sidebar and the plan pill on a week, but no list of plans (board 02e's list drawer is not built). A plan is opened from the pill of one of its weeks and deleted from its form (my addition: the boards show neither). Confirm this is enough, or add a list.
- **Add plan on every client tab:** the sidebar link always opens the form over the client's calendar (the link goes to the calendar tab), also when pressed on Profile and settings.
- **Plan note tag:** the board gives the whole note as a tooltip; the build opens it by pressing the tag, so keyboard and touch can read it.
- **Owner approval** of this record, including that the line and tag follow plans and not programs.
- **Length limit:** the table allows up to 365 days; the boards say the same ("A plan can run for up to 365 days").
- **Daily plan by weekday vs by date:** the table keeps one note per weekday (repeats weekly), and the board's form has seven weekday boxes. The board's first mock also showed one box per date; the form is what was built.
- **Delete without undo:** deleting a plan removes it for good (it holds only text). A confirm dialog asks first.
- **Plan ends soon alert:** it already reads `coach.client_plans`; nothing about it changes.
