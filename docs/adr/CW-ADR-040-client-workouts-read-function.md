# CW-ADR-040 · Client app reads workouts through one function

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-40 in `docs/DECISIONS.md` |
| **Date** | 2 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Asks C5 (read function) and C8 (cheap change check); migration 0020, on top of 0018 and 0019 (Programs slice). |
| **Risk tier** | High (health and coaching data about a person) |

## Context

The FitSphere phone app (separate repo, own Node API, same Supabase database) shows a client the workouts their coach planned. It calls exactly `select coach.client_plan_version_v1($1)` and, only when the version changed, `select coach.client_workouts_v1($1, $2::date, $3::date)` (the last 90 days, India's day). The client team's app is already merged against this contract; a missing function means every client sees "no coach". Supabase egress reached 11 GB in a month, so the "changed?" check must not read workout tables.

## Options considered

| Criterion (weight) | A. Two security definer functions (proposed) | B. Grant the client API role read access to `coach` tables | C. Client API reads through views |
|---|---|---|---|
| Security / privacy | Pass: the function filters by the client's own id and names every column | Fail: row level security and private data (notes, comments) become reachable | Pass, but a view cannot hold the per-client filter without a session setting |
| Security (20%) | 5 | excluded | 3 |
| Maintainability (20%) | 4 | excluded | 3 |
| Reliability (15%) | 5 | excluded | 4 |
| Performance (15%) | 4 | excluded | 3 |
| Scalability (10%) | 4 | excluded | 3 |
| Cost (10%) | 5 | excluded | 3 |
| Integration (10%) | 5 | excluded | 3 |
| **Weighted** | **4.6** | excluded | **3.2** |

Scores are a proposal for the owner to review.

## Decision

1. **The client app reads coach plans only through two functions**, `coach.client_workouts_v1(p_client_user_id, p_from, p_to) returns jsonb` and `coach.client_plan_version_v1(p_client_user_id) returns text`. This **replaces decision 7 and open point 1 of CW-ADR-037**: the `coach_client` views stay in the database but get **no grants**, and the client team needs none.
2. Both are `security definer`, `set search_path = pg_catalog, pg_temp`, every table written with its schema, `revoke all … from public`, never granted to `coach_api`, `anon` or `authenticated`. The client API connects as `postgres` through Supabase's pooler (confirmed by the client team); the migration runs as `postgres`, so `postgres` owns both functions and needs no grant. Row level security does not apply, so each function filters by the client id itself and never uses `coach.current_gym_id()`.
3. Answer only while the client has an active `client_links` row and an active `gym_clients` row in the same gym; otherwise `{"contract":1,"version":"0","coach":null,"services":null,"workouts":[]}`. Training off gives `workouts: []` with `services`. Only `workout` and `rest` rows that are published (`published_at is not null`) and not soft-deleted (`deleted_at is null`), read from the published `workout_exercises` and `exercise_sets` rows, never the working copy (`draft`). A range over 120 days or upside down raises. Never comments, notes, plans, templates, programs, other clients' rows, or gym, author or audit ids.
4. `startTime` and `sessionLabel` are always `null` (the phone shows no time of day); `name` is `workout_exercises.exercise_name`. There are no time columns.
5. **Version (C8):** built from the existing `coach.client_plan_versions` (one row per gym and client, made in 0018): `string_agg(gym_id || ':' || version, ',' order by gym_id)` over the gyms where the client is **active** (active link and active gym client), a gym with no row yet counting as `0`; `'0'` when there is none. The gym ids in the text mean that a link or a gym that comes or goes changes the version by itself, and an old value cannot return (a plain sum could). The phone therefore also sees a gym id inside `version`; it is the only place one appears.
   The existing `coach.bump_plan_version()` (which carries the `defer_plan_bump` switch of P4) is **not replaced**. It already covers a published calendar item added, changed, published, un-published, soft-deleted or deleted. Migration 0020 adds statement-level triggers that raise the same row for what it does not watch: an **update** of `gym_clients` (status, `training_enabled`, `autonomy_enabled`); an **update** of `client_links` (status, coach, start or end); a gym's own `coach.exercises` (name, equipment, video) used by a published workout; and `coach.member_profiles.display_name` for the clients of that coach. Inserting or deleting a link or gym client needs no trigger (the version text itself changes). There is **no trigger on exercises and sets** (see the rule under Consequences). The new triggers honour `defer_plan_bump` and raise a client at most once per transaction, so a publish that also fires the row trigger counts once. A bump may be larger than needed, never missed.
6. Publishing is the calendar API of CW-ADR-037 (`routes/calendar.ts`). Nothing here publishes anything.
7. Contract 1 is fixed. A breaking change becomes `client_workouts_v2`; v1 keeps working until the client team moves. `api/test/client-contract-stub.sql` is a standalone copy for the client repo's CI.

## Why

The phone needs one stable, narrow door into data it must not otherwise see. A function owned by us is that door, and the version row means a "nothing changed" answer costs one small read.

## Rejected

Direct table grants; the `coach_client` views with grants; an md5 of the whole plan as the version (it works but reads every workout row on each check, which the egress problem rules out).

## Consequences

- **Rule for any code that writes exercises or sets.** There is no trigger on `workout_exercises` or `exercise_sets`. Any code that changes the exercises or sets of a **published** workout must, in the same transaction, update its `coach.calendar_activities` row (Publish does: it sets `published_at = now()`) or call `coach.bump_plan_version_for(client)`. Otherwise the client's version does not move and phones keep the old plan. Checked on 2 Dec 2026: Publish updates the calendar row, assign and sync use `bump_plan_version_for`, and the program builder writes only templates.
- Any later change to what `client_workouts_v1` returns must also update the triggers.
- The `coach_client` views are unused by the phone; they can be dropped in a later decision.
- Applying migration 0020 to `fitsphere-dev` is done only when the owner says so, as `postgres`.

## Related decisions

CW-ADR-037 (publish and plan version; decision 7 and open point 1 replaced here), CW-ADR-038 (assign and sync), CW-ADR-025, CW-ADR-028.

## Open points

- Whether the unused `coach_client` views should now be removed.
