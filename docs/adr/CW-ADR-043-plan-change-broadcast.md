# CW-ADR-043 · Tell the client app at once when its plan changes (Realtime Broadcast)

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-43 in `docs/DECISIONS.md` |
| **Date** | 2 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Option A chosen in chat on 2 Dec 2026. |
| **Scope** | How the phone learns that a coach added, changed, moved or deleted a published workout, while the app is open. Migration 0022. |
| **Risk tier** | High (reaches the client's phone; data transfer cost) |

## Context

A coach publishes a workout and the client's Training tab shows it only after a refresh, because the phone checks the plan version (CW-ADR-040) only when it starts or refreshes. The owner wants it to appear straight away. The project once reached 11 GB of data transfer in a month, so the signal must be tiny.

## Options considered

| Criterion (weight) | A. Realtime Broadcast on the plan version (proposed) | B. Push notification (FCM) | C. Both |
|---|---|---|---|
| Security (20%) | 4 (private channel, own channel only) | 4 | 4 |
| Maintainability (20%) | 5 | 3 | 2 |
| Reliability (15%) | 4 (open app only; catches up on next check) | 4 | 5 |
| Performance (15%) | 5 | 4 | 4 |
| Scalability (10%) | 4 | 4 | 4 |
| Cost (10%) | 5 | 3 | 3 |
| Integration (10%) | 4 (Supabase already used) | 2 (new webhook, tokens) | 2 |
| **Weighted** | **4.5** | **3.4** | **3.2** |

Scores are a proposal for the owner to review.

## Decision

1. When a client's `coach.client_plan_versions` row is created or its version raised, a trigger (`coach.announce_plan_version`) sends **one** Realtime Broadcast message: private channel `plan:<client user id>`, event `plan_changed`, payload `{"version":"<text>"}`. Nothing else is in it: no titles, exercises or personal data.
2. A signed-in client may listen only to their own channel. A policy on `realtime.messages` (read only, `authenticated`) compares the channel with `coach.my_plan_topic()`, which finds the caller's `app.users.id` from `auth.uid()`.
3. On a message the phone calls `client_plan_version_v1` and, if it differs, `client_workouts_v1` as today. A burst of messages (for example assigning a program) should be debounced by the phone.
4. The send never fails a coach's save: errors inside it are swallowed, and the phone catches up on its next check. Where Realtime is not installed (the test database), the trigger sends nothing.
5. Only changes the client can see raise the version (CW-ADR-037 decision 6), so drafts send nothing.

## Why

The version already exists and is raised by the database whatever writes the change, so one trigger on it covers every writer. A tiny version message keeps data transfer low and needs no new service.

## Rejected

Push notification for now (needs a client API webhook and device tokens; can be added later for closed apps); sending the workout itself in the message.

## Consequences

- Migration 0022: function `coach.my_plan_topic`, function and trigger `announce_plan_version`, one policy on `realtime.messages`, and `usage` on schema `coach` plus `execute` on `my_plan_topic` for `authenticated` (no table access is granted).
- **Client team:** subscribe to private channel `plan:<own app.users id>` with the Supabase session, listen for `plan_changed`, then re-check as above. Not built here.
- **Project setting:** Supabase Realtime must be active on the project. On `fitsphere-dev`, `realtime.messages` has no partitions yet, so a send is dropped until Realtime is provisioned. The end-to-end delivery is therefore not yet proven; the database side is covered by `api/test/plan-change-broadcast.test.ts` with a stand-in `realtime.send`.
- One message per raised version, so a bulk assign sends several; the phone debounces.

## Related decisions

CW-ADR-037 (plan version), CW-ADR-040 (client read functions), CW-ADR-041 (visibility window).

## Open points

- Confirm Realtime is enabled on `fitsphere-dev` and production, and that the phone signs in with Supabase Auth (`app.users.auth_subject` = `auth.uid()`).
- Push for closed apps (option B) later?
