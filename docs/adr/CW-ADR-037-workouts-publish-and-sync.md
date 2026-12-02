# CW-ADR-037 · Workouts: real exercises only, Publish, and a cheap "has anything changed?" for phones

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-37 in `docs/DECISIONS.md` |
| **Date** | 1 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Requirements and answers given in chat on 1 Dec 2026 are recorded in `docs/specs/D08-programs.md` section 5. |
| **Scope** | Slice P2 of the Programs tab: the workout content shared by programs and the client calendar, the calendar workout API (create, edit, move, copy, delete, rest day, publish), and what the client app may read. The calendar screens stay with the Clients-tab developer. |
| **Risk tier** | High (what a client sees on their phone; data transfer cost) |

## Context

The client app will show the workouts coaches plan. The owner set four needs on 1 Dec 2026:

1. Coaches create, edit, move, copy and delete a client's workouts and rest days.
2. **Only real exercises:** picked from FitSphere's list or the gym's own, never typed freely, so the phone can show the picture, how-to and history.
3. **Publish:** a client sees only what the coach has published. When a coach edits a published workout, the client **keeps the last published version until the coach publishes again** (owner's choice).
4. **"Has anything changed?":** phones must not download the whole plan on every sync. The project once reached 11 GB of data transfer in a month.

How plans reach the phone is not built yet: the client app has no access to schema `coach`, and its API needs a read path (open point in CW-ADR-023 and CW-ADR-028). So this decision also defines what that read path may see.

## Options considered

Where an unpublished edit to a published workout is kept:

| Criterion (weight) | A. Working copy as JSON on the calendar row; normalised tables hold only what the client sees (proposed) | B. Two sets of normalised rows (draft and live) | C. Edits go live on Save |
|---|---|---|---|
| Owner's rule (hold until Publish) | Pass | Pass | **Fail**: excluded |
| Security (20%) | 5 | 4 | n/a |
| Maintainability (20%) | 4 | 2 | n/a |
| Reliability (15%) | 4 | 3 | n/a |
| Performance (15%) | 4 | 3 | n/a |
| Scalability (10%) | 4 | 3 | n/a |
| Cost (10%) | 5 | 4 | n/a |
| Integration (10%) | 5 (client read path never sees drafts) | 3 (every reader must filter) | n/a |
| **Weighted** | **4.4** | **3.1** | excluded |

How phones learn that something changed:

| Criterion (weight) | D. A version number per client, raised by a database trigger (proposed) | E. Phone sends its last sync time; API compares `updated_at` everywhere | F. Push messages |
|---|---|---|---|
| Security (20%) | 5 | 4 | 4 |
| Maintainability (20%) | 5 | 3 | 2 |
| Reliability (15%) | 5 (any writer raises it) | 3 (clock and missed rows) | 3 |
| Performance (15%) | 5 (one tiny row) | 3 (scans plan tables) | 4 |
| Scalability (10%) | 5 | 3 | 4 |
| Cost (10%) | 5 | 4 | 2 (push service) |
| Integration (10%) | 4 (client API reads one view) | 4 | 2 |
| **Weighted** | **4.9** | **3.4** | **3.1** |

Scores are a proposal for the owner to review.

## Decision

1. **One content model** for a workout (name, coach note, warm-up, cool-down, exercises in order with block, superset link, note and sets), used by program workouts and calendar workouts. Letters (A1, A2, B) are always worked out by the API from the order.
2. **Only real exercises.** Each exercise is a FitSphere code that exists, or a custom exercise of the caller's gym. The API takes the exercise's name from the library, never from the browser. There is no free-text exercise.
3. **Movement pattern is free text the coach writes** while building (up to 40 characters). It is kept per gym and exercise (`coach.gym_exercise_patterns`), filled in next time the coach picks that exercise, and used by the picker's Patterns group. One gym never sees another gym's patterns.
4. **Publish, with held changes.** A calendar workout or rest day starts as a **draft** the client cannot see. **Publish** makes it visible. Editing a published item saves to a **working copy** (JSON on the calendar row); the client keeps the published version until the coach presses **Publish** again, or **Discard changes**. The normalised tables (`workout_exercises`, `exercise_sets`) hold only published content for calendar items. Moving a published item to another day, and deleting it, apply at once (with Undo), because a half-moved workout cannot exist. Copies start as drafts.
5. **Deletes are soft** (`deleted_at`), so a phone that syncs later learns the item is gone, and Undo can bring it back.
6. **A plan version per client** (`coach.client_plan_versions`): a database trigger raises it whenever a published calendar item is added, changed, moved, deleted or restored, whoever made the change. The phone asks "is my version still current?" (a tiny answer) and downloads only when it is not, and then only the items changed since its version.
7. **What the client app may read** is a set of read-only views in a new schema `coach_client`: published, not deleted items (plus deleted ones as tombstones with a flag), their exercises and sets, and the plan versions. Drafts and working copies are not in them. Granting them to the client API's database role, and the phone endpoint itself, are the client repo's work.
8. **A workout the client has marked done** can be edited and published again by the coach, with the same working copy and Publish as any other item (owner's answer, 2 Dec 2026; to be confirmed here). It still cannot be moved or deleted (`409 WORKOUT_DONE`). The client's results are in the phone's own tables, so editing the plan never changes what the client logged.

## Why

The owner's rule (hold until Publish) rules out live-on-save. Keeping the working copy beside the published rows means the client read path can never see a draft, whichever API reads it. A per-client version is the cheapest possible check and cannot be skipped by a writer that forgets to update it, because the database does it.

## Rejected

Free-text exercises; edits going live on Save; two sets of normalised rows; time-based sync; push messages for now.

## Consequences

- Migration 0018: `calendar_activities` gains `published_at`, `draft` (JSON), `warmup_text`, `cooldown_text`, `deleted_at`; new tables `coach.client_plan_versions` and `coach.gym_exercise_patterns`; the trigger; schema `coach_client` with its views. Existing calendar items are marked published, so nothing a client can see today disappears.
- The client repo must read plans only through `coach_client` and add the phone's "has anything changed?" endpoint. Until it does, nothing reaches the phone (as today).
- The program builder (P3) writes program workouts directly (programs are not seen by clients); assigning and syncing programs (P4) will create calendar items and follow this Publish rule.
- The calendar screens (Clients-tab developer) call the calendar API and show Draft, Published and "Unpublished changes".

## Related decisions

CW-D-23 (coach API), CW-D-25 (gym scoping), CW-D-28 (own client link, read views), CW-D-29 (who marks done), CW-D-36 (programs).

## Open points

1. The client repo team: who builds the phone's read path and the "has anything changed?" endpoint, and which database role gets the `coach_client` views.
2. ~~Whether a coach may edit a workout the client marked done.~~ The owner said yes on 2 Dec 2026 (edit and publish; move and delete stay blocked). Still to confirm: what the phone shows when a done workout's plan changes under the client's results (client repo).
3. Whether moving a published item should also wait for Publish (here: it applies at once).
