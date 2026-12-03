# CW-ADR-046 · A coach's targets are kept in our own table and read by the client app's API

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-46 in `docs/DECISIONS.md` |
| **Date** | 3 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. The FitSphere owner chose option A on 3 Dec 2026 (FitSphere decision D-183); this side's approval is still to be recorded. |
| **Scope** | Where a coach's daily targets are saved (`PATCH /v1/coach/clients/:id/details`, `targets` part), the read function the client app's API calls, the plan-version change, and the target history on the Daily targets card. Migration 0024. Changes the targets part of CW-ADR-045. |
| **Risk tier** | High (health targets of a person, shown locked in their own app) |

## Context

CW-ADR-045 saved a coach's targets through a function the client repo would provide. The FitSphere team will **not** provide a function that writes `app.targets` (their ADR-0002: their API is the only writer). Instead they built the other half: at each sync, when the client's plan version moved, their API reads a function of ours, copies the values into the client's targets marked as the coach's, and the phone shows them locked, "Set by <coach>". Without our side, a client sees no coach targets.

The development stand-in `coach_dev.update_client_details` also shows the gaps of a direct write: it saves under the database's `current_date` (UTC, not India's), does not mark the value as the coach's, and does not raise the plan version.

## Options considered

Security, privacy and legal are pass/fail first. Scores 1–5 (5 = best), a proposal for the owner.

| Criterion (weight) | A. Our own table, read by the client API (decided by FitSphere's owner) | B. A client-repo function that writes `app.targets` | C. Coach API writes `app.targets` |
|---|---|---|---|
| Privacy / consent gate | Pass: the client API stays the only writer and marks the value as the coach's | Pass, but the client team declined to build it | **Fail** (CW-ADR-028) |
| Security (20%) | 5 | excluded | excluded |
| Maintainability (20%) | 4 (one table, one versioned read function) | excluded | excluded |
| Reliability (15%) | 4 (works through the same sync as workouts) | excluded | excluded |
| Performance (15%) | 4 | excluded | excluded |
| Scalability (10%) | 4 | excluded | excluded |
| Cost (10%) | 3 | excluded | excluded |
| Integration (10%) | 4 (their side is built, PR #81) | excluded | excluded |
| **Weighted** | **4.2** | excluded | excluded |

## Decision

1. **Table (T2).** `coach.client_targets (gym_id, client_user_id, kind, day, value, set_by_user_id, set_at)`, one row per gym, client, kind and day, the latest saved. `day` is India's date (`Asia/Kolkata`); `value` is a whole number in the client app's units (body weight in grams); a check holds the app's ranges. Row level security by gym; the API role can read, insert and update, **not delete** (a coach changes a target but cannot clear it, CW-ADR-045). It goes with the client when the client is removed from the gym.
2. **Route (T3).** The `targets` part of `PATCH /v1/coach/clients/:id/details` writes this table in one statement, as new values from today in India, and no longer calls the client-repo stand-in. Allowed for the client's coach and the gym's head coach while the client is active (answer to FitSphere's Q-SC2: both, as today). The `profile` part is unchanged (FitSphere Q-059 is still open); with the stand-in off it answers 503 `DETAILS_UNAVAILABLE`, and then nothing of that request is saved.
3. **Show.** The card shows the coach's latest value of each kind from our table; for a kind the coach never set, the client's own value from `coach_read.targets`. The response also carries `targetHistory` (every saved value, newest first: date, value, who set it, "the client" for their own values). The card lists it under "Target history".
4. **Read function (T4).** `coach.client_targets_v1(uuid) returns jsonb`, security definer, not granted to anyone (the client API connects as the owner role, as for `client_workouts_v1`). Shape: `{ version, coach: { name }, services: { nutrition }, targets: [{ kind, day, value, setAt, setByName?, setByUserId? }] }`, oldest first; with no active link plus active gym client in the same gym: `{"version":"0","coach":null,"targets":[]}`. Values that do not fit (unknown kind, a day after today in India, out of range) are left out, never an error; with the nutrition switch off, calories, protein, carbs, fat, fibre and water are left out. With two gyms only the gym of the latest started link is read. A breaking change becomes `client_targets_v2`. We return `setByUserId` (answer to Q-SC3: yes).
5. **Plan version (T5).** A new or changed target raises the client's row in `coach.client_plan_versions` (one raise per save), so `client_plan_version_v1` moves and the `plan_changed` broadcast (CW-ADR-043) goes out. The coach's nutrition switch (`gym_clients.nutrition_enabled`) is now part of what the phone is told, so it raises the version too.
6. **Starting targets (T6).** The targets typed when adding a client become the client's first rows in `coach.client_targets`, set by the coach who typed them (direct add) or who sent the invitation (on acceptance). The development stand-ins (`api/dev/simulated-accept.sql`) write no targets at all: nothing of ours writes `app.targets`.
7. **Compliance (T7).** The dashboard, the client summary and alerts read a new view `coach_read.effective_targets`: the coach's rows first, then the client's own for a day the coach did not set.
8. **Stub (T10).** `api/test/coach-targets-contract-stub.sql` is the standalone copy for both teams' CI; a test keeps its keys equal to the real answer. Never apply it to a shared database.

## Why

The client API stays the only writer of the client's targets, so a coach's value arrives marked, named and locked, and the phone is told when it changes. It reuses the plan-version and broadcast path that already carries workouts.

## Rejected

A client-repo write function (declined by FitSphere); the coach API writing `app.targets` (CW-ADR-028); keeping the stand-in's direct write (wrong date, unmarked, no version change).

## Consequences

- A client sees coach targets only once FitSphere's migration 0042 and API are deployed and migration 0024 is on `fitsphere-dev`. Before that, nothing changes for clients.
- A coach's value no longer appears in `app.targets` until the client's next sync; our own views read our table first (decision 7).
- The `profile` part of the PATCH still depends on FitSphere's Q-059 and a function that does not exist yet.
- `coach.plan_version_gym_clients` (migration 0020) is replaced to add `nutrition_enabled`; `client-workouts-contract.test.ts` was changed to say so (the nutrition switch moves the version).
- Not built (FitSphere's T9, later): a per-client switch "the client may change this target", returned as `editable`.

## Related decisions

CW-D-28 and CW-D-40 (client app contract), CW-D-43 (plan-change broadcast), CW-D-45 (profile and targets; its targets part is changed by this), CW-D-37 (plan version).

## Open points

1. **T8, water.** Water is a target (ml) here; the habits feature (CW-D-42) can also hold a water habit. Proposal: a coach sets water as a target, not a habit, and the habit form hints so. Needs the owner's answer (FitSphere's Q-SC4, default: a target).
2. Our dates for T1 to T5 (FitSphere's Q-SC1): not given yet.
3. Whether `setByName` should be the coach's name at the time of saving rather than today's name. Today it follows the coach's current name, and a rename raises the version for the coach's own clients (migration 0020) and for every client whose targets that person set (migration 0024), so phones get the new name at their next sync.
