# CW-ADR-051 · Reading a client's coach-workout progress from the client app's table

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-51 in `docs/DECISIONS.md` |
| **Date** | 3 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. The user reported on 3 Dec 2026 that the owner approves coaches reading this record; the owner's name and date are not recorded yet. |
| **Scope** | How a coach sees what a client did with a coach workout on the phone: the calendar's Done status and the results drawer data (D07.1). Migration 0029, `api/src/workouts/progress.ts`. Also keeps a workout's exercise ids stable across edits (`writeExercises`). |
| **Risk tier** | High (the client's training log and comments are health data) |

## Context

A coach's workout was only marked on the phone and never reached the server, so the web showed Planned, then Due. The client team (their D-177, migration 0044, live on `fitsphere-dev` and the beta API from 3 Dec 2026) now saves each Save and timer step to `app.coach_workout_progress`, one row per `(user_id, day, workout_id)`. `workout_id` is our `calendar_activities.id` as text; `logs` is keyed by our `workout_exercises.id` as text and holds `{ mark: complete | skipped | null, comment, files }`. Rows are never deleted. The table has row level security with no policies.

An earlier idea, copying completions into `app.workouts` with a `plan_activity_id`, was dropped by agreement with the client team: it needed a contract change on their side and would show every coach workout twice on the phone.

## Options considered

Security, privacy and legal are pass/fail first. Scores are a proposal for the owner to review.

| Criterion (weight) | A. Read their new table through a `coach_read` view (proposed) | B. They copy completions into `app.workouts` (`plan_activity_id`) | C. Match `app.workouts` by day only |
|---|---|---|---|
| Security (20%) | 4 (owner-rights view, gym filter, `coach_api` only) | 4 | 4 |
| Maintainability (20%) | 4 (one view; their table is the contract) | 2 (strict shared schema, duplicates on the phone) | 2 (guesses with several workouts a day) |
| Reliability (15%) | 4 (exact match on id and day) | 4 | 2 |
| Performance (15%) | 4 | 4 | 4 |
| Scalability (10%) | 4 | 4 | 4 |
| Cost (10%) | 5 (nothing to build on their side) | 2 (their migration, sync and release) | 5 |
| Integration (10%) | 4 | 3 | 2 |
| **Weighted** | **4.1** | **3.2** | **3.0** |

## Decision

1. Migration 0029 adds the read-only view `coach_read.coach_workout_progress` over `app.coach_workout_progress`, the same way as `coach_read.workouts` (CW-ADR-028): owner-rights, only the gym of the request (`coach_read.gym_client_ids`), `select` for `coach_api` only. The API narrows to the coach's own clients as for the other views. Nothing is written.
2. **Done** follows the client app's own rule (their D-176): the timer has finished or every exercise is marked; at least one exercise is Complete; no timer is running or paused. All-skipped is not done; a rest day is never done. A published workout that is done shows `status: done` on the calendar (`view()` in `calendar.ts`); the stored column is unchanged.
3. `GET .../calendar/:id/results` also returns `progress` (done, saved time, counted seconds, each exercise's mark and comment). Matched on the workout's id and day: a workout moved to another day shows unmarked.
4. `writeExercises` keeps an exercise's id when the coach edits and republishes (matched by library code or own-exercise id, the n-th to the n-th), because the phone's marks and the coach's reactions hang on `workout_exercises.id`. Removed exercises are deleted; new ones get new ids.
5. **Photos (the user chose option 2 on 3 Dec 2026, against the recommendation to wait for the client team).** Migration 0030 adds `coach_read.coach_workout_photos` (the client's coach-workout photos that are not deleted and whose files are still stored; ids only). `GET /v1/coach/clients/:clientId/calendar/:id/photos/:mediaId` signs a 5-minute link, with our own storage settings, to the client app's file `meals/<client user id>/<media id>.jpg` (and `-thumb.jpg`), only when the caller may reach the client, the item is that client's live workout, the phone's progress for that item names the photo id, and the photo is still there; every other case is the same 404. The results carry photo ids, never links; the drawer shows thumbnails that open the full photo.

## Why

The data already exists on the server, keyed by our own ids; reading it is the smallest change, and it adds no second copy on the phone.

## Rejected

- **Copying completions into `app.workouts`:** a contract and release on the client side, and double counting on the phone.
- **Matching by day only:** wrong when a day has several workouts.
- **A policy on `app.coach_workout_progress`:** would change the client app's tables for a read.

## Consequences

- The migration must run as the role that owns `app.coach_workout_progress`, and only where client migration 0044 exists; otherwise it fails loudly.
- A calendar request reads the view once per published workout, like the exercises already do (one extra indexed query each).
- The calendar's edit lock follows the displayed status in the web app; the server still checks only the stored status (CW-ADR-037 point 8). To enforce it, `notDone` in `calendar.ts` must read the progress too.
- Dashboard numbers (compliance, streak, Needs attention, the `workout_finished` notification of CW-ADR-049) still read the stored status and do not count phone completions yet; they follow CW-ADR-029, which is still 🟡 Proposed.
- Data arrives when the phone syncs, normally right after a Save; older test builds sync on the next open.
- Until the id-keeping fix is deployed, republishing an edited workout orphans the client's marks.
- **Photos use the client app's file layout and need our `STORAGE_*` settings to point at their bucket.** If their key layout or bucket changes (their ADR-0015 moves photos to R2), the links break without a compile error; `clientPhotoKeys` in `api/src/storage.ts` is the one place to change. Nothing has been checked against the real bucket: an earlier read-only check was refused by the permission system, so whether our keys can read their files is unverified.
- **Coaches can now see clients' photos without the client team's own decision** (they said their owner must decide). The owner's name and approval date for this are not recorded; do not enable it for real users until they are (Legal review Q-049 in the client repo).
- The photo ids come from `files: [{ id, kind: 'photo' }]` (their reply) and a `photos` list (their plan, `docs/plans/coach-progress-server.md`); both are read until they confirm which one the table holds.

## Related decisions

CW-D-28 (read views), CW-D-29 / CW-ADR-029 (formulas, who sets the status), CW-D-37 (workouts and publish), CW-D-49 (notifications).

## Open points

- The owner's name and approval date for coaches reading this record.
- **Photos: option 2 was chosen (decision 5).** The client team's own plan (D-177, `docs/plans/coach-progress-server.md` line 94) says links "would still come from this API after a link check", and their media route (`GET /v1/users/{userId}/media/{mediaId}`) is for the client only (`authorizePhoto`, `apps/api/src/access.ts`); a coach with an active link is post-MVP (D-20, B-19, B-20). Still to do: tell the client team we sign links ourselves; get the owner's name and date for coaches seeing these photos; check our keys can read their bucket; confirm `files` vs `photos`; a test account with a photo.
- Whether the stored `calendar_activities.status` should be written from progress, so the dashboard and notifications agree.
- The client team's Q-CT1 is answered by decision 4.
