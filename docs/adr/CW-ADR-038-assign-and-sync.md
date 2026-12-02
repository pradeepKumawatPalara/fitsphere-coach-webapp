# CW-ADR-038 · Assigning programs and sending program changes to clients

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-38 in `docs/DECISIONS.md` |
| **Date** | 1 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D09.1 (Programs slice P4): assign a program to clients, Clients on this program, and Option A sync. |
| **Risk tier** | High (writes what clients see on their phones) |

## Context

CW-D-36 chose Option A: program edits reach assigned clients' future days that are not done and not changed by hand. CW-D-37 set the rule that clients see only what a coach publishes, and that phones download only when their plan version changes. Board 04a shows a "Send my changes to assigned clients" switch; board 04b shows the Assign dialog with "they'll be replaced". Migration 0004 has `coach.trainings` (one row per client and program, with start date, start day, keep-in-sync and the program version last synced). A calendar item does not yet record which program day it came from, or whether a coach changed it.

## Options considered

When program edits are sent to clients:

| Criterion (weight) | A. On "Publish changes", for every client at once (proposed) | B. On every save in the builder | C. Per client, from each calendar |
|---|---|---|---|
| CW-D-37 (clients see only what is published) | Pass | **Fail**: half-built edits reach phones; excluded | Pass |
| Security (20%) | 4 | n/a | 4 |
| Maintainability (20%) | 4 | n/a | 3 |
| Reliability (15%) | 4 | n/a | 3 |
| Performance (15%) | 4 (one pass per publish) | n/a | 3 |
| Scalability (10%) | 3 | n/a | 3 |
| Cost (10%) | 5 (one version bump per client per publish) | n/a | 4 |
| Integration (10%) | 5 (matches the switch and the Publish rule) | n/a | 2 (coach repeats it per client) |
| **Weighted** | **4.1** | excluded | **3.2** |

Scores are a proposal for the owner to review.

## Decision

1. **Assigning creates a training per client and their calendar items, published.** Assigning is the coach's deliberate act of showing the plan, so no extra Publish step. Standard: Day 1 on the start date, from a chosen start day; Live: every program date from the start date on.
2. **Conflicts:** the coach chooses **Replace** (default, as on the board) or **Keep both**. Replace removes planned, not done items in the program's period (soft delete, so phones learn of it). Done items are never touched.
3. **Every calendar item made from a program records its program day** (`program_day_id`). **A coach change on the client's calendar marks it** (`coach_edited_at`); from then on that item is the client's own.
4. **Program edits are sent by "Publish changes"** (Option A of this record), only when the program's "Send my changes to assigned clients" switch (`programs.sync_to_clients`, on by default) is on. Publishing rewrites future (from today, Asia/Kolkata unless the client's time zone is known), planned, not hand-changed items; adds new program days; removes items whose program day was deleted; moves items whose program day moved. Each client's plan version goes up once.
5. **Remove a client from a program** ends the training, keeps the past, and removes future items not changed by hand.
6. **Archiving a program** keeps its clients' trainings and calendars; Assign and Publish changes stop being offered.
7. **Every program can be assigned** (owner, 2 Dec 2026: there are no templates and no copies).
8. **Program settings reach the client app** through a read-only view `coach_client.plan_trainings`; granting it is the client repo's work (as CW-D-37).
9. **Limits:** 50 clients per assign, 10 assigns a minute per person; audit rows for assign, remove and publish changes, without names.

## Why

It keeps one rule for clients (they see what a coach published), one cheap signal for phones (the plan version), and puts the program in charge of clients' future days without overwriting anything a coach or client did by hand.

## Rejected

Sending on every builder save; per-client sync from each calendar; assigning as drafts; background jobs for now (50 clients a call stays inside one request).

## Consequences

- Migration 0019 (three columns, one view). The calendar API marks hand changes.
- A program with many assigned clients makes Publish changes slower; above 50 clients this moves to a background job (to revisit when a gym has that many on one program).

## Related decisions

CW-D-36 (programs, Option A), CW-D-37 (Publish, plan version), CW-D-25 (gym scoping), CW-D-29 (who marks done).

## Open points

1. "Today" for each client: the client's time zone is not readable by the coach API yet (client profiles are not granted); Asia/Kolkata is used until it is.
2. Whether Remove should also offer "keep future workouts".
