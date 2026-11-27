# CW-ADR-028 · Own client link in schema `coach`, shared user identity, read-only views over `app`

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-28 in `docs/DECISIONS.md` |
| **Supersedes** | Proposes to replace point 4 of CW-ADR-025 (our own `client_assignments` table becomes `coach.client_links`, with an acceptance rule) and adds the read-view rule. The rest of CW-ADR-025 (restricted role, gym isolation by row level security) stands. |
| **Date** | Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Who coaches whom, how coaches are identified, how the coach API reads the client app's data |
| **Risk tier** | High (a failure exposes a client's personal and health data) |

## Context

The client app repo (`fitsphere-health`) decided in D-90 that the Coach view is built by another team on the same Supabase database. Shared tables stay in `app` and change only through the client repo's migrations; our tables live in schema `coach`. It also has `app.links` (coach to trainee, head coach to coach), `app.user_roles`, and a rule that access to another person's data comes only from an accepted link.

The sprint plan (task D02.1, decision C-D7) says the client link stays in schema `coach`. `app.links` allows one active coach per client and has no gym, and any change to it needs a client-repo migration and release.

## Options considered

Security, privacy and legal are pass/fail first. Scores are 1–5 (5 = best), a proposal for the owner to review.

| Criterion (weight) | A. Reuse `app.links` and `app.user_roles` | B. Own `coach.client_links`, coaches and clients both in `app.users` | C. Coaches outside `app.users`, own link table |
|---|---|---|---|
| Security / privacy gate | Pass | Pass (needs the acceptance rule below) | Pass, but coach-set targets cannot name the coach |
| Security (20%) | 4 | 4 | 3 |
| Maintainability (20%) | 3 | 4 | 3 |
| Reliability (15%) | 4 | 4 | 3 |
| Performance (15%) | 5 | 4 | 4 |
| Scalability (10%) | 2 | 4 | 4 |
| Cost (10%) | 5 | 4 | 3 |
| Integration (10%) | 4 | 4 | 1 |
| **Weighted score** | **3.85** | **4.00** | **3.05** |

## Decision (proposed)

1. **Identity:** every person, coach and head coach included, is a row in `app.users`. `coach.gym_members` says which gym a person belongs to and as what (`head_coach` or `coach`). `app.user_roles` is not used.
2. **Link:** `coach.client_links` records who coaches whom, per gym. A row is created **only when the client accepts an invitation** (`coach.invitations`), and `started_at` is the acceptance time, so the row is also the consent record. One active coach per client per gym (a database rule).
3. **Reading the client's data:** the coach API reads `app` data only through views in schema `coach_read`. The views show only the clients of the gym set for the request and only the columns we need. A change in the client repo changes a view, not the API code. Client profiles are not readable until the client repo decides what a coach may see (its open question Q-059).
4. **Gym isolation:** unchanged from CW-ADR-025: `gym_id` on every table, row level security for the restricted role `coach_api`, and the gym taken from the session, never the request.
5. **Writes to `app`:** none from the coach API. Targets set by a coach and plans reaching the phone need a path agreed with the client repo (open).

## Why

- Phase 1 needs no second coach per client, but the link table can grow to that with one migration, without waiting on another team.
- Clients and coaches in one identity table means coach-set targets name the coach and invitations work with the client app's sign-up.
- Views are a small stable contract: the two teams can change their internals without breaking each other.

## Rejected

- **A. Reuse `app.links`:** one coach per client, no gym, and every change needs the client repo.
- **C. Coaches outside `app.users`:** a parallel identity, and the phone could not show who set a target.

## Consequences

- We must enforce "access only through an accepted link" ourselves in the coach API, and the client repo should record that our link table counts as consent (its invariant 1).
- Migrations are plain SQL in `api/migrations`, applied by `api/scripts/migrate.mjs`, tested against a stub `app` schema.
- The `coach_api` database role has no login in the repository; the operator sets its password outside it.
- Every coach table that points at `app.users` as an owner is deleted with the user; authorship columns are set to null.
- If the client repo later builds invitations and links for coaches itself, we migrate our rows into theirs.

## Related decisions

CW-ADR-004, CW-ADR-020, CW-ADR-022, CW-ADR-023, CW-ADR-025, CW-ADR-027.

## Open points

- Head coach access: the design shows the head coach all clients, but the client app allows it only after the trainee agrees (its `head_coach_permission_answers`).
- How a coach's targets and plans reach the phone (client API read path and `app.workouts.plan_activity_id`).
- How the coach API reaches `app` in production (a restricted role on the same database, or the client API); the client repo's D-90 leaves this open.
- Whether the client repo's audit log or ours records a coach reading a client's data.
