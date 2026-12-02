# CW-ADR-036 · Programs: Standard and Live, ownership, templates, sync to clients

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-36 in `docs/DECISIONS.md` |
| **Date** | 1 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Answers given in chat on 1 Dec 2026 are recorded in `docs/specs/D08-programs.md` section 1. |
| **Scope** | Tasks D08.3 (Programs page), D08.4 (Program builder), D09.1 (Assign program). |
| **Risk tier** | Medium (programs hold no personal data; assigning writes to client calendars) |

## Context

Boards 04, 04a and 04b show a Programs page with Standard and Live programs, FitSphere templates opened as a copy, a builder by week and day, program settings, an Assign dialog and a "Send my changes to assigned clients" switch. Migration 0004 already has the tables (`programs` with type, level, template flag, settings and version; `program_weeks`; `program_days` by week and day or by date; `trainings`). Who may change a program, what a template is, and what happens to clients' calendars when a program changes were not decided.

## Options considered

How a program edit reaches clients who already have it (the one choice with real alternatives):

| Criterion (weight) | A. Sync future, unedited days (proposed) | B. Copy once at assign |
|---|---|---|
| Security, privacy, legal | Pass | Pass |
| Security (20%) | 4 | 4 |
| Maintainability (20%) | 3 | 5 |
| Reliability (15%) | 3 | 5 |
| Performance (15%) | 3 | 5 |
| Scalability (10%) | 3 | 5 |
| Cost (10%) | 4 | 5 |
| Integration (10%) | 5 (matches boards and coach expectation) | 2 (coach must re-assign to fix a mistake) |
| **Weighted** | **3.5** | **4.6** |

B scores higher on engineering, but the owner chose A on 1 Dec 2026 because the boards show it and coaches expect a fix to a program to reach their clients. The score is a proposal for review, not the deciding factor.

## Decision

1. **Two types, both built.** Standard: weeks and days 1 to 7, each client starts on their own date. Live: calendar dates, everyone does the same day's workout. The type is set at creation and never changes.
2. **Ownership.** A program belongs to the gym and has an owner (its creator). The head coach sees, edits, changes settings of and archives any program in the gym. A coach sees, opens, duplicates and assigns only programs they created or that a current head coach created, and edits only their own (owner's answer, 1 Dec 2026). Other coaches' programs answer `404` to a coach.
3. **No templates and no copying** (owner, 2 Dec 2026; replaces the earlier "FitSphere templates used through Use a copy" and "Duplicate"). Every program belongs to a gym and can be assigned; the head coach or the program's creator edits it at any time. Ready-made programs are loaded straight into a gym (seed files under `api/seed/programs/`), owned by its head coach. Programs with no gym from before are never shown.
4. **Archive, not delete.** Archiving hides a program; restore brings it back. Programs are never deleted while a training points at them.
5. **Sync to clients (Option A).** Editing a program changes assigned clients' calendars on future days that the client has not done and the coach has not edited on that client's calendar, while "Send my changes to assigned clients" is on. Built in D09.1 with a migration that links each calendar workout to its program day and marks it edited.
6. **Shared workout pieces.** The exercise search, workout API and workout editor needed by the builder are built once under Programs and reused by the client calendar (agreed with the Clients-tab developer).

## Why

The boards already show both types and the sync switch; the tables already support them. Ownership by creator with head-coach override matches the roles in CW-D-20. Keeping every program in a gym gives one rule for editing and assigning (owner, 2 Dec 2026).

## Rejected

Copy-once assignment (B); letting the type change after creation; deleting programs; FitSphere templates and copying programs (dropped by the owner on 2 Dec 2026).

## Consequences

- No migration for the Programs page. D09.1 adds columns to `coach.calendar_activities` (program day link, edited flag).
- Sync work grows with the number of assigned clients; it runs in the API in one transaction per program change, and as a background job if a program has many clients (threshold to set in D09.1).
- The client calendar must mark a workout as edited when a coach changes it, so sync leaves it alone.

## Related decisions

CW-D-09 (calendar and drag), CW-D-19 (MVP scope), CW-D-20 (roles, Proposed), CW-D-25 (gym scoping), CW-D-21 (calendar inside each client, Proposed).

## Open points

1. ~~Whether coaches see other coaches' programs~~: answered 1 Dec 2026 (own and head coach's only).
2. What archiving a program with active clients does to their trainings.
3. The background-job threshold for sync and bulk assign.
